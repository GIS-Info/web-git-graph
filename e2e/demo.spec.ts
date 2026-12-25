import { expect, test, type Page } from "@playwright/test";
import { multiLaneFixture } from "./fixtures/multi-lane";

const BACKEND_URL = "http://127.0.0.1:4174";
const BACKEND_DEMO = `/web-git-graph/?backend=${BACKEND_URL}&repository=local`;

// Web fonts finishing to load between two measurements shifts the layout by a
// pixel and breaks geometry and pixel assertions on slower CI runners.
async function gotoDemo(page: Page, url = "/web-git-graph/"): Promise<void> {
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

/** Waits for the details panel and the rows around it to finish sliding. */
async function settled(page: Page): Promise<void> {
  await page.locator("web-git-graph .window").evaluate(async (element) => {
    const motion = element.getAnimations({ subtree: true });
    // CSS animations are the endless loading placeholders.
    await Promise.all(motion.map((animation) => animation instanceof CSSAnimation || animation.finished));
  });
}

async function loadMultiLaneFixture(page: Page): Promise<void> {
  await gotoDemo(page);
  await page.locator("web-git-graph").evaluate((element, data) => {
    (element as HTMLElement & { data: unknown }).data = data;
  }, multiLaneFixture);
}

test("renders the graph and opens commit details", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  await expect(graph).toBeVisible();
  await expect(page.getByRole("heading", { name: /git history/i })).toBeVisible();

  const firstRow = graph.locator(".row").first();
  const secondRow = graph.locator(".row").nth(1);
  await firstRow.click();
  const details = graph.locator(".inline-details");
  await expect(details).toBeVisible();
  const oid = (await firstRow.locator(".oid").textContent())?.trim() ?? "";
  await expect(details.locator(".meta")).toContainText(oid);
  await expect(details.locator(".details-heading")).not.toHaveText("");
  await expect(details.locator(".details-files")).toContainText("No file changes");
  await settled(page);

  const firstBox = await firstRow.boundingBox();
  const detailsBox = await details.boundingBox();
  const secondBox = await secondRow.boundingBox();
  expect(firstBox).not.toBeNull();
  expect(detailsBox).not.toBeNull();
  expect(secondBox).not.toBeNull();
  expect(Math.abs(detailsBox!.y - (firstBox!.y + firstBox!.height))).toBeLessThanOrEqual(1);
  expect(Math.abs(secondBox!.y - (detailsBox!.y + detailsBox!.height))).toBeLessThanOrEqual(1);

  await graph.getByRole("button", { name: "Close details" }).click();
  await expect(details).toHaveCount(0);
});

test("highlights search matches without collapsing the graph", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  const rowCount = await graph.locator(".row").count();
  const firstMessage = (await graph.locator(".row .message").first().textContent()) ?? "";
  const needle = firstMessage.match(/[A-Za-z]{6,}/)?.[0] ?? firstMessage.trim().slice(0, 8);
  expect(needle.length).toBeGreaterThan(0);

  await graph.locator(".search").fill("octopus-does-not-exist");
  await expect(graph.locator(".search-count")).toHaveText("0/0");
  // The DAG stays intact while searching: no rows are filtered away.
  await expect(graph.locator(".row")).toHaveCount(rowCount);

  // Search a token from the first visible commit so the match jump does not
  // resize the virtualized window and flake the row-count assertion.
  await graph.locator(".search").fill(needle);
  await expect(graph.locator(".search-count")).toHaveText(/^[1-9]\d*\/[1-9]\d*$/);
  await expect(graph.locator(".row.match").first()).toBeVisible();
  await expect(graph.locator(".row.match-current")).toHaveCount(1);
  await expect(graph.locator(".row")).toHaveCount(rowCount);

  const initialTheme = await graph.getAttribute("theme");
  await graph.locator(".theme-toggle").click();
  await expect(graph).toHaveAttribute(
    "theme",
    initialTheme === "light" ? "dark" : "light"
  );
});

