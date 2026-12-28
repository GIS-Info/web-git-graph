import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";

/**
 * Loading, focus and panel behaviour against a scripted provider, so every
 * response can be delayed, failed or reordered on purpose.
 */

/** Runs in the page: helpers the tests below use to script a provider. */
function installHelpers(): void {
  const oid = (index: number) => String(index).padStart(40, "0");
  const commits = (count: number, from = 0) =>
    Array.from({ length: count }, (_, offset) => ({
      oid: oid(from + offset + 1),
      parents: [oid(from + offset + 2)],
      message: `commit ${from + offset + 1}`,
      kind: "commit",
      author: { name: "Graph Test" },
      committedAt: "2026-01-01T00:00:00Z"
    }));
  const history = (request: { cursor?: string; limit?: number }, total = 1_000) => {
    const offset = Number(request.cursor ?? 0);
    const limit = request.limit ?? 200;
    return {
      commits: commits(Math.min(limit, total - offset), offset),
      refs: ["main", "dev"].map((name) => ({ name: `refs/heads/${name}`, target: oid(1), kind: "head" })),
      hasMore: offset + limit < total,
      cursor: String(offset + limit),
      repositoryId: "scripted"
    };
  };
  const details = (revision: { oid: string }, paths = ["a.txt", "b.txt"]) => ({
    commit: { ...commits(1)[0], oid: revision.oid },
    refs: [],
    changes: paths.map((path) => ({ path, kind: "modify" }))
  });
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  Object.assign(window, { t: { oid, commits, history, details, sleep } });
}

// The scripts run in the page, where the helpers and the element are untyped.
type Scripted = any;
declare const t: Scripted;

async function script(page: Page, install: (graph: Scripted) => unknown): Promise<void> {
  await page.addInitScript(installHelpers);
  await page.goto("/web-git-graph/");
  // The demo loads its own snapshot first; the script takes over after it.
  await expect(page.locator("web-git-graph .row").first()).toBeVisible();
  await page.locator("web-git-graph").evaluate(install);
}

const scrollTo = (page: Page, top: number) =>
  page.locator("web-git-graph .scroller").evaluate((element, value) => {
    element.scrollTop = value;
  }, top);

const loadedCommits = (page: Page) =>
  page.locator("web-git-graph").evaluate((graph: Scripted) => graph.data.commits.length as number);

test("shows a comparison, keeps it across a refresh and reports a failed one", async ({ page }) => {
  await script(page, (graph) => {
    graph.provider = {
      getHistory: async (request: Scripted) => t.history(request, 50),
      getCommitDetails: async (_: unknown, revision: Scripted) => t.details(revision),
      compare: async (_: unknown, base: Scripted, head: Scripted) => {
        if (head.oid === t.oid(5)) throw new Error("comparison refused");
        return { base, head, changes: [{ path: "compared.txt", kind: "add" }], additions: 7, deletions: 0, note: "one-sided result" };
      }
    };
  });
  const graph = page.locator("web-git-graph");
  const rows = graph.locator(".row");
  const panel = graph.locator(".inline-details");
  await expect(rows.first()).toContainText("commit 1");
  await rows.first().click();
  await expect(panel).toContainText("a.txt");
  await rows.nth(2).click({ modifiers: ["ControlOrMeta"] });
  await expect(panel).toContainText("compared.txt");
  await expect(panel).toContainText("+7");
  await expect(panel).toContainText("one-sided result");

  await graph.locator(".refresh").click();
  await expect(graph).toHaveAttribute("aria-busy", "false");
  await expect(panel).toContainText("compared.txt");

  await rows.nth(4).click({ modifiers: ["ControlOrMeta"] });
  await expect(panel).toContainText("comparison refused");
});

