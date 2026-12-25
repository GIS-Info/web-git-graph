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