test("search keeps focus and matches while typing key by key", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  const firstMessage = (await graph.locator(".row .message").first().textContent()) ?? "";
  const needle = firstMessage.match(/[A-Za-z]{6,}/)?.[0] ?? firstMessage.trim().slice(0, 8);
  const search = graph.locator(".search");
  await search.click();
  await page.keyboard.type(needle, { delay: 40 });
  // Every keystroke re-renders match state; the input must survive all of
  // them without being rebuilt (which would drop focus and swallow keys).
  await expect(search).toHaveValue(needle);
  await expect(search).toBeFocused();
  await expect(graph.locator(".search-count")).toHaveText(/^[1-9]\d*\/[1-9]\d*$/);
});

test("renders compact slashed dates and honours the column and date settings", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  const date = graph.locator(".row .date").first();
  await expect(date).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/);

  await graph.evaluate((element) => element.setAttribute("date-format", "date"));
  await expect(date).toHaveText(/^\d{4}\/\d{2}\/\d{2}$/);
  await graph.evaluate((element) => element.setAttribute("date-format", "relative"));
  await expect(date).not.toHaveText(/^\d{4}\//);

  // Hiding a column collapses its track instead of shifting the others.
  await graph.evaluate((element) => element.setAttribute("columns", "commit"));
  await expect(graph.locator(".row .date").first()).toBeHidden();
  await expect(graph.locator(".row .author").first()).toBeHidden();
  await expect(graph.locator(".row .oid").first()).toBeVisible();
});

test("emphasises the checked-out branch with a solid chip", async ({ page }) => {
  await loadMultiLaneFixture(page);
  const graph = page.locator("web-git-graph");
  const paint = (selector: string) =>
    graph.locator(selector).first().evaluate((element) => {
      const style = getComputedStyle(element);
      const canvas = getComputedStyle(element.getRootNode() instanceof ShadowRoot
        ? (element.getRootNode() as ShadowRoot).host
        : element).backgroundColor;
      return { filled: style.backgroundColor !== canvas, border: style.borderTopColor, ink: style.color };
    });
  // The current branch is filled; every other branch is only outlined, in the
  // colour of its lane.
  expect((await paint(".ref.current")).filled).toBe(true);
  const branch = await paint(".ref.head:not(.current)");
  expect(branch.filled).toBe(false);

  // Remote branches and tags recede by colour: a neutral outline.
  expect((await paint(".ref.tag")).border).not.toBe(branch.border);
  await gotoDemo(page, BACKEND_DEMO);
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");
  const remote = graph.locator(".ref.remote").first();
  await expect(remote).toBeVisible();
  expect((await paint(".ref.remote")).filled).toBe(false);
  expect(
    await remote.evaluate((element) => getComputedStyle(element).borderTopStyle)
  ).toBe("solid");
});

test("shows author avatars only when enabled", async ({ page }) => {
  // Gravatar is never reached in tests; the locally drawn initial must stand in.
  await page.route("**gravatar.com/**", (route) => route.abort());
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  await expect(graph.locator(".row .avatar")).toHaveCount(0);

  await graph.evaluate((element) => element.setAttribute("avatars", ""));
  const avatar = graph.locator(".row .avatar").first();
  await expect(avatar).toBeVisible();
  await expect(avatar).toHaveText(/^[A-Z0-9?]$/);
});

test("opens a commit context menu without disturbing the selection", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  const row = graph.locator(".row").nth(1);

  await row.click({ button: "right" });
  const menu = graph.locator(".menu[data-menu='commit']");
  await expect(menu).toBeVisible();
  // Right-clicking must not open, close or re-animate the details panel.
  await expect(graph.locator(".inline-details")).toHaveCount(0);

  const oid = (await row.locator(".oid").textContent())?.trim();
  await menu.getByText("Copy commit hash").click();
  await expect(menu).toHaveCount(0);
  const clipboard = await page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard.startsWith(oid!)).toBe(true);

  // The same gesture on a selected row leaves the open panel in place.
  await row.click();
  await expect(graph.locator(".inline-details")).toBeVisible();
  await row.click({ button: "right" });
  await expect(graph.locator(".menu[data-menu='commit']")).toBeVisible();
  await expect(graph.locator(".inline-details")).toBeVisible();
  await expect(graph.locator(".row.selected")).toHaveCount(1);
});