test("refreshing keeps every loaded page, whether or not a ref moved", async ({ page }) => {
  await script(page, (graph) => {
    const state = { requests: 0, shift: 0 };
    Object.assign(window, { state });
    graph.provider = {
      getHistory: async (request: Scripted) => {
        state.requests += 1;
        const result = t.history(request);
        if (!state.shift) return result;
        const added = { ...t.commits(1)[0], oid: "f".repeat(40), parents: [t.oid(1)], message: "new tip" };
        return {
          ...result,
          commits: request.cursor ? result.commits : [added, ...result.commits],
          refs: [{ ...result.refs[0], target: added.oid }]
        };
      }
    };
  });
  const graph = page.locator("web-git-graph");
  const requests = () => page.evaluate(() => (window as Scripted).state.requests as number);
  await expect.poll(() => loadedCommits(page)).toBe(200);
  await scrollTo(page, 1e6);
  await expect.poll(() => loadedCommits(page)).toBe(400);
  await scrollTo(page, 6_000);

  // Nothing moved: one request is enough to know the rest still holds.
  const before = await requests();
  await graph.locator(".refresh").click();
  await expect(graph).toHaveAttribute("aria-busy", "false");
  expect(await requests()).toBe(before + 1);
  expect(await loadedCommits(page)).toBe(400);
  expect(await graph.locator(".scroller").evaluate((element) => element.scrollTop)).toBe(6_000);

  // A new commit: the pages are read again rather than dropped.
  await page.evaluate(() => ((window as Scripted).state.shift = 1));
  await graph.locator(".refresh").click();
  await expect.poll(() => loadedCommits(page)).toBe(401);
});

test("scrolling to the end never cancels a branch switch", async ({ page }) => {
  await script(page, (graph) => {
    const log: string[] = [];
    Object.assign(window, { log, delay: 10 });
    graph.provider = {
      getHistory: async (request: Scripted) => {
        log.push(`${request.refs?.[0] ?? "all"} ${request.cursor ?? "first"}`);
        await t.sleep((window as Scripted).delay);
        request.signal.throwIfAborted();
        return t.history(request);
      }
    };
  });
  await expect.poll(() => loadedCommits(page)).toBe(200);
  await page.locator("web-git-graph").evaluate((graph: Scripted) => {
    (window as Scripted).delay = 600;
    graph.refs = ["refs/heads/dev"];
  });
  await scrollTo(page, 1e6);
  await page.waitForTimeout(200);
  await expect(page.locator("web-git-graph")).toHaveAttribute("aria-busy", "false");
  expect(await page.evaluate(() => (window as Scripted).log)).toEqual(["all first", "refs/heads/dev first"]);
  expect(await loadedCommits(page)).toBe(200);
});

test("a switch during the first load keeps the skeleton up", async ({ page }) => {
  await script(page, (graph) => {
    graph.data = { commits: [], refs: [], hasMore: false };
    graph.provider = {
      getHistory: (request: Scripted) =>
        new Promise((_, reject) =>
          request.signal.addEventListener("abort", () => reject(request.signal.reason))
        )
    };
    graph.refs = ["refs/heads/dev"];
  });
  await page.waitForTimeout(100);
  await expect(page.locator("web-git-graph .loading-view")).toBeVisible();
  await expect(page.locator("web-git-graph .empty")).toHaveCount(0);
});

test("a failed next page says so and waits for the reader to retry", async ({ page }) => {
  await script(page, (graph) => {
    const state = { failures: 0, healthy: false };
    Object.assign(window, { state });
    graph.provider = {
      getHistory: async (request: Scripted) => {
        if (request.cursor && !state.healthy) {
          state.failures += 1;
          throw new Error("backend went away");
        }
        return t.history(request);
      }
    };
  });
  await expect.poll(() => loadedCommits(page)).toBe(200);
  await scrollTo(page, 1e6);
  const button = page.locator("web-git-graph .load-more");
  await expect(button).toContainText("backend went away");
  for (const top of [4_700, 1e6, 4_700, 1e6]) {
    await scrollTo(page, top);
    await page.waitForTimeout(40);
  }
  expect(await page.evaluate(() => (window as Scripted).state.failures)).toBe(1);

  await page.evaluate(() => ((window as Scripted).state.healthy = true));
  await button.click();
  await expect.poll(() => loadedCommits(page)).toBe(400);
});

test("an expired snapshot is replaced without the reader noticing", async ({ page }) => {
  await script(page, (graph) => {
    let expired = false;
    graph.provider = {
      getHistory: async (request: Scripted) => {
        if (request.cursor && !expired) {
          expired = true;
          throw Object.assign(new Error("expired"), { code: "snapshot_expired" });
        }
        return t.history(request);
      }
    };
  });
  await expect.poll(() => loadedCommits(page)).toBe(200);
  await scrollTo(page, 1e6);
  await expect.poll(() => loadedCommits(page)).toBe(400);
  expect(
    await page.locator("web-git-graph .scroller").evaluate((element) => element.scrollTop)
  ).toBeGreaterThan(3_000);
});