test("right-clicking a row changes nothing but the menu", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  const row = graph.locator(".row").nth(3);
  await row.hover();

  const before = await graph.evaluate((element) => {
    const root = element.shadowRoot!;
    const target = root.querySelectorAll<HTMLElement>(".row")[3]!;
    const style = getComputedStyle(target);
    return {
      background: style.backgroundColor,
      focused: root.activeElement === target,
      rows: root.querySelectorAll(".row").length
    };
  });

  await row.click({ button: "right" });
  await expect(graph.locator(".menu[data-menu='commit']")).toBeVisible();
  const during = await graph.evaluate((element) => {
    const root = element.shadowRoot!;
    const target = root.querySelectorAll<HTMLElement>(".row")[3]!;
    const style = getComputedStyle(target);
    return {
      background: style.backgroundColor,
      focused: root.activeElement === target,
      rows: root.querySelectorAll(".row").length,
      marked: target.classList.contains("context-active")
    };
  });

  // The row keeps its highlight even though the menu covers the pointer, the
  // row count is untouched, and right-clicking never steals focus.
  expect(during.background).toBe(before.background);
  expect(during.rows).toBe(before.rows);
  expect(during.marked).toBe(true);
  expect(before.focused).toBe(false);
  expect(during.focused).toBe(false);

  await page.keyboard.press("Escape");
  await expect(graph.locator(".menu")).toHaveCount(0);
  await expect(graph.locator(".row.context-active")).toHaveCount(0);
});

test("refreshing keeps the scroll position and the open commit", async ({ page }) => {
  await gotoDemo(page, BACKEND_DEMO);
  const graph = page.locator("web-git-graph");
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");

  await graph.locator(".row").nth(4).click();
  await expect(graph.locator(".inline-details")).toBeVisible();
  const selected = await graph.locator(".row.selected .oid").textContent();
  const scrollTop = await graph.evaluate((element) => {
    const scroller = element.shadowRoot!.querySelector<HTMLElement>(".scroller")!;
    scroller.scrollTop = 120;
    return scroller.scrollTop;
  });
  expect(scrollTop).toBe(120);

  // The host refreshes on every Git change, so a refresh must not throw the
  // reader back to the top or close what they were reading.
  await expect(graph.locator(".details-files .tree-file").first()).toBeVisible();
  const fileCount = await graph.locator(".details-files .tree-file").count();
  await graph.locator(".refresh").click();
  await expect(graph.locator(".inline-details")).toBeVisible();
  await expect(graph.locator(".row.selected .oid")).toHaveText(selected!);
  // Re-reading the open commit keeps its file list on screen: the host refreshes
  // on every .git write, and a skeleton flashing there each time would be worse
  // than the stale-for-a-moment list it replaces.
  await expect(graph.locator(".details-files .pending-bar")).toHaveCount(0);
  await expect(graph.locator(".details-files .tree-file")).toHaveCount(fileCount);
  await expect
    .poll(() =>
      graph.evaluate(
        (element) => element.shadowRoot!.querySelector<HTMLElement>(".scroller")!.scrollTop
      )
    )
    .toBe(120);
});

test("does not replay the details animation when the window re-renders", async ({ page }) => {
  await gotoDemo(page, BACKEND_DEMO);
  const graph = page.locator("web-git-graph");
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");
  await graph.locator(".row").nth(1).click();
  const details = graph.locator(".inline-details");
  await expect(details).toBeVisible();

  // The open animation must run exactly once. Re-rendering the window — a
  // scroll tick, a right-click, any state change — used to recreate the panel
  // node and replay the fade, which is what read as a flicker.
  const replayed = await graph.evaluate(async (element) => {
    const root = element.shadowRoot!;
    const scroller = root.querySelector<HTMLElement>(".scroller")!;
    const panel = root.querySelector<HTMLElement>(".inline-details")!;
    await new Promise((resolve) => setTimeout(resolve, 250));
    if (panel.getAnimations().length > 0) return "animation still running before the test";
    scroller.scrollTop += 40;
    scroller.dispatchEvent(new Event("scroll"));
    const current = root.querySelector<HTMLElement>(".inline-details");
    if (current !== panel) return "panel node was recreated";
    return current.getAnimations().length > 0 ? "animation replayed" : "";
  });
  expect(replayed).toBe("");
  await expect(details).toBeVisible();
});

test("filters history by several branches at once", async ({ page }) => {
  await gotoDemo(page, BACKEND_DEMO);
  const graph = page.locator("web-git-graph");
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");
  // Each tick re-requests the history; the walked tips travel as repeated
  // `ref` query parameters.
  const walkedRefs: string[][] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.endsWith("/history")) walkedRefs.push(url.searchParams.getAll("ref"));
  });

  await graph.locator(".ref-select").click();
  const menu = graph.locator(".menu[data-menu='refs']");
  await expect(menu).toBeVisible();
  await expect(menu.locator(".menu-item").first()).toContainText("All branches");
  await expect(menu.locator(".menu-group", { hasText: "Local branches" })).toBeVisible();

  const branch = menu.locator(".menu-item").nth(1);
  const branchName = (await branch.locator(".menu-label").textContent())!.trim();
  await branch.click();
  await expect(graph.locator(".ref-select-label")).toHaveText(branchName);
  await expect(branch).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => walkedRefs.at(-1)).toEqual([`refs/heads/${branchName}`]);

  // The menu stays open so a second ref can be ticked in the same pass.
  await expect(menu).toBeVisible();
  const tag = menu.locator(".menu-item").last();
  await tag.click();
  await expect(graph.locator(".ref-select-label")).toHaveText("2 selected");
  await expect.poll(() => walkedRefs.at(-1)?.length).toBe(2);
  await expect(graph.locator(".row").first()).toBeVisible();

  await graph.locator(".ref-select").click();
  await expect(menu).toHaveCount(0);
});

test("refresh reloads the graph from the provider", async ({ page }) => {
  await gotoDemo(page, BACKEND_DEMO);
  const graph = page.locator("web-git-graph");
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");

  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/history")) requests.push(request.url());
  });
  await graph.locator(".refresh").click();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await expect(graph.locator(".row").first()).toBeVisible();
});