test("only the file clicked last fills the diff", async ({ page }) => {
  await script(page, (graph) => {
    graph.provider = {
      getHistory: async (request: Scripted) => t.history(request, 50),
      getCommitDetails: async (_: unknown, revision: Scripted) => t.details(revision),
      getFileDiff: async (_: unknown, base: Scripted, head: Scripted, path: string) => {
        await t.sleep(path === "a.txt" ? 250 : 10);
        return { base, head, path, patch: `patch of ${path}` };
      }
    };
  });
  const graph = page.locator("web-git-graph");
  const files = graph.locator(".tree-file");
  await expect(graph.locator(".row").first()).toContainText("commit 1");
  await graph.locator(".row").first().click();
  await files.first().click();
  await files.nth(1).click();
  await expect(graph.locator(".patch")).toHaveText("patch of b.txt");
  await page.waitForTimeout(350);
  await expect(graph.locator(".patch")).toHaveText("patch of b.txt");

  // Nor may a late patch follow the reader to another commit.
  await files.first().click();
  await graph.evaluate((element: Scripted) => element.selectCommit(t.oid(4)));
  await page.waitForTimeout(350);
  await expect(files.first()).toBeVisible();
  await expect(graph.locator(".patch")).toHaveCount(0);
});

test("arrow keys, Home and End travel the whole history", async ({ page }) => {
  await script(page, (graph) => {
    graph.provider = { getHistory: async (request: Scripted) => t.history(request, 200) };
  });
  const graph = page.locator("web-git-graph");
  const focused = () =>
    graph.evaluate((element) => (element.shadowRoot!.activeElement as HTMLElement | null)?.dataset.index);
  await expect(graph.locator(".row").first()).toContainText("commit 1");
  await graph.locator(".row").first().focus();
  for (let step = 0; step < 60; step += 1) await page.keyboard.press("ArrowDown");
  expect(await focused()).toBe("60");
  await page.keyboard.press("End");
  expect(await focused()).toBe("199");
  await page.keyboard.press("Home");
  expect(await focused()).toBe("0");
});

test("a refresh updates the working tree's file list even at the same length", async ({ page }) => {
  await script(page, (graph) => {
    const worktree = { oid: "__WORKTREE__", parents: [t.oid(1)], message: "Uncommitted changes", kind: "working-tree" };
    let reads = 0;
    graph.provider = {
      getHistory: async (request: Scripted) => {
        const result = t.history(request, 20);
        return { ...result, commits: [worktree, ...result.commits] };
      },
      getCommitDetails: async () => ({
        commit: worktree,
        refs: [],
        changes: [{ path: reads++ ? "second.txt" : "first.txt", kind: "modify" }]
      })
    };
  });
  const graph = page.locator("web-git-graph");
  await graph.locator(".row.working-tree").click();
  await expect(graph.locator(".details-files")).toContainText("first.txt");
  await graph.locator(".refresh").click();
  await expect(graph.locator(".details-files")).toContainText("second.txt");
});

test("on* handler properties receive their events", async ({ page }) => {
  await script(page, (graph) => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    graph.ongitgraphcommitselect = (event: CustomEvent) => seen.push(event.detail.commit.message);
    graph.ongitgraphrefresh = (event: Event) => seen.push(event.type);
    graph.data = t.history({}, 5);
    graph.selectCommit(t.oid(2));
    graph.refresh();
    graph.ongitgraphrefresh = null;
    graph.refresh();
  });
  expect(await page.evaluate(() => (window as Scripted).seen)).toEqual(["commit 2", "gitgraph-refresh"]);
});

/** Installs a plain history whose details arrive at once, with avatars shown. */
const scriptMotion = (page: Page) =>
  script(page, (graph) => {
    graph.avatars = true;
    graph.provider = {
      getHistory: async (request: Scripted) => t.history(request),
      getCommitDetails: async (_: unknown, revision: Scripted) => t.details(revision)
    };
  });

test("everything clickable shows a pointer", async ({ page }) => {
  await scriptMotion(page);
  const graph = page.locator("web-git-graph");
  await expect.poll(() => loadedCommits(page)).toBe(200);
  await graph.locator(".row").first().click();
  await expect(graph.locator(".tree-file").first()).toBeVisible();
  const cursors = await graph.evaluate((element) => {
    // Wherever the mouse lands on a row, not only on the row element itself.
    const targets = ".row, .row *, .remote-control, .remote-control *, button:not(:disabled)";
    const found = [...element.shadowRoot!.querySelectorAll(targets)].map((target) => getComputedStyle(target).cursor);
    return [...new Set(found)];
  });
  expect(cursors).toEqual(["pointer"]);
});

test("scrolling keeps the rows that stay in view", async ({ page }) => {
  await scriptMotion(page);
  await expect.poll(() => loadedCommits(page)).toBe(200);
  const kept = await page.locator("web-git-graph").evaluate(async (graph) => {
    const scroller = graph.shadowRoot!.querySelector<HTMLElement>(".scroller")!;
    const row = () => graph.shadowRoot!.querySelector(`.row[data-oid="${t.oid(20)}"]`);
    const before = row();
    for (const top of [100, 250, 400, 60]) {
      scroller.scrollTop = top;
      await t.sleep(40);
      if (row() !== before) return `replaced at ${top}`;
    }
    const indexes = [...graph.shadowRoot!.querySelectorAll<HTMLElement>(".row")].map((element) => Number(element.dataset.index));
    return indexes.every((value, position) => position === 0 || value === indexes[position - 1]! + 1);
  });
  expect(kept).toBe(true);
});

test("opening, moving and closing the panel slides the rows below it", async ({ page }) => {
  await scriptMotion(page);
  await expect.poll(() => loadedCommits(page)).toBe(200);
  // Pausing half way shows the rows between their two places instead of racing.
  const halfway = (index: number, act: string) =>
    page.locator("web-git-graph").evaluate(
      async (graph: Scripted, [oidIndex, action]) => {
        const root = graph.shadowRoot!;
        const row = () => root.querySelector(`.row[data-oid="${t.oid(oidIndex)}"]`)!.getBoundingClientRect().top;
        const before = row();
        if (action === "close") root.querySelector(".details-close").click();
        else graph.selectCommit(t.oid(Number(action)));
        // CSS animations here are the endless placeholders, not the panel's motion.
        const motion = (root.querySelector(".window").getAnimations({ subtree: true }) as Animation[]).filter(
          (animation) => !(animation instanceof CSSAnimation)
        );
        for (const animation of motion) {
          animation.pause();
          animation.currentTime = 60;
        }
        const middle = row() - before;
        for (const animation of motion) animation.finish();
        await t.sleep(50);
        return { middle, end: row() - before };
      },
      [index, act] as [number, string]
    );
  const between = (value: number, limit: number) =>
    expect(value / limit > 0.05 && value / limit < 0.95, `${value} of ${limit}`).toBe(true);

  const opened = await halfway(12, "5");
  expect(opened.end).toBe(240);
  between(opened.middle, 240);
  const moved = await halfway(7, "9");
  expect(moved.end).toBe(-240);
  between(moved.middle, -240);
  const closed = await halfway(12, "close");
  expect(closed.end).toBe(-240);
  between(closed.middle, -240);
  await expect(page.locator("web-git-graph .inline-details")).toHaveCount(0);
});

test("a refresh while the panel is closing leaves it closed", async ({ page }) => {
  await scriptMotion(page);
  await expect.poll(() => loadedCommits(page)).toBe(200);
  const graph = page.locator("web-git-graph");
  await graph.locator(".row").nth(3).click();
  await expect(graph.locator(".inline-details")).toContainText("a.txt");
  await graph.evaluate((element: Scripted) => {
    element.shadowRoot.querySelector(".details-close").click();
    element.refresh();
  });
  await page.waitForTimeout(400);
  await expect(graph.locator(".inline-details")).toHaveCount(0);
});

test("reduced motion moves the panel without sliding", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await scriptMotion(page);
  await expect.poll(() => loadedCommits(page)).toBe(200);
  const animations = await page.locator("web-git-graph").evaluate((graph: Scripted) => {
    const running = () => graph.shadowRoot.querySelector(".window").getAnimations({ subtree: true }).length;
    graph.selectCommit(t.oid(4));
    const opening = running();
    graph.shadowRoot.querySelector(".details-close").click();
    return [opening, running(), graph.shadowRoot.querySelectorAll(".inline-details").length];
  });
  expect(animations).toEqual([0, 0, 0]);
});