test("switches and persists page language and theme", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" });
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");

  await page.getByRole("button", { name: "中文", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.getByRole("heading", { name: /让 Git 历史/i })).toBeVisible();

  await page.getByRole("button", { name: "切换到深色主题", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(graph).toHaveAttribute("theme", "dark");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(graph).toHaveAttribute("theme", "dark");
});

test("keeps graph lanes visible while a commit row is hovered", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  await graph.locator(".row").nth(1).hover();

  // Pixel comparisons are unstable across renderers, so assert the paint
  // order directly: with hit-testing enabled on the lane SVG, the topmost
  // element at a node centre must be the commit circle, not the hovered row.
  const topmost = await graph.evaluate((element) => {
    const root = element.shadowRoot!;
    const svg = root.querySelector<SVGSVGElement>(".graph")!;
    const node = svg.querySelectorAll("circle")[1]!;
    const box = node.getBoundingClientRect();
    svg.style.pointerEvents = "auto";
    const hit = root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    svg.style.pointerEvents = "";
    return hit?.tagName.toLowerCase() ?? null;
  });
  expect(topmost).toBe("circle");
});

test("keeps lane curves compact while commit details are expanded", async ({ page }) => {
  await loadMultiLaneFixture(page);
  const graph = page.locator("web-git-graph");

  // The bend of a lane transition must always complete within one row height.
  // When the inline details panel is expanded between the two rows a segment
  // connects, the remaining gap has to be crossed vertically instead of
  // stretching the curve across the panel.
  const maxCurveSpan = async (): Promise<number> => {
    const paths = await graph.evaluate((element) => {
      const svg = element.shadowRoot!.querySelector<SVGSVGElement>(".graph")!;
      return [...svg.querySelectorAll("path")]
        .map((path) => path.getAttribute("d")!)
        .filter((d) => d.includes("C"));
    });
    expect(paths.length).toBeGreaterThan(0);
    return Math.max(
      ...paths.map((d) => {
        const tokens = d.replace(/,/g, " ").split(/\s+/);
        let lastY = 0;
        for (let index = 0; index < tokens.length; index += 1) {
          if (tokens[index] === "M" || tokens[index] === "L") {
            lastY = Number(tokens[index + 2]);
            index += 2;
          } else if (tokens[index] === "C") {
            return Number(tokens[index + 6]) - lastY;
          }
        }
        return 0;
      })
    );
  };

  // Branch-out: the selected merge commit fans out to parents on other lanes.
  await graph.locator(".row").nth(2).click();
  await expect(graph.locator(".inline-details")).toBeVisible();
  expect(await maxCurveSpan()).toBeLessThanOrEqual(25);

  // Merge-in: lanes below the expanded row converge into the next commit.
  await graph.locator(".row").nth(5).click();
  await expect(graph.locator(".inline-details")).toBeVisible();
  expect(await maxCurveSpan()).toBeLessThanOrEqual(25);
});

test("runs lanes across the expanded details panel instead of cutting them", async ({ page }) => {
  await loadMultiLaneFixture(page);
  const graph = page.locator("web-git-graph");
  await graph.locator(".row").nth(5).click();
  await expect(graph.locator(".inline-details")).toBeVisible();
  await settled(page);

  // Same paint-order check as the hover test: halfway down the details panel,
  // on the lane the expanded commit sits in, the topmost element must be the
  // lane stroke rather than the panel that would otherwise truncate the graph.
  const topmost = await graph.evaluate((element) => {
    const root = element.shadowRoot!;
    const svg = root.querySelector<SVGSVGElement>(".graph")!;
    const details = root.querySelector<HTMLElement>(".inline-details")!;
    const lane = svg.querySelector("circle")!.getBoundingClientRect();
    const panel = details.getBoundingClientRect();
    svg.style.pointerEvents = "auto";
    const hit = root.elementFromPoint(lane.x + lane.width / 2, panel.y + panel.height / 2);
    svg.style.pointerEvents = "";
    return hit?.tagName.toLowerCase() ?? null;
  });
  expect(topmost).toBe("path");
});

test("waits behind a skeleton instead of claiming a commit has no changes", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  // A provider whose commit details never resolve on their own, so the waiting
  // state can be inspected instead of raced against.
  await graph.evaluate((element, data) => {
    const host = element as HTMLElement & { provider: unknown };
    host.provider = {
      getHistory: async () => data,
      getCommitDetails: () =>
        new Promise((resolve) => {
          (window as unknown as { resolveDetails(): void }).resolveDetails = () =>
            resolve({
              commit: data.commits[1],
              refs: [],
              changes: [{ path: "src/protocol.ts", kind: "modify" }]
            });
        })
    };
  }, multiLaneFixture);
  await expect(graph.locator(".row").nth(1)).toBeVisible();
  await graph.locator(".row").nth(1).click();

  const files = graph.locator(".details-files");
  await expect(files.locator(".pending-bar").first()).toBeVisible();
  // "No file changes." is an answer, not a wait: it must never appear before
  // the provider has actually said so.
  await expect(files).not.toContainText("No file changes");
  // What the row already knows shows immediately, so only the file list waits.
  await expect(graph.locator(".details-summary")).toContainText("3f18d220");
  expect(await graph.getAttribute("aria-busy")).toBe("false");

  await page.evaluate(() => (window as unknown as { resolveDetails(): void }).resolveDetails());
  await expect(files).toContainText("protocol.ts");
  await expect(files.locator(".pending-bar")).toHaveCount(0);
});

test("shows a breathing history skeleton while the first page loads", async ({ page }) => {
  await gotoDemo(page);
  const graph = page.locator("web-git-graph");
  await graph.evaluate((element) => {
    const host = element as HTMLElement & { data: unknown; provider: unknown };
    host.data = { commits: [], refs: [], hasMore: false };
    host.provider = { getHistory: () => new Promise(() => undefined) };
  });
  await expect(graph.locator(".loading-view .pending-bar").first()).toBeVisible();
  await expect(graph.locator(".pending-label")).toContainText("Reading the commit DAG");
  // Hosts (the VS Code webview among them) hold their own boot animation up
  // until this clears.
  expect(await graph.getAttribute("aria-busy")).toBe("true");
});

test("connects the demo to the local Node backend through HTTP", async ({ page }) => {
  await gotoDemo(page, BACKEND_DEMO);
  const graph = page.locator("web-git-graph");

  await expect(page.locator("#status")).toContainText("127.0.0.1:4174");
  // The exact repository name proves the backend page replaced the demo
  // snapshot ("react/react") instead of silently failing.
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");
  await expect(graph.locator(".oid").first()).not.toHaveText("");

  await graph.locator(".row").nth(1).click();
  await expect(graph.locator(".inline-details .meta")).toContainText("Commit");
  const firstFile = graph.locator(".inline-details .tree-file").first();
  await expect(firstFile).toBeVisible();

  // Clicking a file in single-commit details renders its patch inline.
  await firstFile.click();
  await expect(graph.locator(".inline-details .patch")).toBeVisible();
  await expect(firstFile).toHaveClass(/active/);
});

test("opens the fullscreen stage straight from a backend URL", async ({ page }) => {
  await gotoDemo(page, `/web-git-graph/graph.html?backend=${BACKEND_URL}&repository=local`);
  const graph = page.locator("web-git-graph");

  await expect(page.locator("#status")).toContainText("127.0.0.1:4174");
  await expect(graph.locator(".repository-name")).toHaveText("web-git-graph");
  // The stage is the page: the graph fills it instead of sitting in a section.
  const height = await graph.evaluate((element) => element.getBoundingClientRect().height);
  expect(height).toBeGreaterThan(600);
});

test("the stage reads its repository from the URL and offers it back as a link", async ({ page }) => {
  // The graph itself needs github.com; the link building under test does not.
  await page.route("https://api.github.com/**", (route) => route.abort());
  await gotoDemo(page, "/web-git-graph/graph.html?repo=octocat/Hello-World");

  await expect(page.locator("#repository")).toHaveValue("octocat/Hello-World");
  await expect(page.locator("#source-link")).toHaveAttribute(
    "href",
    "https://github.com/octocat/Hello-World"
  );
  await expect(page).toHaveTitle(/octocat\/Hello-World/);

  await expect(page.locator("#share-sheet")).toBeHidden();
  await page.locator("#share-toggle").click();
  await expect(page.locator("#share-sheet")).toBeVisible();
  // Slashes stay literal so the link is readable in a README.
  await expect(page.locator("#share-url")).toContainText(
    "graph.html?repo=octocat/Hello-World"
  );
  await expect(page.locator("#share-markdown")).toContainText("git-graph-badge.svg");
});

test("a deep GitHub link carries its branch into the stage", async ({ page }) => {
  await page.route("https://api.github.com/**", (route) => route.abort());
  await gotoDemo(page, "/web-git-graph/graph.html");

  await page.locator("#repository").fill("https://github.com/octocat/Hello-World/tree/release/2.x");
  await page.locator("#repo-form button[type=submit]").click();

  await expect(page).toHaveURL(/\?repo=octocat\/Hello-World&ref=release\/2\.x/);
  await expect(page.locator("#repository")).toHaveValue("octocat/Hello-World");
});

test("the landing page assembles the fullscreen link and README badge", async ({ page }) => {
  await gotoDemo(page);

  await expect(page.locator("#fullscreen-link")).toHaveAttribute(
    "href",
    /graph\.html\?repo=react\/react$/
  );

  await page.locator("#repository").fill("GIS-Info/web-git-graph");
  await expect(page.locator("#share-url")).toHaveText(
    /graph\.html\?repo=GIS-Info\/web-git-graph$/
  );
  await expect(page.locator("#share-markdown")).toHaveText(
    /^\[!\[git graph\]\(.*brand\/git-graph-badge\.svg\)\]\(.*repo=GIS-Info\/web-git-graph\)$/
  );
  // The copy buttons are wired to whatever the fields currently show.
  await expect(page.locator("#share-html").locator("xpath=..").locator("[data-copy]")).toHaveAttribute(
    "data-copy",
    /<a href=".*repo=GIS-Info\/web-git-graph"><img src=".*git-graph-badge\.svg"/
  );
});