test("the loading skeleton animates only opacity and transform", async ({ page }) => {
  await script(page, (graph) => {
    graph.data = { commits: [], refs: [], hasMore: false };
    graph.provider = { getHistory: () => new Promise(() => undefined) };
  });
  const properties = await page.locator("web-git-graph .window").evaluate((element) => {
    const animations = element.getAnimations({ subtree: true });
    const frames = animations.flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes());
    const names = frames.flatMap((frame) => Object.keys(frame));
    return [...new Set(names)].filter((name) => !/offset|easing|composite/i.test(name)).sort();
  });
  expect(properties).toEqual(["opacity", "transform"]);
});

test("messages line up whatever refs their commits carry", async ({ page }) => {
  await script(page, (graph) => {
    const commits = t.commits(4);
    commits[0].message = "feat(web): conventional subject";
    commits[1].message = "Plain: subject with a colon";
    graph.data = {
      commits,
      refs: [
        { name: "refs/heads/a-rather-long-branch-name", target: t.oid(1), kind: "head" },
        { name: "refs/tags/v1", target: t.oid(3), kind: "tag" }
      ],
      hasMore: false
    };
  });
  const rows = page.locator("web-git-graph .row");
  const starts = await rows.locator(".message").evaluateAll((messages) =>
    messages.map((message) => message.getBoundingClientRect().left)
  );
  expect(new Set(starts).size).toBe(1);
  await expect(rows.first().locator(".message")).toHaveText("feat(web): conventional subject");
  await expect(rows.first().locator(".prefix")).toHaveText("feat(web):");
  await expect(rows.nth(1).locator(".prefix")).toHaveCount(0);
  const [message, ref] = await Promise.all([
    rows.first().locator(".message").boundingBox(),
    rows.first().locator(".ref").boundingBox()
  ]);
  expect(ref!.x).toBeGreaterThanOrEqual(message!.x + message!.width);
});

test("the panel leads with the subject and links to a loaded parent", async ({ page }) => {
  await script(page, (graph) => {
    const commits = t.commits(3);
    commits[0].message = "Subject line\n\nThe reason, once.";
    graph.provider = {
      getHistory: async () => ({ commits, refs: [], hasMore: false }),
      getCommitDetails: async (_: unknown, revision: Scripted) => ({
        commit: commits.find((commit: Scripted) => commit.oid === revision.oid),
        refs: [],
        changes: [
          { path: "a.txt", kind: "modify", additions: 100, deletions: 1 },
          { path: "b.txt", kind: "delete", additions: 0, deletions: 9 }
        ]
      })
    };
  });
  const graph = page.locator("web-git-graph");
  const panel = graph.locator(".inline-details");
  await expect(graph.locator(".row").first()).toContainText("Subject line");
  await graph.locator(".row").first().click();
  await expect(panel.locator(".details-heading")).toHaveText("Subject line");
  await expect(panel.locator(".commit-body")).toHaveText("The reason, once.");
  await expect(panel.locator(".files-summary")).toHaveText("2 files changed+100−10");
  // A single deleted line still shows in the bar.
  await expect(panel.locator(".change-bar").first().locator("i.on")).toHaveCount(4);
  await expect(panel.locator(".change-bar").nth(1).locator("i.on")).toHaveCount(0);

  await panel.getByRole("button", { name: "00000000" }).click();
  await expect(graph.locator(".row.selected")).toHaveAttribute("data-index", "1");
  // The last commit's parent is not loaded, so there is nothing to link to.
  await graph.locator(".row").nth(2).click();
  await expect(graph.locator(".row.selected")).toHaveAttribute("data-index", "2");
  await expect(panel.locator(".meta button")).toHaveCount(0);
});

test("a long message hides neither the actions nor an opened patch", async ({ page }) => {
  await script(page, (graph) => {
    const commits = t.commits(3);
    commits[0].message = `Subject\n\n${"A line of reasoning.\n".repeat(40)}`;
    graph.provider = {
      getHistory: async () => ({ commits, refs: [], hasMore: false }),
      getCommitDetails: async () => ({ commit: commits[0], refs: [], changes: [{ path: "a.txt", kind: "modify" }] }),
      getFileDiff: async (_: unknown, base: Scripted, head: Scripted, path: string) => ({ base, head, path, patch: "the patch" })
    };
  });
  const graph = page.locator("web-git-graph");
  await expect(graph.locator(".row").first()).toContainText("Subject");
  await graph.locator(".row").first().click();
  await expect(graph.getByRole("button", { name: "Copy SHA" })).toBeInViewport({ ratio: 1 });
  await graph.locator(".tree-file").click();
  await expect(graph.locator(".patch")).toBeInViewport({ ratio: 1 });
});

for (const theme of ["dark", "light"]) {
  test(`text keeps its contrast in the ${theme} theme`, async ({ page }) => {
    await script(page, (graph) => {
      const commits = t.commits(9).map((commit: Scripted, index: number) => ({
        ...commit,
        message: `fix(web): change ${index}`,
        // Every commit starts a lane of its own, which walks the whole palette.
        parents: []
      }));
      // The component's own themes, without the tokens the demo page feeds it.
      for (const sheet of document.querySelectorAll("style, link[rel=stylesheet]")) sheet.remove();
      graph.data = {
        commits,
        refs: commits.map((commit: Scripted, index: number) => ({
          name: `refs/heads/b${index}`,
          target: commit.oid,
          kind: index % 2 ? "current" : "head"
        })),
        hasMore: false
      };
      graph.selectCommit(t.oid(3));
    });
    const failures = await page.locator("web-git-graph").evaluate((graph: Scripted, name) => {
      graph.theme = name;
      const context = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true })!;
      const pixel = (...layers: string[]) => {
        for (const layer of layers) {
          context.fillStyle = layer;
          context.fillRect(0, 0, 1, 1);
        }
        return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
      };
      const luminance = (rgb: number[]) => {
        const [r, g, b] = rgb.map((value) => {
          const channel = value / 255;
          return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const low: string[] = [];
      const text = ".message, .prefix, .date, .time, .author-name, .oid, .ref-label, .header span, .details-heading, .meta, .oid-value, .action";
      for (const element of graph.shadowRoot.querySelectorAll(text)) {
        const layers: string[] = [];
        for (let node = element; node; node = node.parentElement ?? (node.getRootNode() as ShadowRoot).host) {
          layers.unshift(getComputedStyle(node).backgroundColor);
          if (node === graph) break;
        }
        const back = luminance(pixel(...layers));
        const front = luminance(pixel(...layers, getComputedStyle(element).color));
        const ratio = (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05);
        if (ratio < 4.5) low.push(`${element.className} ${ratio.toFixed(2)}`);
      }
      return [...new Set(low)];
    }, theme);
    expect(failures).toEqual([]);
  });
}

// Runs the built webview against a scripted extension host; `pnpm build` first.
test("a background refresh in VS Code does not reopen a closed commit", async ({ page }) => {
  const webview = await readFile(
    join(__dirname, "../packages/vscode/dist/webview/webview.js"),
    "utf8"
  );
  await page.addInitScript(installHelpers);
  await page.addInitScript(() => {
    let state: unknown;
    const answers: Record<string, (params: Scripted) => unknown> = {
      config: () => ({ dateFormat: "datetime", dateType: "committed", columns: "date", avatars: false }),
      repositories: () => [{ id: "one", name: "one", bare: false }],
      history: (params) => t.history(params.query),
      details: (params) => t.details(params.revision)
    };
    Object.assign(window, {
      acquireVsCodeApi: () => ({
        getState: () => state,
        setState: (value: unknown) => (state = value),
        postMessage: ({ id, method, params }: Scripted) =>
          setTimeout(() => window.postMessage({ id, method, result: answers[method]!(params) }, "*"))
      })
    });
  });
  await page.route("http://webview.test/**", (route) =>
    route.request().url().endsWith(".js")
      ? route.fulfill({ contentType: "text/javascript", body: webview })
      : route.fulfill({
          contentType: "text/html",
          body: `<header hidden><select id="repository"></select></header>
            <web-git-graph id="graph" hosted style="height: 700px"></web-git-graph>
            <script type="module" src="/webview.js"></script>`
        })
  );
  await page.goto("http://webview.test/");
  const graph = page.locator("web-git-graph");
  await graph.locator(".row").nth(2).click();
  await expect(graph.locator(".inline-details")).toContainText("a.txt");
  await graph.getByRole("button", { name: "Close details" }).click();
  await scrollTo(page, 2_400);
  await page.evaluate(() => window.postMessage({ method: "refresh" }, "*"));
  await page.waitForTimeout(300);
  await expect(graph).toHaveAttribute("aria-busy", "false");
  await expect(graph.locator(".inline-details")).toHaveCount(0);
  expect(await graph.locator(".scroller").evaluate((element) => element.scrollTop)).toBe(2_400);
});
