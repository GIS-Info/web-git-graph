import { layoutGitGraph, type GitGraphLayout, type GitGraphNode } from "./layout";
import type { WebGitGraphElementEventMap } from "./events";
import type {
  GitGraphChange,
  GitGraphCommit,
  GitGraphCommitDetails,
  GitGraphComparison,
  GitGraphFileDiff,
  GitGraphPage,
  GitGraphRef,
  GitGraphRevision
} from "@web-git-graph/protocol";
import type { GitGraphProvider } from "./provider";

const ELEMENT_NAME = "web-git-graph";
const PAGE_SIZE = 200;
/** Rows are rendered in blocks, so most scroll ticks have nothing to do. */
const ROW_BLOCK = 8;
const PANEL_MOTION = { duration: 200, easing: "cubic-bezier(0.2, 0, 0, 1)" };
const EVENT_NAMES: ReadonlyArray<keyof WebGitGraphElementEventMap> = [
  "gitgraph-commit-select",
  "gitgraph-commit-open",
  "gitgraph-compare",
  "gitgraph-file-open",
  "gitgraph-load-more",
  "gitgraph-error",
  "gitgraph-refresh",
  "gitgraph-context-menu"
];
/** The colours themselves are `--wgg-lane-*`, so each theme brings its own. */
const LANE_COLOURS = 7;
/**
 * Ctrl-click is the system context-menu gesture on Apple platforms, so it must
 * not double as the comparison modifier there.
 */
const IS_APPLE =
  typeof navigator !== "undefined" && /mac|iphone|ipad|ipod/i.test(navigator.userAgent ?? "");
/**
 * Placeholder bar widths, in percent. Fixed rather than random so a loading
 * skeleton never reshuffles between two renders of the same wait.
 */
const PENDING_ROW_WIDTHS = [78, 54, 88, 41, 69, 82, 47, 61];
const PENDING_FILE_WIDTHS = [64, 88, 45, 73, 52];
/** Squares in a file's change bar. */
const CHANGE_BAR = 5;

/** 16 px stroke drawings; see `.icon` for how they are painted. */
const ICONS = {
  branch: '<circle cx="4.5" cy="3.5" r="1.75"/><circle cx="4.5" cy="12.5" r="1.75"/><circle cx="11.5" cy="5.5" r="1.75"/><path d="M4.5 5.25v5.5M11.5 7.25c0 2.5-3 2.5-5 3.2"/>',
  tag: '<path d="M2.5 7.6V3.2c0-.4.3-.7.7-.7h4.4l5.7 5.7c.4.4.4 1 0 1.4l-3.7 3.7c-.4.4-1 .4-1.4 0L2.5 7.6z"/><circle cx="5.4" cy="5.4" r=".7"/>',
  remote: '<path d="M4.6 12.5a2.9 2.9 0 0 1-.3-5.8 3.9 3.9 0 0 1 7.5-.6 3.2 3.2 0 0 1-.3 6.4H4.6z"/>',
  stash: '<path d="M2.5 9.5h3l1 1.5h3l1-1.5h3v3.5h-11zM4 7h8M5 4.5h6"/>',
  search: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>',
  up: '<path d="M4 10l4-4 4 4"/>',
  down: '<path d="M4 6l4 4 4-4"/>',
  refresh: '<path d="M13 8a5 5 0 1 1-1.5-3.6L13 6M13 2.8V6H9.8"/>',
  theme: '<circle cx="8" cy="8" r="5.2"/><path d="M8 2.8a5.2 5.2 0 0 1 0 10.4z" fill="currentColor"/>',
  close: '<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>',
  copy: '<rect x="5.5" y="5.5" width="7.5" height="7.5" rx="1.4"/><path d="M10.5 3.2H4.6c-.8 0-1.4.6-1.4 1.4v5.9"/>',
  compare: '<path d="M5 3v7.5M2.8 8.4L5 10.6l2.2-2.2M11 13V5.5M8.8 7.6L11 5.4l2.2 2.2"/>',
  external: '<path d="M6.5 3.5h-3v9h9v-3M9.5 3h3.5v3.5M13 3L7.5 8.5"/>',
  check: '<path d="M3.8 8.4l2.8 2.8 5.6-6"/>'
};
type IconName = keyof typeof ICONS;
const REF_ICONS: Record<GitGraphRef["kind"], IconName> = {
  current: "branch",
  head: "branch",
  remote: "remote",
  tag: "tag",
  stash: "stash"
};

const STYLES = `
:host {
  /* Prefer VS Code / host theme tokens when present (they inherit into the
     shadow tree), then fall back to a neutral dark palette for standalone use. */
  --wgg-bg: var(--vscode-editor-background, #1e1e1e);
  --wgg-panel: var(--vscode-sideBar-background, var(--vscode-editorWidget-background, var(--vscode-editor-background, #252526)));
  --wgg-panel-raised: var(--vscode-editorWidget-background, var(--vscode-sideBar-background, #2d2d30));
  --wgg-ink: var(--vscode-foreground, var(--vscode-editor-foreground, #ececec));
  --wgg-muted: var(--vscode-descriptionForeground, #ababab);
  --wgg-faint: var(--vscode-disabledForeground, #929292);
  --wgg-line: var(--vscode-panel-border, var(--vscode-widget-border, #3a3a3c));
  --wgg-hover: var(--vscode-list-hoverBackground, #272728);
  --wgg-selected: var(--vscode-list-inactiveSelectionBackground, var(--vscode-editor-inactiveSelectionBackground, #2f3338));
  --wgg-accent: var(--vscode-focusBorder, #4fa3ff);
  --wgg-warning: var(--vscode-editorWarning-foreground, #e0b04a);
  --wgg-added: var(--vscode-gitDecoration-addedResourceForeground, #86c98f);
  --wgg-deleted: var(--vscode-gitDecoration-deletedResourceForeground, #f08a8a);
  --wgg-link: var(--vscode-textLink-foreground, var(--wgg-accent));
  --wgg-button: var(--vscode-button-background, var(--wgg-accent));
  --wgg-on-button: var(--vscode-button-foreground, #16181b);
  --wgg-match: color-mix(in srgb, var(--wgg-warning) 13%, transparent);
  --wgg-match-current: color-mix(in srgb, var(--wgg-warning) 26%, transparent);
  /* Derived rather than named by a host token, so they follow any theme. */
  --wgg-subtle: color-mix(in srgb, var(--wgg-muted) 94%, var(--wgg-bg));
  --wgg-details: color-mix(in srgb, var(--wgg-ink) 3%, var(--wgg-bg));
  --wgg-row-line: color-mix(in srgb, var(--wgg-ink) 7%, transparent);
  --wgg-lane-0: #4fa3ff; --wgg-lane-1: #ff8a3d; --wgg-lane-2: #3fc27a; --wgg-lane-3: #b98cff;
  --wgg-lane-4: #ff6f9c; --wgg-lane-5: #2cc3cf; --wgg-lane-6: #e8bd3f;
  --wgg-on-lane: #16181b;
  --wgg-row-height: 24px;
  --wgg-graph-width: 72px;
  --wgg-date-width: 142px;
  --wgg-author-width: 150px;
  --wgg-commit-width: 92px;
  display: block;
  min-height: 420px;
  color: var(--wgg-ink);
  font-family: var(--wgg-font, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif);
  background: var(--wgg-bg);
  border: 1px solid var(--wgg-line);
  overflow: hidden;
  color-scheme: dark;
  container-type: inline-size;
  container-name: wgg;
}
:host([theme="light"]) {
  --wgg-bg: var(--vscode-editor-background, #ffffff);
  --wgg-panel: var(--vscode-sideBar-background, var(--vscode-editorWidget-background, var(--vscode-editor-background, #f3f3f3)));
  --wgg-panel-raised: var(--vscode-editorWidget-background, var(--vscode-sideBar-background, #f8f8f8));
  --wgg-ink: var(--vscode-foreground, var(--vscode-editor-foreground, #1a1a1a));
  --wgg-muted: var(--vscode-descriptionForeground, #575757);
  --wgg-faint: var(--vscode-disabledForeground, #6a6a6a);
  --wgg-line: var(--vscode-panel-border, var(--vscode-widget-border, #d9d9d9));
  --wgg-hover: var(--vscode-list-hoverBackground, #f3f5f7);
  --wgg-selected: var(--vscode-list-inactiveSelectionBackground, var(--vscode-editor-inactiveSelectionBackground, #e6edf6));
  --wgg-accent: var(--vscode-focusBorder, #0a63c9);
  --wgg-warning: var(--vscode-editorWarning-foreground, #8a5a00);
  --wgg-added: var(--vscode-gitDecoration-addedResourceForeground, #1f7a36);
  --wgg-deleted: var(--vscode-gitDecoration-deletedResourceForeground, #b3302f);
  --wgg-on-button: var(--vscode-button-foreground, #ffffff);
  --wgg-match: #fff6d9;
  --wgg-match-current: #ffe49c;
  --wgg-lane-0: #0a63c9; --wgg-lane-1: #b84a00; --wgg-lane-2: #0f7a40; --wgg-lane-3: #7038d0;
  --wgg-lane-4: #c01f5c; --wgg-lane-5: #00717c; --wgg-lane-6: #7d5f00;
  --wgg-on-lane: #ffffff;
  color-scheme: light;
}
:host([hosted]) .theme-toggle { display: none; }
:host([density="compact"]) { --wgg-row-height: 20px; }
* { box-sizing: border-box; }
button, input, select { font: inherit; color: inherit; }
button { cursor: pointer; }
.icon {
  flex: none; display: block; width: 14px; height: 14px; fill: none; stroke: currentColor;
  stroke-width: 1.3; stroke-linecap: round; stroke-linejoin: round;
}
.shell { position: relative; min-height: inherit; height: 100%; display: grid; grid-template-rows: auto minmax(0, 1fr); }
.toolbar {
  min-height: 42px;
  display: flex;
  gap: 12px;
  align-items: center;
  padding: 6px 8px 6px 10px;
  background: var(--wgg-panel);
  border-bottom: 1px solid var(--wgg-line);
  font-size: 12px;
}
.branch-control, .remote-control { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.remote-control { color: var(--wgg-muted); cursor: pointer; }
.remote-control input { width: 14px; height: 14px; margin: 0; cursor: inherit; accent-color: var(--wgg-accent); }
.ref-select {
  height: 28px; max-width: min(250px, 40cqw); display: flex; align-items: center; gap: 6px;
  border: 1px solid var(--wgg-line); background: var(--wgg-bg); border-radius: 5px; padding: 0 8px;
  font-weight: 500;
}
.ref-select .icon { color: var(--wgg-muted); }
.ref-select:hover { background: var(--wgg-hover); }
.ref-select-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.caret .icon { width: 12px; height: 12px; stroke-width: 1.5; }
.repository-name {
  min-width: 0; flex: 1; color: var(--wgg-muted); overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; text-align: center; font-weight: 600;
}
.find {
  width: min(268px, 40cqw); height: 28px; display: flex; align-items: center; gap: 6px; padding: 0 2px 0 8px;
  border: 1px solid var(--wgg-line); border-radius: 5px; background: var(--wgg-bg); color: var(--wgg-muted);
}
.find:focus-within { border-color: var(--wgg-accent); box-shadow: 0 0 0 1px var(--wgg-accent); }
.search { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: transparent; color: var(--wgg-ink); font-size: 12px; }
.search::placeholder { color: var(--wgg-subtle); opacity: 1; }
button:focus-visible { outline: 1px solid var(--wgg-accent); outline-offset: -1px; }
.tools { display: flex; align-items: center; gap: 2px; margin-left: auto; }
.find-nav { display: flex; gap: 2px; }
.find-nav .icon-button { width: 24px; height: 24px; }
.search-count { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.icon-button {
  width: 26px; height: 26px; display: grid; place-items: center; padding: 0;
  border: 0; border-radius: 5px; background: transparent; color: var(--wgg-muted);
}
.icon-button .icon { width: 15px; height: 15px; }
.find + .icon-button { margin-left: 10px; }
.icon-button:hover:not(:disabled) { color: var(--wgg-ink); background: var(--wgg-hover); }
.icon-button:disabled { opacity: 0.5; cursor: default; }
.body {
  min-height: 0; position: relative;
}
.history { min-width: 0; height: 100%; display: grid; grid-template-rows: 30px minmax(0, 1fr); }
.header, .row {
  display: grid;
  /* Description may shrink to zero so the graph column keeps its reserved
     width; the commit message ellipsises before branch chips are clipped. */
  grid-template-columns:
    var(--wgg-graph-width) minmax(0, 1fr) var(--wgg-date-width)
    var(--wgg-author-width) var(--wgg-commit-width);
  align-items: center;
}
.header {
  padding-right: 10px; background: var(--wgg-bg); color: var(--wgg-muted);
  border-bottom: 1px solid var(--wgg-line); font-size: 11px; font-weight: 600;
}
/* Labels start where the cells below them do. */
.header .col-graph { padding-left: 12px; }
.header .col-description { padding-left: 4px; }
.scroller { position: relative; overflow: auto; min-height: 0; outline: none; scrollbar-color: var(--wgg-faint) transparent; }
.spacer { position: relative; min-width: max(100%, calc(var(--wgg-graph-width) + 280px + var(--wgg-date-width) + var(--wgg-author-width) + var(--wgg-commit-width))); }
.window { position: absolute; inset: 0 0 auto 0; min-height: 100%; }
.row {
  height: var(--wgg-row-height); padding-right: 10px;
  border-bottom: 1px solid var(--wgg-row-line);
  position: absolute; left: 0; right: 0; cursor: pointer; font-size: 12px;
}
.row:hover, .row.preview, .row.context-active { background: var(--wgg-hover); }
.row.selected { background: var(--wgg-selected); }
.row.match { background: var(--wgg-match); }
.row.match-current { background: var(--wgg-match-current); }
.row.compare { background: color-mix(in srgb, var(--wgg-accent) 18%, transparent); }
.row.merge .message, .row.stash .message, .message .prefix { color: var(--wgg-muted); }
.row.working-tree .message { font-weight: 600; }
.row:focus { outline: 1px solid var(--wgg-accent); outline-offset: -1px; }
.graph-cell { height: 100%; position: relative; overflow: hidden; }
.subject {
  min-width: 0; display: flex; align-items: center; gap: 6px; padding: 0 12px 0 4px;
  overflow: hidden; position: relative; z-index: 2;
}
.message { min-width: 0; flex: 1 1 auto; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Refs close the column, so that every message starts on the same line. Chips
   keep their full name unless together they would take over the row. */
.refs { flex: 0 0 auto; max-width: 60%; display: flex; justify-content: flex-end; gap: 4px; }
.ref {
  flex: 0 1 auto; min-width: 26px; height: 16px; display: flex; align-items: center; gap: 3px;
  font-size: 10.5px; line-height: 14px; padding: 0 5px; border-radius: 4px;
  border: 1px solid color-mix(in srgb, var(--wgg-ink) 24%, transparent);
  background: var(--wgg-bg); color: var(--wgg-muted);
}
.ref .icon { width: 11px; height: 11px; stroke-width: 1.5; }
.ref-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Branches carry their lane's colour in the outline and icon; only the
   checked-out one is solid, so "you are here" reads at a glance. */
.ref.head { border-color: color-mix(in srgb, var(--ref-color) 65%, transparent); color: var(--wgg-ink); font-weight: 500; }
.ref.head .icon { color: var(--ref-color); }
.ref.current { border-color: transparent; background: var(--ref-color); color: var(--wgg-on-lane); font-weight: 600; }
.author, .date, .oid {
  min-width: 0; padding-right: 8px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--wgg-ink); position: relative; z-index: 2;
}
.date { color: var(--wgg-muted); font-variant-numeric: tabular-nums; }
.date .time, .oid { color: var(--wgg-subtle); }
.row.selected .time, .row.selected .oid, .row.match .oid, .row.compare .oid { color: var(--wgg-muted); }
.row.match-current :is(.oid, .prefix) { color: var(--wgg-ink); }
.author { display: flex; align-items: center; gap: 6px; }
.author-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.avatar {
  position: relative; flex: none; width: 16px; height: 16px; border-radius: 50%; overflow: hidden;
  display: grid; place-items: center; font-size: 9px; font-weight: 600; line-height: 1; color: #fff;
  background: var(--avatar-color, var(--wgg-faint));
}
.avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
.shell[data-hide-date] { --wgg-date-width: 0px; }
.shell[data-hide-author] { --wgg-author-width: 0px; }
.shell[data-hide-commit] { --wgg-commit-width: 0px; }
.shell[data-hide-date] .col-date, .shell[data-hide-date] .date,
.shell[data-hide-author] .col-author, .shell[data-hide-author] .author,
.shell[data-hide-commit] .col-commit, .shell[data-hide-commit] .oid {
  padding: 0; visibility: hidden;
}
.menu {
  position: absolute; z-index: 20; min-width: 190px; max-width: min(320px, 90%); padding: 4px;
  background: var(--wgg-panel-raised); border: 1px solid var(--wgg-line); border-radius: 7px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 24%); font-size: 12px;
}
.menu-scroll { max-height: min(340px, 55vh); overflow: auto; scrollbar-color: var(--wgg-faint) transparent; }
.menu-item {
  width: 100%; height: 26px; display: flex; align-items: center; gap: 7px; padding: 0 8px;
  border: 0; border-radius: 4px; background: transparent; text-align: left; white-space: nowrap;
}
.menu-item:hover:not(:disabled) { background: var(--wgg-hover); }
.menu-item:disabled { color: var(--wgg-faint); cursor: default; }
.menu-icon { flex: none; width: 14px; color: var(--wgg-muted); }
.menu-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.menu-check { color: var(--wgg-accent); visibility: hidden; }
.menu-check .icon { stroke-width: 1.8; }
[aria-checked="true"] .menu-check { visibility: visible; }
.menu-group {
  padding: 7px 8px 3px; color: var(--wgg-subtle); font-size: 10.5px; font-weight: 600;
}
.menu-separator { height: 1px; margin: 4px 0; background: var(--wgg-line); }
.oid { font-family: var(--wgg-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 11px; }
.graph {
  /* Clip to the graph column so strokes never paint over description text, and
     paint above the expanded details panel so lanes cross it unbroken — the
     same layering vscode-git-graph uses for #commitGraph over #cdv. */
  position: absolute; left: 0; z-index: 4; pointer-events: none;
  width: var(--wgg-graph-width); overflow: hidden;
}
.graph path { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; }
.inline-details {
  position: absolute; left: 0; right: 0; z-index: 3;
  display: flex; overflow: hidden;
  padding-left: var(--wgg-graph-width);
  background: var(--wgg-details);
  border-top: 1px solid var(--wgg-line); border-bottom: 1px solid var(--wgg-line);
  font-size: 12px;
}
.details-summary {
  flex: 1 1 57%; min-width: 0; overflow: auto; padding: 12px 20px 12px 4px;
  display: flex; flex-direction: column; gap: 8px;
}
.details-summary > * { flex: none; }
.details-files { flex: 1 1 43%; min-width: 0; overflow: auto; padding: 8px; border-left: 1px solid var(--wgg-line); }
.details-close { position: absolute; top: 6px; right: 6px; z-index: 1; width: 22px; height: 22px; }
.details-heading { margin: 0; font-size: 15px; line-height: 20px; font-weight: 600; overflow-wrap: anywhere; }
.byline, .meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 11.5px; color: var(--wgg-muted); }
.byline strong { color: var(--wgg-ink); font-weight: 500; }
.byline .avatar { width: 18px; height: 18px; }
.meta { column-gap: 16px; color: var(--wgg-subtle); }
.meta .oid-value {
  color: var(--wgg-muted); overflow-wrap: anywhere;
  font: 11px/17px var(--wgg-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
}
.meta button.oid-value { padding: 0; border: 0; background: none; color: var(--wgg-link); }
.meta button.oid-value:hover { text-decoration: underline; }
.commit-body {
  margin: 0; max-width: 72ch; color: var(--wgg-muted); line-height: 18px;
  white-space: pre-wrap; overflow-wrap: anywhere;
}
/* Stays in reach under a long message; the panel's own padding is part of it. */
.actions {
  position: sticky; bottom: -12px; display: flex; flex-wrap: wrap; gap: 6px;
  margin: auto 0 -12px; padding: 8px 0 12px; background: var(--wgg-details);
}
.action {
  height: 24px; display: inline-flex; align-items: center; gap: 5px; padding: 0 9px 0 7px;
  border: 1px solid var(--wgg-line); border-radius: 5px; background: transparent; font-size: 11.5px; font-weight: 500;
}
.action .icon { width: 13px; height: 13px; }
.action:hover:not(:disabled) { background: var(--wgg-hover); }
.action:disabled { color: var(--wgg-muted); cursor: default; }
.action.primary { border-color: transparent; background: var(--wgg-button); color: var(--wgg-on-button); }
.action.primary:hover { background: color-mix(in srgb, var(--wgg-button) 88%, var(--wgg-ink)); }
.files-summary { display: flex; align-items: center; gap: 8px; height: 24px; margin: 0 0 4px; padding: 0 30px 0 8px; font-size: 11.5px; }
.files-summary strong { font-weight: 600; }
.tree, .tree ul { margin: 0; padding: 0; list-style: none; }
.tree ul { padding-left: 14px; }
.tree-dir, .tree-file {
  width: 100%; height: 22px; display: flex; align-items: center; gap: 6px; padding: 0 8px;
  border: 0; border-radius: 3px; background: transparent; text-align: left;
  font-size: 11.5px; white-space: nowrap;
}
.tree-dir:hover, .tree-file:hover { background: var(--wgg-hover); }
.tree-file.active { background: var(--wgg-selected); }
.twistie { flex: none; color: var(--wgg-subtle); }
.twistie .icon { width: 12px; height: 12px; stroke-width: 1.5; }
[aria-expanded="false"] > .twistie { transform: rotate(-90deg); }
.dir-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; color: var(--wgg-muted); }
.change-code {
  flex: none; width: 12px; text-align: center; color: var(--wgg-muted);
  font: 600 10.5px var(--wgg-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
}
.change-code.add { color: var(--wgg-added); }
.change-code.modify { color: var(--wgg-warning); }
.change-code.delete { color: var(--wgg-deleted); }
.change-code.rename, .change-code.copy { color: var(--wgg-link); }
.change-path { min-width: 0; flex: 1; overflow: hidden; text-overflow: ellipsis; }
.stats {
  flex: none; display: inline-flex; align-items: center; gap: 6px; color: var(--wgg-muted);
  font: 10.5px var(--wgg-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
  font-variant-numeric: tabular-nums;
}
.stats .added { color: var(--wgg-added); }
.stats .deleted { color: var(--wgg-deleted); }
.change-bar { display: inline-flex; gap: 1.5px; }
.change-bar i { width: 6px; height: 6px; border-radius: 1.5px; background: var(--wgg-deleted); }
.change-bar i.on { background: var(--wgg-added); }
.no-changes { margin: 0; padding: 4px 8px; color: var(--wgg-muted); font-size: 11.5px; }
.details-summary > .no-changes { padding: 0; }
.patch {
  margin: 0; padding: 10px; overflow: auto; border: 1px solid var(--wgg-line); border-radius: 5px;
  background: var(--wgg-bg); font: 10px/1.55 var(--wgg-mono, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); white-space: pre; tab-size: 2;
}
.empty, .loading, .error { display: grid; place-items: center; min-height: 220px; color: var(--wgg-muted); text-align: center; padding: 30px; }
.error { color: var(--wgg-deleted); }
/* Waiting states breathe rather than blink: a slow opacity swell on the whole
   surface plus a sheen travelling along each placeholder bar. Both animate only
   opacity and transform, so they stay smooth while Git is being read. */
@keyframes wgg-breathe { 0%, 100% { opacity: 0.5; } 50% { opacity: 0.9; } }
@keyframes wgg-sheen { from { transform: translateX(-100%); } to { transform: translateX(100%); } }
.pending { position: relative; animation: wgg-breathe 2.6s ease-in-out infinite; }
.pending-bar {
  position: relative; overflow: hidden; height: 8px; border-radius: 2px;
  background: color-mix(in srgb, var(--wgg-line) 55%, transparent);
}
.pending-bar::after {
  content: ""; position: absolute; inset: 0;
  background: linear-gradient(
    100deg,
    transparent 18%,
    color-mix(in srgb, var(--wgg-muted) 40%, transparent) 50%,
    transparent 82%
  );
  animation: wgg-sheen 2.2s linear infinite;
}
.pending-dot {
  justify-self: start; margin-left: 11.5px;
  width: 9px; height: 9px; border-radius: 50%;
  background: color-mix(in srgb, var(--wgg-muted) 45%, transparent);
}
/* Laid out on the row grid, so the placeholder occupies exactly the space the
   history is about to take: the first paint settles instead of jumping. */
.pending-rows { position: relative; display: grid; align-content: start; }
.pending-rows::before {
  content: ""; position: absolute; left: 15.5px; top: 12px; bottom: 12px; width: 1px;
  background: color-mix(in srgb, var(--wgg-muted) 30%, transparent);
}
.pending-row {
  display: grid; grid-template-columns: var(--wgg-graph-width) minmax(0, 1fr);
  align-items: center; height: var(--wgg-row-height); padding-right: 10px;
}
.pending-label { color: var(--wgg-muted); font-size: 12px; text-align: center; }
.loading-view { position: relative; min-height: 220px; height: 100%; overflow: hidden; }
/* A soft wash breathing over the whole surface, so the wait reads as one
   living panel rather than eight bars ticking on their own. */
.loading-view::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(
    62% 58% at 42% 34%,
    color-mix(in srgb, var(--wgg-accent) 12%, transparent),
    transparent 72%
  );
  animation: wgg-breathe 3.6s ease-in-out infinite;
}
.loading-view .pending-label { position: relative; padding: 22px 20px 0; }
.details-pending { display: grid; gap: 11px; padding: 8px 2px 0; }
.details-pending .pending-bar { height: 7px; }
@media (prefers-reduced-motion: reduce) {
  .pending, .pending-bar::after, .loading-view::after { animation: none; }
  .pending { opacity: 0.7; }
}
.load-more { position: absolute; left: 50%; display: block; margin: 8px 0; transform: translateX(-50%); }
/* Use the host width — not the IDE window — so a narrow webview/side panel
   collapses columns the same way a narrow browser window would. */
@container wgg (max-width: 760px) {
  .toolbar { gap: 8px; }
  .remote-control, .repository-name, .find { display: none; }
  .branch-control { flex: 1; min-width: 0; }
  .ref-select { flex: 1; max-width: none; }
  .header, .row {
    grid-template-columns: var(--wgg-graph-width) minmax(0, 1fr) var(--wgg-commit-width);
  }
  .spacer {
    min-width: max(100%, calc(var(--wgg-graph-width) + 160px + var(--wgg-commit-width)));
  }
  .col-date, .col-author, .date, .author { display: none; }
  /* The lanes cross the panel here too, so its text keeps clear of them. */
  .inline-details { flex-direction: column; padding-left: min(var(--wgg-graph-width), 40%); }
  .details-files { border-left: 0; border-top: 1px solid var(--wgg-line); }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition-duration: 0.001ms !important; animation-duration: 0.001ms !important; }
}
`;

function revisionFor(commit: GitGraphCommit): GitGraphRevision {
  if (commit.kind === "working-tree") return { kind: "working-tree" };
  if (commit.kind === "stash") return { kind: "stash", oid: commit.oid };
  return { kind: "commit", oid: commit.oid };
}

function shortOid(oid: string): string {
  return oid.startsWith("__") ? oid.replaceAll("_", "") : oid.slice(0, 8);
}

function shortRefName(name: string): string {
  return name.replace(/^refs\/(heads|tags|remotes)\//, "");
}

export type GitGraphDateFormat = "datetime" | "date" | "relative";

const RELATIVE_UNITS: ReadonlyArray<readonly [Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 31_536_000_000],
  ["month", 2_592_000_000],
  ["week", 604_800_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000]
];

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function formatDate(value: string | undefined, format: GitGraphDateFormat = "datetime"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.valueOf())) return value;
  if (format === "relative") {
    const elapsed = date.valueOf() - Date.now();
    const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    for (const [unit, milliseconds] of RELATIVE_UNITS) {
      if (Math.abs(elapsed) >= milliseconds) {
        return relative.format(Math.round(elapsed / milliseconds), unit);
      }
    }
    return relative.format(Math.round(elapsed / 1000), "second");
  }
  // Slash-joined and zero-padded: narrower than a localised month name and
  // still scannable as a column.
  const day = `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(date.getDate())}`;
  return format === "date" ? day : `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const AVATAR_URLS = new Map<string, string>();
const AVATAR_PENDING = new Set<string>();

function avatarColour(email: string): string {
  let hash = 0;
  for (let index = 0; index < email.length; index += 1) {
    hash = (hash * 31 + email.charCodeAt(index)) % 360;
  }
  // Spread by the golden angle, so that similar addresses do not look alike.
  return `hsl(${(hash * 137) % 360} 38% 34%)`;
}

/**
 * Gravatar accepts the SHA-256 of the normalised address. `d=404` keeps authors
 * without a hosted avatar on the locally drawn initial instead of serving a
 * generated identicon.
 */
async function gravatarUrl(email: string): Promise<string | undefined> {
  if (typeof crypto === "undefined" || !crypto.subtle) return undefined;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email));
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `https://www.gravatar.com/avatar/${hex}?s=48&d=404`;
}

interface FileTreeNode {
  dirs: Map<string, FileTreeNode>;
  files: GitGraphChange[];
}

/** Revisions a clicked file is diffed between, for both details and compare mode. */
interface FileDiffContext {
  base: GitGraphRevision;
  head: GitGraphRevision;
  comparison?: GitGraphComparison;
}

function buildFileTree(changes: readonly GitGraphChange[]): FileTreeNode {
  const root: FileTreeNode = { dirs: new Map(), files: [] };
  for (const change of changes) {
    const parts = change.path.split("/");
    let node = root;
    for (const part of parts.slice(0, -1)) {
      let next = node.dirs.get(part);
      if (!next) {
        next = { dirs: new Map(), files: [] };
        node.dirs.set(part, next);
      }
      node = next;
    }
    node.files.push(change);
  }
  return root;
}

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

/** A breathing stack of placeholder bars standing in for content being read. */
function pendingBars(widths: readonly number[]): HTMLElement {
  const container = document.createElement("div");
  container.className = "pending details-pending";
  container.setAttribute("aria-hidden", "true");
  container.innerHTML = widths
    .map((width) => `<span class="pending-bar" style="width:${width}%"></span>`)
    .join("");
  return container;
}

function svgElement<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string>
): SVGElementTagNameMap[K] {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function laneColour(colour: number): string {
  return `var(--wgg-lane-${colour % LANE_COLOURS})`;
}

function icon(name: IconName): string {
  return `<svg class="icon" viewBox="0 0 16 16" aria-hidden="true">${ICONS[name]}</svg>`;
}

function textElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text: string
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function laneX(lane: number): number {
  return 16 + lane * 16;
}

const HTMLElementBase = (
  typeof HTMLElement === "undefined" ? class {} : HTMLElement
) as typeof HTMLElement;

export class WebGitGraphElement extends HTMLElementBase {
  static observedAttributes = ["theme", "density", "columns", "date-format", "date-type", "avatars"];

  #provider?: GitGraphProvider;
  #page: GitGraphPage = { commits: [], refs: [], hasMore: false };
  #layout: GitGraphLayout = layoutGitGraph([]);
  #search = "";
  #matches: readonly number[] = [];
  #matchCursor = -1;
  #selectedRefs: readonly string[] = [];
  #menu?: HTMLElement;
  #menuClose?: () => void;
  #menuSync?: () => void;
  #contextOid?: string;
  #selectedOid?: string;
  #compareOid?: string;
  #details?: GitGraphCommitDetails;
  #comparison?: GitGraphComparison;
  #fileDiff?: GitGraphFileDiff;
  #collapsedDirs = new Set<string>();
  #detailsElement?: HTMLElement;
  /** What the panel was last built from; see #renderDetailsPanel. */
  #detailsSignature?: readonly unknown[];
  #detailsPending = false;
  /** Why the open panel has no file list, when reading it failed. */
  #detailsError?: string;
  #loading = false;
  #loadingMore = false;
  /** Set when a next page failed, so scrolling does not keep re-requesting it. */
  #loadMoreFailed = false;
  #error?: string;
  /** The history request in flight, if any. */
  #abort?: AbortController;
  #diffAbort?: AbortController;
  #rowHeight = 24;
  /** Enough to cover the panel's height while it slides open. */
  #overscan = 12;
  /** Rendered rows by oid; dropped whenever what a row shows may have changed. */
  #rows = new Map<string, HTMLElement>();
  #renderedRange?: string;
  /** The running open, close or move of the details panel. */
  #motion: Animation[] = [];
  /** Where the panel was before the running move; the graph is split there too. */
  #movedFrom = -1;
  #detailsHeight = 240;
  #showRemoteRefs = true;
  #root: ShadowRoot;

  /** Type-safe listeners: `event.detail` is inferred from the event name. */
  addEventListener<K extends keyof WebGitGraphElementEventMap>(
    type: K,
    listener: (this: WebGitGraphElement, event: WebGitGraphElementEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): void;
  addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions
  ): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions): void {
    super.addEventListener(type, listener, options);
  }

  removeEventListener<K extends keyof WebGitGraphElementEventMap>(
    type: K,
    listener: (this: WebGitGraphElement, event: WebGitGraphElementEventMap[K]) => void,
    options?: boolean | EventListenerOptions
  ): void;
  removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | EventListenerOptions
  ): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject, options?: boolean | EventListenerOptions): void {
    super.removeEventListener(type, listener, options);
  }

  /** Assign these on* properties instead of calling addEventListener. */
  ongitgraphcommitselect: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-commit-select"]) => void) | null = null;
  ongitgraphcommitopen: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-commit-open"]) => void) | null = null;
  ongitgraphcompare: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-compare"]) => void) | null = null;
  ongitgraphfileopen: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-file-open"]) => void) | null = null;
  ongitgraphloadmore: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-load-more"]) => void) | null = null;
  ongitgrapherror: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-error"]) => void) | null = null;
  ongitgraphrefresh: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-refresh"]) => void) | null = null;
  ongitgraphcontextmenu: ((this: WebGitGraphElement, event: WebGitGraphElementEventMap["gitgraph-context-menu"]) => void) | null = null;

  constructor() {
    super();
    this.#root = this.attachShadow({ mode: "open" });
    this.#root.innerHTML = `<style>${STYLES}</style><div class="shell"></div>`;
    for (const name of EVENT_NAMES) {
      super.addEventListener(name, (event) => {
        const handlers = this as unknown as Record<string, ((event: Event) => void) | null>;
        handlers[`on${name.replaceAll("-", "")}`]?.(event);
      });
    }
  }

  connectedCallback(): void {
    this.#renderShell();
    if (this.#provider && this.#page.commits.length === 0) void this.#load(false);
  }

  disconnectedCallback(): void {
    this.#closeMenu();
  }

  attributeChangedCallback(): void {
    this.#rowHeight = this.getAttribute("density") === "compact" ? 20 : 24;
    this.#applyColumns();
    this.#rows.clear();
    void this.#resolveAvatars();
    this.#renderWindow();
  }

  get provider(): GitGraphProvider | undefined {
    return this.#provider;
  }

  set provider(value: GitGraphProvider | undefined) {
    this.#provider = value;
    if (!value) return;
    // A new provider is a new data source: the previous page's repositoryId and
    // cursor must not be replayed against it, or the provider's own default
    // repository is shadowed by the stale one.
    this.#selectedRefs = [];
    this.#page = {
      ...this.#page,
      repositoryId: undefined,
      repositoryName: undefined,
      cursor: undefined,
      hasMore: false
    };
    if (this.isConnected) void this.#load(false);
  }

  get data(): GitGraphPage {
    return this.#page;
  }

  set data(value: GitGraphPage) {
    this.setData(value);
  }

  get theme(): string {
    return this.getAttribute("theme") ?? "dark";
  }

  set theme(value: string) {
    this.setAttribute("theme", value);
  }

  get density(): string {
    return this.getAttribute("density") ?? "comfortable";
  }

  set density(value: string) {
    this.setAttribute("density", value);
  }

  /** Comma-separated subset of `date,author,commit`; graph and description always show. */
  get columns(): string {
    return this.getAttribute("columns") ?? "date,author,commit";
  }

  set columns(value: string) {
    this.setAttribute("columns", value);
  }

  get dateFormat(): GitGraphDateFormat {
    const value = this.getAttribute("date-format");
    return value === "date" || value === "relative" ? value : "datetime";
  }

  set dateFormat(value: GitGraphDateFormat) {
    this.setAttribute("date-format", value);
  }

  get dateType(): "committed" | "authored" {
    return this.getAttribute("date-type") === "authored" ? "authored" : "committed";
  }

  set dateType(value: "committed" | "authored") {
    this.setAttribute("date-type", value);
  }

  /** Off by default: resolving avatars discloses author addresses to Gravatar. */
  get avatars(): boolean {
    const value = this.getAttribute("avatars");
    return value !== null && value !== "false" && value !== "off";
  }

  set avatars(value: boolean) {
    if (value) this.setAttribute("avatars", "");
    else this.removeAttribute("avatars");
  }

  /** Refs the history is walked from; empty means every tip. */
  get refs(): readonly string[] {
    return this.#selectedRefs;
  }

  set refs(value: readonly string[]) {
    this.#applyRefs([...value]);
  }

  /**
   * Re-reads the current page in place. The scroll position and the open commit
   * are kept, so a manual refresh — or a host that refreshes on every Git
   * change — does not throw the reader back to the top of the history.
   */
  refresh(): void {
    const event = new CustomEvent("gitgraph-refresh", {
      bubbles: true,
      composed: true,
      cancelable: true,
      detail: { repositoryId: this.#page.repositoryId }
    });
    if (this.dispatchEvent(event) && this.#provider) void this.#load(false, true);
  }

  setData(page: GitGraphPage): void {
    this.#page = {
      ...page,
      commits: [...page.commits],
      refs: [...page.refs]
    };
    this.#selectedOid = undefined;
    this.#compareOid = undefined;
    this.#details = undefined;
    this.#detailsPending = false;
    this.#detailsError = undefined;
    this.#comparison = undefined;
    this.#error = undefined;
    this.#loadMoreFailed = false;
    this.#collapsedDirs.clear();
    this.#recompute();
    this.#root.querySelector<HTMLElement>(".scroller")?.scrollTo({ top: 0 });
  }

  appendPage(page: GitGraphPage): void {
    const scrollTop = this.#root.querySelector<HTMLElement>(".scroller")?.scrollTop ?? 0;
    this.#page = this.#joinPages(this.#page, page);
    this.#recompute();
    queueMicrotask(() => {
      const scroller = this.#root.querySelector<HTMLElement>(".scroller");
      if (!scroller) return;
      scroller.scrollTop = scrollTop;
      this.#renderWindow();
    });
  }

  selectCommit(oid: string): void {
    const commit = this.#page.commits.find((item) => item.oid === oid);
    if (!commit) return;
    const previous = this.#selectedIndex();
    this.#selectedOid = oid;
    this.#compareOid = undefined;
    this.#comparison = undefined;
    this.#detailsError = undefined;
    this.#clearFileDiff();
    this.#collapsedDirs.clear();
    this.dispatchEvent(
      new CustomEvent("gitgraph-commit-select", {
        bubbles: true,
        composed: true,
        detail: { commit }
      })
    );
    void this.#loadDetails(commit);
    this.#movePanel(previous);
    queueMicrotask(() => this.#revealDetails(commit.oid));
  }

  async compareCommits(baseOid: string, headOid: string): Promise<void> {
    const base = this.#page.commits.find((item) => item.oid === baseOid);
    const head = this.#page.commits.find((item) => item.oid === headOid);
    if (!base || !head || !this.#provider?.compare) return;
    const previous = this.#selectedIndex();
    this.#selectedOid = baseOid;
    this.#compareOid = headOid;
    this.#clearFileDiff();
    this.#comparison = undefined;
    this.#detailsError = undefined;
    this.#collapsedDirs.clear();
    this.#movePanel(previous);
    const superseded = () => this.#selectedOid !== baseOid || this.#compareOid !== headOid;
    try {
      const comparison = await this.#provider.compare(
        this.#page.repositoryId,
        revisionFor(base),
        revisionFor(head)
      );
      if (superseded()) return;
      this.#comparison = comparison;
      this.dispatchEvent(
        new CustomEvent("gitgraph-compare", {
          bubbles: true,
          composed: true,
          detail: this.#comparison
        })
      );
    } catch (error) {
      if (superseded()) return;
      this.#emitError(error);
      this.#detailsError = this.#error;
    }
    this.#renderDetailsPanel();
  }

  focusCommit(oid: string): void {
    const index = this.#page.commits.findIndex((commit) => commit.oid === oid);
    if (index < 0) return;
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    scroller?.scrollTo({
      top: this.#rowTop(index, this.#selectedIndex()),
      behavior: "smooth"
    });
    queueMicrotask(() => {
      this.#root.querySelector<HTMLElement>(`.row[data-oid="${CSS.escape(oid)}"]`)?.focus();
    });
  }

  #joinPages(left: GitGraphPage, right: GitGraphPage): GitGraphPage {
    const seen = new Set(left.commits.map((commit) => commit.oid));
    return {
      ...left,
      ...right,
      commits: [...left.commits, ...right.commits.filter((commit) => !seen.has(commit.oid))],
      refs: this.#mergeRefs(left.refs, right.refs)
    };
  }

  #mergeRefs(left: readonly GitGraphRef[], right: readonly GitGraphRef[]): GitGraphRef[] {
    const refs = new Map(left.map((ref) => [`${ref.kind}:${ref.name}`, ref]));
    for (const ref of right) refs.set(`${ref.kind}:${ref.name}`, ref);
    return [...refs.values()];
  }

  #recompute(): void {
    this.#layout = layoutGitGraph(this.#page.commits);
    this.#rows.clear();
    this.#updateMatches(false);
    this.#renderShell();
    this.#applyColumns();
    this.#updateToolbar();
    void this.#resolveAvatars();
    this.#renderWindow();
  }

  /**
   * Builds the static shell once. Rebuilding it on data changes would destroy
   * the search input mid-typing (dropping focus after every keystroke), so all
   * data-driven updates go through #updateToolbar and #renderWindow instead.
   */
  #renderShell(): void {
    const shell = this.#root.querySelector<HTMLElement>(".shell");
    if (!shell || shell.querySelector(".toolbar")) return;
    shell.innerHTML = `
      <div class="toolbar">
        <div class="branch-control">
          <button class="ref-select" type="button" aria-haspopup="menu" aria-expanded="false"
            aria-label="Select branches and tags">
            ${icon("branch")}<span class="ref-select-label">All branches</span><span class="caret">${icon("down")}</span>
          </button>
        </div>
        <label class="remote-control">
          <input class="remote-toggle" type="checkbox" checked>
          <span>Remote branches</span>
        </label>
        <span class="repository-name"></span>
        <div class="tools">
          <div class="find">
            ${icon("search")}
            <input class="search" type="search" placeholder="Find commits" aria-label="Search commits">
            <span class="search-count" hidden></span>
            <span class="find-nav">
              <button class="icon-button search-prev" type="button" aria-label="Previous match" disabled>${icon("up")}</button>
              <button class="icon-button search-next" type="button" aria-label="Next match" disabled>${icon("down")}</button>
            </span>
          </div>
          <button class="icon-button refresh" type="button" aria-label="Refresh" title="Refresh">${icon("refresh")}</button>
          <button class="icon-button theme-toggle" type="button" aria-label="Toggle theme">${icon("theme")}</button>
        </div>
      </div>
      <div class="body">
        <section class="history">
          <div class="header" aria-hidden="true">
            <span class="col-graph">Graph</span><span class="col-description">Description</span
            ><span class="col-date">Date</span><span class="col-author">Author</span
            ><span class="col-commit">Commit</span>
          </div>
          <div class="scroller" role="treegrid" aria-label="Git commit history" tabindex="0">
            <div class="spacer"><div class="window"></div></div>
          </div>
        </section>
      </div>`;

    const search = shell.querySelector<HTMLInputElement>(".search")!;
    search.value = this.#search;
    search.addEventListener("input", () => {
      this.#search = search.value;
      this.#updateMatches(true);
      this.#updateToolbar();
      this.#renderWindow();
      this.#scrollToMatch();
    });
    search.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        this.#gotoMatch(event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape" && search.value) {
        event.stopPropagation();
        search.value = "";
        this.#search = "";
        this.#updateMatches(true);
        this.#updateToolbar();
        this.#renderWindow();
      }
    });
    shell.querySelector(".search-prev")?.addEventListener("click", () => this.#gotoMatch(-1));
    shell.querySelector(".search-next")?.addEventListener("click", () => this.#gotoMatch(1));
    shell.querySelector(".refresh")?.addEventListener("click", () => this.refresh());
    shell.querySelector(".theme-toggle")?.addEventListener("click", () => {
      this.theme = this.theme === "light" ? "dark" : "light";
    });
    const remoteToggle = shell.querySelector<HTMLInputElement>(".remote-toggle")!;
    remoteToggle.checked = this.#showRemoteRefs;
    remoteToggle.addEventListener("change", () => {
      this.#showRemoteRefs = remoteToggle.checked;
      this.#rows.clear();
      this.#closeMenu();
      this.#renderWindow();
    });
    const refSelect = shell.querySelector<HTMLButtonElement>(".ref-select")!;
    refSelect.addEventListener("click", () => {
      if (this.#menu?.dataset.menu === "refs") this.#closeMenu();
      else this.#openRefMenu(refSelect);
    });
    const scroller = shell.querySelector<HTMLElement>(".scroller")!;
    scroller.addEventListener("scroll", () => {
      this.#renderWindow(true);
      if (
        this.#page.hasMore &&
        !this.#loadMoreFailed &&
        scroller.scrollTop + scroller.clientHeight > scroller.scrollHeight - this.#rowHeight * 4
      ) {
        void this.#load(true);
      }
    });
    scroller.addEventListener("keydown", (event) => this.#onKeyDown(event));
    this.#renderWindow();
  }

  #updateToolbar(): void {
    const shell = this.#root.querySelector<HTMLElement>(".shell");
    if (!shell || !shell.querySelector(".toolbar")) return;
    shell.querySelector<HTMLElement>(".repository-name")!.textContent =
      this.#page.repositoryName ?? this.#page.repositoryId ?? "data provider";

    const selected = this.#selectedRefs;
    shell.querySelector<HTMLElement>(".ref-select-label")!.textContent =
      selected.length === 0
        ? "All branches"
        : selected.length === 1
          ? shortRefName(selected[0]!)
          : `${selected.length} selected`;
    this.#updateSearchStatus();
  }

  #applyColumns(): void {
    const shell = this.#root.querySelector<HTMLElement>(".shell");
    if (!shell) return;
    const attribute = this.getAttribute("columns");
    const wanted =
      attribute === null
        ? undefined
        : new Set(attribute.split(",").map((name) => name.trim().toLowerCase()).filter(Boolean));
    for (const column of ["date", "author", "commit"] as const) {
      shell.toggleAttribute(`data-hide-${column}`, wanted !== undefined && !wanted.has(column));
    }
  }

  #openMenu(name: string, anchor?: HTMLElement): HTMLElement {
    this.#closeMenu();
    const shell = this.#root.querySelector<HTMLElement>(".shell")!;
    const menu = document.createElement("div");
    menu.className = "menu";
    menu.dataset.menu = name;
    menu.setAttribute("role", "menu");
    shell.append(menu);
    this.#menu = menu;
    // Pointer events are watched on the document so a click anywhere — including
    // outside this shadow root — dismisses the menu. The anchor is excluded so
    // its own click can toggle the menu closed instead of reopening it.
    const onPointerDown = (event: Event) => {
      const path = event.composedPath();
      if (!path.includes(menu) && !(anchor && path.includes(anchor))) this.#closeMenu();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      this.#closeMenu();
    };
    const onReflow = () => this.#closeMenu();
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    scroller?.addEventListener("scroll", onReflow);
    window.addEventListener("resize", onReflow);
    this.#menuClose = () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      scroller?.removeEventListener("scroll", onReflow);
      window.removeEventListener("resize", onReflow);
      menu.remove();
    };
    anchor?.setAttribute("aria-expanded", "true");
    return menu;
  }

  #closeMenu(): void {
    const close = this.#menuClose;
    this.#menu = undefined;
    this.#menuClose = undefined;
    this.#menuSync = undefined;
    this.#contextOid = undefined;
    close?.();
    this.#markContextRow();
    this.#root.querySelector<HTMLElement>(".ref-select")?.setAttribute("aria-expanded", "false");
  }

  /** Toggles the marker class in place; re-rendering the window would undo the
   * very thing this exists to avoid. */
  #markContextRow(): void {
    for (const row of this.#root.querySelectorAll<HTMLElement>(".row")) {
      row.classList.toggle("context-active", row.dataset.oid === this.#contextOid);
    }
  }

  /** Clamps the menu inside the host so it never spills out of the component. */
  #positionMenu(menu: HTMLElement, left: number, top: number): void {
    menu.style.left = "0px";
    menu.style.top = "0px";
    const host = this.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(Math.max(4, left), Math.max(4, host.width - box.width - 4))}px`;
    menu.style.top = `${Math.min(Math.max(4, top), Math.max(4, host.height - box.height - 4))}px`;
  }

  #menuItem(
    label: string,
    options: { icon?: IconName; colour?: string; enabled?: boolean; checked?: boolean; onSelect: () => void }
  ): HTMLButtonElement {
    const item = document.createElement("button");
    item.className = "menu-item";
    item.type = "button";
    item.setAttribute("role", options.checked === undefined ? "menuitem" : "menuitemcheckbox");
    item.disabled = options.enabled === false;
    const symbol = document.createElement("span");
    symbol.className = "menu-icon";
    if (options.icon) symbol.innerHTML = icon(options.icon);
    if (options.colour) symbol.style.color = options.colour;
    item.append(symbol, textElement("span", "menu-label", label));
    if (options.checked !== undefined) {
      item.setAttribute("aria-checked", String(options.checked));
      const check = document.createElement("span");
      check.className = "menu-check";
      check.innerHTML = icon("check");
      item.append(check);
    }
    item.addEventListener("click", options.onSelect);
    return item;
  }

  #openRefMenu(anchor: HTMLElement): void {
    const menu = this.#openMenu("refs", anchor);
    const groups: ReadonlyArray<readonly [string, GitGraphRef["kind"]]> = [
      ["Local branches", "head"],
      ["Remote branches", "remote"],
      ["Tags", "tag"]
    ];
    const items = new Map<string, HTMLElement>();
    const colours = new Map(this.#layout.nodes.map((node) => [node.oid, laneColour(node.colour)]));
    const allItem = this.#menuItem("All branches", {
      icon: "branch",
      checked: this.#selectedRefs.length === 0,
      onSelect: () => this.#applyRefs([])
    });
    menu.append(allItem);
    const scroll = document.createElement("div");
    scroll.className = "menu-scroll";
    let count = 0;
    for (const [heading, kind] of groups) {
      const refs = this.#page.refs.filter(
        (ref) => ref.kind === kind && (kind !== "remote" || this.#showRemoteRefs)
      );
      if (refs.length === 0) continue;
      const title = document.createElement("div");
      title.className = "menu-group";
      title.textContent = heading;
      scroll.append(title);
      for (const ref of refs) {
        const item = this.#menuItem(shortRefName(ref.name), {
          icon: REF_ICONS[kind],
          // Matches the lane on screen; a branch further down has none yet.
          colour: kind === "head" ? colours.get(ref.target) : undefined,
          checked: this.#selectedRefs.includes(ref.name),
          onSelect: () => this.#toggleRef(ref.name)
        });
        items.set(ref.name, item);
        scroll.append(item);
        count += 1;
      }
    }
    if (count > 0) {
      menu.append(Object.assign(document.createElement("div"), { className: "menu-separator" }), scroll);
    }
    // Ticking a branch keeps the menu open, so the checks are refreshed in
    // place rather than by rebuilding (which would lose the scroll position).
    this.#menuSync = () => {
      const active = new Set(this.#selectedRefs);
      allItem.setAttribute("aria-checked", String(active.size === 0));
      for (const [name, item] of items) item.setAttribute("aria-checked", String(active.has(name)));
    };
    const anchorBox = anchor.getBoundingClientRect();
    const host = this.getBoundingClientRect();
    this.#positionMenu(menu, anchorBox.left - host.left, anchorBox.bottom - host.top + 2);
  }

  #toggleRef(name: string): void {
    const next = new Set(this.#selectedRefs);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    this.#applyRefs([...next]);
  }

  #applyRefs(refs: readonly string[]): void {
    this.#selectedRefs = refs;
    this.#updateToolbar();
    this.#menuSync?.();
    if (this.#provider) void this.#load(false);
  }

  #openCommitMenu(commit: GitGraphCommit, clientX: number, clientY: number): void {
    const proceed = this.dispatchEvent(
      new CustomEvent("gitgraph-context-menu", {
        bubbles: true,
        composed: true,
        cancelable: true,
        detail: { commit, clientX, clientY }
      })
    );
    if (!proceed) return;
    const menu = this.#openMenu("commit");
    this.#contextOid = commit.oid;
    this.#markContextRow();
    const subject = commit.message.split("\n", 1)[0] ?? "";
    menu.append(
      this.#menuItem("Copy commit hash", {
        icon: "copy",
        enabled: commit.kind !== "working-tree",
        onSelect: () => {
          this.#closeMenu();
          void this.#copy(commit.oid);
        }
      }),
      this.#menuItem("Copy commit subject", {
        enabled: subject.length > 0,
        onSelect: () => {
          this.#closeMenu();
          void this.#copy(subject);
        }
      }),
      this.#menuItem("Compare with selected commit", {
        icon: "compare",
        enabled: Boolean(
          this.#selectedOid && this.#selectedOid !== commit.oid && this.#provider?.compare
        ),
        onSelect: () => {
          const base = this.#selectedOid;
          this.#closeMenu();
          if (base) void this.compareCommits(base, commit.oid);
        }
      })
    );
    if (commit.url) {
      const url = commit.url;
      menu.append(
        Object.assign(document.createElement("div"), { className: "menu-separator" }),
        this.#menuItem("Open in remote", {
          icon: "external",
          onSelect: () => {
            this.#closeMenu();
            window.open(url, "_blank", "noopener,noreferrer");
          }
        })
      );
    }
    const host = this.getBoundingClientRect();
    this.#positionMenu(menu, clientX - host.left, clientY - host.top);
  }

  async #copy(value: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      // Embedded hosts can deny clipboard permission; fall back to a detached
      // selection copy.
      const area = document.createElement("textarea");
      area.value = value;
      area.setAttribute("aria-hidden", "true");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
  }

  #avatarElement(commit: GitGraphCommit): HTMLElement {
    const email = commit.author?.email?.trim().toLowerCase() ?? "";
    const avatar = document.createElement("span");
    avatar.className = "avatar";
    avatar.setAttribute("aria-hidden", "true");
    const initial = document.createElement("span");
    initial.textContent = (commit.author?.name ?? "?").trim().slice(0, 1).toUpperCase() || "?";
    avatar.append(initial);
    if (email) avatar.style.setProperty("--avatar-color", avatarColour(email));
    const url = commit.author?.avatarUrl ?? (email ? AVATAR_URLS.get(email) : undefined);
    if (url) {
      const image = document.createElement("img");
      image.src = url;
      image.alt = "";
      // Rows only exist near the viewport, and decoding in step with the row
      // keeps the initial from flashing through each time one is created.
      image.decoding = "sync";
      // Authors without a hosted avatar keep the initial underneath.
      image.addEventListener("error", () => image.remove());
      avatar.append(image);
    }
    return avatar;
  }

  async #resolveAvatars(): Promise<void> {
    if (!this.avatars) return;
    const pending = new Set<string>();
    for (const commit of this.#page.commits) {
      const email = commit.author?.email?.trim().toLowerCase();
      if (email && !commit.author?.avatarUrl && !AVATAR_URLS.has(email) && !AVATAR_PENDING.has(email)) {
        pending.add(email);
      }
    }
    if (pending.size === 0) return;
    for (const email of pending) AVATAR_PENDING.add(email);
    await Promise.all(
      [...pending].map(async (email) => {
        const url = await gravatarUrl(email).catch(() => undefined);
        if (url) AVATAR_URLS.set(email, url);
        AVATAR_PENDING.delete(email);
      })
    );
    this.#rows.clear();
    this.#renderWindow();
  }

  #updateMatches(resetCursor: boolean): void {
    const needle = this.#search.trim().toLocaleLowerCase();
    if (!needle) {
      this.#matches = [];
      this.#matchCursor = -1;
      return;
    }
    const matches: number[] = [];
    this.#page.commits.forEach((commit, index) => {
      const author = `${commit.author?.name ?? ""} ${commit.author?.email ?? ""}`;
      if (`${commit.oid} ${commit.message} ${author}`.toLocaleLowerCase().includes(needle)) {
        matches.push(index);
      }
    });
    this.#matches = matches;
    this.#matchCursor = matches.length === 0
      ? -1
      : resetCursor
        ? 0
        : Math.min(Math.max(this.#matchCursor, 0), matches.length - 1);
  }

  #updateSearchStatus(): void {
    const count = this.#root.querySelector<HTMLElement>(".search-count");
    if (!count) return;
    const active = this.#search.trim().length > 0;
    count.hidden = !active;
    count.textContent = active ? `${this.#matchCursor + 1}/${this.#matches.length}` : "";
    const disabled = this.#matches.length === 0;
    this.#root.querySelector<HTMLButtonElement>(".search-prev")!.disabled = disabled;
    this.#root.querySelector<HTMLButtonElement>(".search-next")!.disabled = disabled;
  }

  #gotoMatch(delta: number): void {
    if (this.#matches.length === 0) return;
    this.#matchCursor =
      (this.#matchCursor + delta + this.#matches.length) % this.#matches.length;
    this.#updateSearchStatus();
    this.#renderWindow();
    this.#scrollToMatch();
  }

  #scrollToMatch(): void {
    const index = this.#matches[this.#matchCursor];
    if (index === undefined) return;
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    if (!scroller) return;
    const top = this.#rowTop(index, this.#selectedIndex());
    if (top < scroller.scrollTop || top + this.#rowHeight > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTo({ top: Math.max(0, top - scroller.clientHeight / 2) });
    }
  }

  /** `scrolling` renders only when the visible block of rows has changed. */
  #renderWindow(scrolling = false): void {
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    const spacer = this.#root.querySelector<HTMLElement>(".spacer");
    const windowElement = this.#root.querySelector<HTMLElement>(".window");
    if (!scroller || !spacer || !windowElement) return;
    if (scrolling && (this.#motion.length > 0 || this.#page.commits.length === 0)) return;
    this.#stopMotion();

    if (this.#page.commits.length === 0) {
      this.#renderedRange = undefined;
      // The placeholder branches below replace the whole window, so any panel
      // node belonged to the page that has just gone away.
      this.#detailsElement = undefined;
      this.#detailsSignature = undefined;
    }
    if (this.#loading && this.#page.commits.length === 0) {
      // Rebuilding a skeleton that is already up would restart its animation.
      if (windowElement.querySelector(".loading-view")) return;
      spacer.style.height = "100%";
      // A skeleton of the history it is about to become, rather than a bare
      // line of text: the panel already looks like the graph while Git is read,
      // so the first paint is a settling rather than a jump.
      windowElement.innerHTML = `
        <div class="loading-view">
          <div class="pending pending-rows" aria-hidden="true">${PENDING_ROW_WIDTHS.map(
            (width) =>
              `<div class="pending-row"><span class="pending-dot"></span><span class="pending-bar" style="width:${width}%"></span></div>`
          ).join("")}</div>
          <p class="pending-label"><slot name="loading">Reading the commit DAG…</slot></p>
        </div>`;
      return;
    }
    if (this.#error && this.#page.commits.length === 0) {
      spacer.style.height = "100%";
      windowElement.innerHTML = `<div class="error"><slot name="error"></slot></div>`;
      const slot = windowElement.querySelector<HTMLSlotElement>("slot");
      if (slot) slot.textContent = this.#error;
      return;
    }
    if (this.#page.commits.length === 0) {
      spacer.style.height = "100%";
      windowElement.innerHTML = `<div class="empty"><slot name="empty">No commits match this view.</slot></div>`;
      return;
    }

    const selectedIndex = this.#selectedIndex();
    const detailsHeight = selectedIndex >= 0 ? this.#detailsHeight : 0;
    const detailsTop = (selectedIndex + 1) * this.#rowHeight;
    const visibleRows = Math.ceil(Math.max(scroller.clientHeight, 420) / this.#rowHeight);
    const rowAtOffset = (offset: number): number => {
      if (selectedIndex < 0 || offset < detailsTop) return Math.floor(offset / this.#rowHeight);
      if (offset < detailsTop + detailsHeight) return selectedIndex;
      return Math.floor((offset - detailsHeight) / this.#rowHeight);
    };
    const firstRow = rowAtOffset(scroller.scrollTop) - this.#overscan;
    const start = Math.max(0, Math.floor(firstRow / ROW_BLOCK) * ROW_BLOCK);
    const lastRow =
      Math.max(start + visibleRows, rowAtOffset(scroller.scrollTop + scroller.clientHeight) + 1) +
      this.#overscan;
    const end = Math.min(this.#page.commits.length, Math.ceil(lastRow / ROW_BLOCK) * ROW_BLOCK);
    const range = `${start}:${end}`;
    if (scrolling && range === this.#renderedRange) return;
    this.#renderedRange = range;

    const graphWidth = Math.max(56, this.#layout.laneCount * 16 + 24);
    this.#root.querySelector<HTMLElement>(".shell")?.style.setProperty("--wgg-graph-width", `${graphWidth}px`);
    const contentHeight = this.#page.commits.length * this.#rowHeight + detailsHeight;
    spacer.style.height = `${contentHeight + (this.#page.hasMore ? 42 : 0)}px`;

    const focused = this.#root.activeElement as HTMLElement | null;
    const focusedOid = focused?.classList.contains("row") ? focused.dataset.oid : undefined;
    const visible = this.#page.commits.slice(start, end);
    const visibleOids = new Set(visible.map((commit) => commit.oid));
    for (const oid of this.#rows.keys()) if (!visibleOids.has(oid)) this.#rows.delete(oid);
    // Rows that stay, and the details panel, keep their DOM node and stay
    // attached: re-creating or re-inserting them reloads avatars, drops focus
    // and restarts animations, all of which read as flicker.
    const kept = new Set<Element>(this.#rows.values());
    if (this.#detailsElement) kept.add(this.#detailsElement);
    for (const child of [...windowElement.children]) {
      if (!kept.has(child)) child.remove();
    }

    // The graph is split below the open commit, so that the part under the
    // panel can slide together with its rows.
    const bounds = [start, selectedIndex + 1, this.#movedFrom + 1, end]
      .filter((row) => row >= start && row <= end)
      .sort((left, right) => left - right);
    const graphs = bounds.slice(1).flatMap((to, index) => {
      const from = bounds[index]!;
      return from === to ? [] : [this.#graphElement(from, to, graphWidth, selectedIndex)];
    });
    windowElement.prepend(...graphs);

    let refsByTarget: Map<string, GitGraphRef[]> | undefined;
    const matchSet = new Set(this.#matches);
    const currentMatch = this.#matchCursor >= 0 ? this.#matches[this.#matchCursor] : -1;
    let next = graphs.at(-1)?.nextSibling ?? null;
    visible.forEach((commit, offset) => {
      const index = start + offset;
      let row = this.#rows.get(commit.oid);
      if (!row) {
        refsByTarget ??= this.#refsByTarget();
        row = this.#createRow(commit, index, refsByTarget.get(commit.oid) ?? []);
        this.#rows.set(commit.oid, row);
      }
      row.classList.toggle("match", matchSet.has(index));
      row.classList.toggle("match-current", index === currentMatch);
      // The open menu covers the pointer, so the row would otherwise lose its
      // hover highlight for exactly as long as its own menu is showing.
      row.classList.toggle("context-active", commit.oid === this.#contextOid);
      row.classList.toggle("selected", commit.oid === this.#selectedOid);
      row.classList.toggle("compare", commit.oid === this.#compareOid);
      row.tabIndex = commit.oid === this.#selectedOid || (!this.#selectedOid && index === 0) ? 0 : -1;
      row.style.top = `${this.#rowTop(index, selectedIndex)}px`;
      if (row === next) next = row.nextSibling;
      else windowElement.insertBefore(row, next);
    });

    if (selectedIndex >= 0) {
      const details = this.#detailsElement ?? document.createElement("aside");
      details.className = "inline-details";
      details.setAttribute("aria-label", this.#compareOid ? "Commit comparison" : "Commit details");
      details.style.top = `${detailsTop}px`;
      details.style.height = `${detailsHeight}px`;
      if (details.parentNode !== windowElement) windowElement.append(details);
      this.#detailsElement = details;
    } else {
      this.#detailsElement?.remove();
      this.#detailsElement = undefined;
      this.#detailsSignature = undefined;
    }

    if (this.#page.hasMore && end === this.#page.commits.length) {
      const button = document.createElement("button");
      button.className = "action load-more";
      button.type = "button";
      button.style.top = `${contentHeight}px`;
      button.textContent = this.#loadingMore
        ? "Loading…"
        : this.#loadMoreFailed
          ? `Could not load more commits: ${this.#error ?? "unknown error"} — retry`
          : "Load more commits";
      button.disabled = this.#loadingMore;
      button.addEventListener("click", () => {
        const event = new CustomEvent("gitgraph-load-more", {
          bubbles: true,
          composed: true,
          cancelable: true,
          detail: { cursor: this.#page.cursor }
        });
        if (this.dispatchEvent(event) && this.#provider) void this.#load(true);
      });
      windowElement.append(button);
    }
    if (focusedOid && this.#root.activeElement !== focused) {
      // The focused row was rebuilt, or scrolled out of the window — which
      // leaves the scroller in charge of keys.
      (this.#rows.get(focusedOid) ?? scroller).focus({ preventScroll: true });
    }
    this.#renderDetailsPanel();
  }

  #refsByTarget(): Map<string, GitGraphRef[]> {
    const refsByTarget = new Map<string, GitGraphRef[]>();
    for (const ref of this.#page.refs) {
      if (!this.#showRemoteRefs && ref.kind === "remote") continue;
      const existing = refsByTarget.get(ref.target) ?? [];
      existing.push(ref);
      refsByTarget.set(ref.target, existing);
    }
    return refsByTarget;
  }

  /** Everything about a row that does not depend on selection or position. */
  #createRow(commit: GitGraphCommit, index: number, commitRefs: readonly GitGraphRef[]): HTMLElement {
    const row = document.createElement("div");
    row.className = "row";
    row.classList.toggle("merge", commit.parents.length > 1);
    row.classList.toggle("working-tree", commit.kind === "working-tree");
    row.classList.toggle("stash", commit.kind === "stash");
    row.dataset.oid = commit.oid;
    row.dataset.index = String(index);
    row.setAttribute("role", "row");
    row.innerHTML = `
      <div class="graph-cell" role="gridcell"></div>
      <div class="subject" role="gridcell"><span class="message"></span><div class="refs"></div></div>
      <div class="date" role="gridcell"></div>
      <div class="author" role="gridcell"></div>
      <div class="oid" role="gridcell"></div>`;
    const subject = commit.message.split("\n", 1)[0] ?? "";
    // A conventional-commit prefix steps back so the change itself reads first.
    const prefix = /^[a-z]+(?:\([^)]*\))?!?:(?= )/.exec(subject)?.[0] ?? "";
    const message = row.querySelector<HTMLElement>(".message")!;
    if (prefix) message.append(textElement("span", "prefix", prefix));
    message.append(subject.slice(prefix.length));
    const authorCell = row.querySelector<HTMLElement>(".author")!;
    if (this.avatars && commit.kind !== "working-tree") authorCell.append(this.#avatarElement(commit));
    authorCell.append(textElement("span", "author-name", commit.author?.name ?? "—"));
    const date = formatDate(this.#commitDate(commit), this.dateFormat);
    const day = this.dateFormat === "datetime" ? date.split(" ", 1)[0]! : date;
    const dateCell = row.querySelector<HTMLElement>(".date")!;
    dateCell.append(day);
    if (day !== date) dateCell.append(textElement("span", "time", date.slice(day.length)));
    row.querySelector<HTMLElement>(".oid")!.textContent =
      commit.kind === "working-tree" ? "—" : shortOid(commit.oid);
    const refs = row.querySelector<HTMLElement>(".refs")!;
    const seenLabels = new Set<string>();
    for (const ref of commitRefs) {
      const label = shortRefName(ref.name);
      const dedupeKey = ref.kind === "current" || ref.kind === "head" ? `branch:${label}` : `${ref.kind}:${label}`;
      if (seenLabels.has(dedupeKey)) continue;
      seenLabels.add(dedupeKey);
      const badge = document.createElement("span");
      badge.className = `ref ${ref.kind}`;
      badge.innerHTML = icon(REF_ICONS[ref.kind]);
      badge.append(textElement("span", "ref-label", label));
      badge.title = label;
      const node = this.#layout.nodes[index];
      if (node) badge.style.setProperty("--ref-color", laneColour(node.colour));
      refs.append(badge);
      if (seenLabels.size >= 4) break;
    }
    row.addEventListener("click", (event) => {
      // A right-click arrives as a Ctrl-click on Apple platforms; the context
      // menu owns that gesture, so selection must not react to it or the
      // details panel opens and closes underneath the menu.
      if (event.button !== 0 || (IS_APPLE && event.ctrlKey)) return;
      if ((event.metaKey || event.ctrlKey) && this.#selectedOid && this.#selectedOid !== commit.oid) {
        void this.compareCommits(this.#selectedOid, commit.oid);
      } else if (commit.oid === this.#selectedOid && !this.#compareOid) {
        this.#closeDetails();
      } else {
        this.selectCommit(commit.oid);
      }
    });
    row.addEventListener("mousedown", (event) => {
      // Right-clicking must not move focus: the outline appearing and then
      // moving to a menu item is one more thing blinking on screen.
      if (event.button === 2) event.preventDefault();
    });
    row.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      // Embedding hosts (VS Code among them) show their own menu for any
      // contextmenu event that reaches the document.
      event.stopPropagation();
      this.#openCommitMenu(commit, event.clientX, event.clientY);
    });
    row.addEventListener("dblclick", () => {
      if (commit.url) window.open(commit.url, "_blank", "noopener,noreferrer");
      this.dispatchEvent(
        new CustomEvent("gitgraph-commit-open", {
          bubbles: true,
          composed: true,
          detail: { commit }
        })
      );
    });
    return row;
  }

  /** Renders with the panel under its new commit and slides everything there. */
  #movePanel(previous: number): void {
    const selected = this.#selectedIndex();
    this.#movedFrom = previous === selected ? -1 : previous;
    this.#renderWindow();
    this.#renderDetailsPanel();
    if (previous !== selected) this.#slidePanel(previous, selected);
    this.#movedFrom = -1;
  }

  /**
   * Animates the rendered rows between two panel positions (-1: closed), using
   * transforms so the browser can run it apart from the main thread. `closing`
   * plays the opening backwards on the rows as they still are.
   */
  #slidePanel(previous: number, selected: number, closing = false): void {
    const height = this.#detailsHeight;
    const windowElement = this.#root.querySelector<HTMLElement>(".window");
    if (!windowElement || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const slide = (element: Element, displaced: Keyframe) => {
      const settled: Keyframe = {};
      if ("transform" in displaced) settled.transform = "none";
      if ("clipPath" in displaced) settled.clipPath = "inset(0)";
      if ("opacity" in displaced) settled.opacity = 1;
      this.#motion.push(
        element.animate(closing ? [settled, displaced] : [displaced, settled], {
          ...PANEL_MOTION,
          fill: closing ? "forwards" : "none"
        })
      );
    };
    const offset = (index: number) =>
      (previous >= 0 && index > previous ? height : 0) - (index > selected ? height : 0);
    for (const element of windowElement.querySelectorAll<HTMLElement | SVGElement>(".row, .graph, .load-more")) {
      const distance = offset(Number(element.dataset.index ?? this.#page.commits.length));
      const displaced: Keyframe = {};
      if (distance !== 0) displaced.transform = `translateY(${distance}px)`;
      // The lanes that cross the panel appear together with it.
      if (element.dataset.end === String(selected + 1)) displaced.clipPath = `inset(0 0 ${height}px 0)`;
      if (Object.keys(displaced).length > 0) slide(element, displaced);
    }
    // The panel is uncovered by whichever rows are moving out of its way.
    const covered = previous >= 0 && previous < selected ? "inset(100% 0 0 0)" : "inset(0 0 100% 0)";
    if (this.#detailsElement) slide(this.#detailsElement, { clipPath: covered, opacity: 0.4 });
    const vacated = previous >= 0 ? this.#vacatedLanes(previous, selected) : undefined;
    if (vacated) {
      windowElement.append(vacated);
      const closed = selected > previous ? `inset(0 0 ${height}px 0)` : `inset(${height}px 0 0 0)`;
      this.#motion.push(
        vacated.animate([{ clipPath: "inset(0)" }, { clipPath: closed }], { ...PANEL_MOTION, fill: "forwards" })
      );
    }
    const motion = this.#motion;
    void Promise.all(motion.map((animation) => animation.finished)).then(
      () => {
        if (this.#motion !== motion) return;
        vacated?.remove();
        // Scrolling was not rendered meanwhile, and a closed panel is still there.
        if (!closing) this.#stopMotion();
        this.#renderWindow(!closing);
      },
      () => undefined
    );
  }

  /** The lanes across the place the panel has left, shown until rows close it. */
  #vacatedLanes(previous: number, selected: number): SVGSVGElement {
    const height = this.#detailsHeight;
    const svg = svgElement("svg", { class: "graph", height: `${height}`, "aria-hidden": "true" });
    svg.style.top = `${this.#rowTop(previous + 1, selected) - (selected < previous ? height : 0)}px`;
    for (const segment of this.#layout.segments) {
      if (segment.from.row > previous || segment.to.row <= previous) continue;
      // Same side as #segmentPath: the curve hugs the node it is anchored to.
      const x = laneX((segment.anchor === "from" ? segment.to : segment.from).lane);
      svg.append(
        svgElement("path", {
          d: `M ${x} 0 V ${height}`,
          stroke: laneColour(segment.colour),
          ...(segment.dangling ? { "stroke-dasharray": "3 4" } : {})
        })
      );
    }
    return svg;
  }

  #stopMotion(): void {
    const motion = this.#motion;
    this.#motion = [];
    for (const animation of motion) animation.cancel();
  }

  #graphElement(start: number, end: number, width: number, selectedIndex: number): SVGSVGElement {
    const top = this.#rowTop(start, selectedIndex);
    const svg = svgElement("svg", {
      class: "graph",
      width: `${width}`,
      height: `${this.#rowTop(end, selectedIndex) - top}`,
      "aria-hidden": "true",
      "data-index": `${start}`,
      "data-end": `${end}`
    });
    svg.style.top = `${top}px`;
    this.#drawGraph(svg, start, end, selectedIndex);
    return svg;
  }

  #drawGraph(svg: SVGSVGElement, start: number, end: number, selectedIndex: number): void {
    const y = (row: number) =>
      this.#rowTop(row, selectedIndex) -
      this.#rowTop(start, selectedIndex) +
      this.#rowHeight * 0.5;
    const { nodes, segments } = this.#layout;
    // The lane from the working tree down to its commit is not history yet.
    const worktree = this.#page.commits[0];
    const uncommittedEnd =
      worktree?.kind === "working-tree"
        ? this.#page.commits.findIndex((commit) => commit.oid === worktree.parents[0])
        : -1;
    for (const segment of segments) {
      if (segment.to.row < start || segment.from.row >= end) continue;
      // From one row above, so that a lane entering this part is drawn up to
      // its edge and meets the part before it.
      const fromRow = Math.max(start - 1, segment.from.row);
      const toRow = Math.min(end, segment.to.row);
      const x1 = laneX(segment.from.lane);
      const x2 = laneX(segment.to.lane);
      const y1 = y(fromRow);
      const y2 = y(toRow);
      const anchorTop = segment.anchor === "from";
      const uncommitted = segment.to.row <= uncommittedEnd && segment.colour === nodes[0]!.colour;
      svg.append(
        svgElement("path", {
          d: this.#segmentPath(x1, x2, y1, y2, anchorTop),
          stroke: uncommitted ? "var(--wgg-faint)" : laneColour(segment.colour),
          ...(uncommitted || segment.dangling ? { "stroke-dasharray": "2.5 3" } : {})
        })
      );
    }
    for (const node of nodes.slice(start, end)) {
      this.#drawNode(svg, node, laneX(node.lane), y(node.row), node.row === selectedIndex);
    }
  }

  /** Shape tells the kinds apart, so the graph also reads without colour. */
  #drawNode(svg: SVGSVGElement, node: GitGraphNode, x: number, y: number, selected: boolean): void {
    const background = "var(--wgg-bg)";
    const colour = laneColour(node.colour);
    const circle = (r: number, fill: string, stroke = "none", width = 0) =>
      svg.append(
        svgElement("circle", { cx: `${x}`, cy: `${y}`, r: `${r}`, fill, stroke, "stroke-width": `${width}` })
      );
    if (node.kind === "working-tree") {
      circle(4, background, "var(--wgg-faint)", 1.5);
      return;
    }
    if (node.kind === "stash") {
      svg.append(
        svgElement("rect", {
          x: `${x - 3.6}`, y: `${y - 3.6}`, width: "7.2", height: "7.2", rx: "1.6",
          fill: background, stroke: colour, "stroke-width": "1.6"
        })
      );
      return;
    }
    if (selected) circle(7, `color-mix(in srgb, ${colour} 32%, transparent)`);
    // A gap in the lane sets the node off from it.
    else circle(5.5, background);
    if (node.oid === this.#page.head) {
      circle(4.2, background, colour, 2);
      circle(1.6, colour);
    } else if (this.#page.commits[node.row]!.parents.length > 1) circle(3.4, background, colour, 1.8);
    else circle(4, colour);
  }

  #segmentPath(x1: number, x2: number, y1: number, y2: number, anchorTop: boolean): string {
    if (x1 === x2) return `M ${x1} ${y1} L ${x2} ${y2}`;
    const lead = this.#rowHeight * 0.55;
    if (y2 - y1 <= this.#rowHeight) {
      return `M ${x1} ${y1} C ${x1} ${y1 + lead}, ${x2} ${y2 - lead}, ${x2} ${y2}`;
    }
    // The expanded details panel sits between the two rows, so the pixel gap
    // exceeds one row. Keep the transition curve within a single row height —
    // hugging the node the segment is anchored to — and cross the remaining
    // space vertically so the lane does not drift across the panel.
    if (anchorTop) {
      const yBend = y1 + this.#rowHeight;
      return `M ${x1} ${y1} C ${x1} ${y1 + lead}, ${x2} ${yBend - lead}, ${x2} ${yBend} L ${x2} ${y2}`;
    }
    const yBend = y2 - this.#rowHeight;
    return `M ${x1} ${y1} L ${x1} ${yBend} C ${x1} ${yBend + lead}, ${x2} ${y2 - lead}, ${x2} ${y2}`;
  }

  #onKeyDown(event: KeyboardEvent): void {
    const active = this.#root.activeElement as HTMLElement | null;
    const current = active?.dataset.index === undefined ? undefined : Number(active.dataset.index);
    const last = this.#page.commits.length - 1;
    let target: number;
    if (event.key === "ArrowDown") target = current === undefined ? this.#firstVisibleRow() : current + 1;
    else if (event.key === "ArrowUp") target = current === undefined ? this.#firstVisibleRow() : current - 1;
    else if (event.key === "Home") target = 0;
    else if (event.key === "End") target = last;
    else if (event.key === "Enter" && active?.dataset.oid) {
      this.selectCommit(active.dataset.oid);
      return;
    } else if (event.key === "Escape") {
      this.#closeDetails();
      return;
    } else return;
    event.preventDefault();
    this.#focusRow(Math.min(last, Math.max(0, target)));
  }

  #firstVisibleRow(): number {
    const scrollTop = this.#root.querySelector<HTMLElement>(".scroller")?.scrollTop ?? 0;
    const rows = [...this.#root.querySelectorAll<HTMLElement>(".row")];
    return Number(rows.find((row) => row.offsetTop >= scrollTop)?.dataset.index ?? 0);
  }

  /** Focuses a row by its position in the history, rendered or not. */
  #focusRow(index: number): void {
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    if (!scroller) return;
    const top = this.#rowTop(index, this.#selectedIndex());
    if (top < scroller.scrollTop) scroller.scrollTop = top;
    else if (top + this.#rowHeight > scroller.scrollTop + scroller.clientHeight) {
      scroller.scrollTop = top + this.#rowHeight - scroller.clientHeight;
    }
    this.#renderWindow();
    this.#root
      .querySelector<HTMLElement>(`.row[data-index="${index}"]`)
      ?.focus({ preventScroll: true });
  }

  async #loadDetails(commit: GitGraphCommit): Promise<void> {
    if (!this.#provider?.getCommitDetails) {
      this.#detailsPending = false;
      this.#details = { commit, refs: this.#page.refs.filter((ref) => ref.target === commit.oid), changes: [] };
      this.#renderDetailsPanel();
      return;
    }
    // The pending flag lives on the instance rather than in an argument because
    // every render path reaches the panel — a scroll tick re-renders the window,
    // which renders the panel too. Passing "waiting" only here let those other
    // renders paint an empty file tree, so opening a commit flashed
    // "No file changes." before the real answer arrived.
    //
    // Re-reading the commit that is already open (every background refresh does
    // that) keeps the answer on screen instead: it is still true until the new
    // one lands, so nothing has to blink.
    const reread = this.#details?.commit.oid === commit.oid;
    if (!reread) {
      this.#details = undefined;
      this.#detailsPending = true;
      this.#renderDetailsPanel();
    }
    try {
      const details = await this.#provider.getCommitDetails(
        this.#page.repositoryId,
        revisionFor(commit)
      );
      if (this.#selectedOid !== commit.oid) return;
      this.#detailsError = undefined;
      // An unchanged answer keeps the object, and with it the built panel.
      if (JSON.stringify(details) !== JSON.stringify(this.#details)) this.#details = details;
    } catch (error) {
      if (this.#selectedOid !== commit.oid) return;
      this.#emitError(error);
      if (!reread) this.#detailsError = this.#error;
    }
    this.#detailsPending = false;
    this.#renderDetailsPanel();
  }

  #renderDetailsPanel(): void {
    const pending = this.#detailsPending;
    const details = this.#root.querySelector<HTMLElement>(".inline-details");
    if (!details || !this.#selectedOid) return;
    // Scrolling re-renders the window on every tick; rebuilding identical panel
    // contents there would reset the summary's own scroll position and the
    // file tree under the pointer.
    const signature = [
      this.#selectedOid,
      this.#compareOid,
      pending,
      this.#detailsError,
      this.#details,
      this.#comparison,
      this.#fileDiff,
      [...this.#collapsedDirs].sort().join("\n")
    ];
    const built = this.#detailsSignature;
    if (details.firstChild && built && signature.every((value, index) => value === built[index])) return;
    this.#detailsSignature = signature;
    details.innerHTML = `
      <button class="icon-button details-close" type="button" aria-label="Close details">${icon("close")}</button>
      <div class="details-summary"></div>
      <div class="details-files"></div>`;
    details.querySelector(".details-close")?.addEventListener("click", () => this.#closeDetails());
    const summary = details.querySelector<HTMLElement>(".details-summary")!;
    const files = details.querySelector<HTMLElement>(".details-files")!;
    if (this.#compareOid) {
      if (!this.#comparison && this.#detailsError) {
        files.append(this.#panelNote(this.#detailsError));
        return;
      }
      if (!this.#comparison) {
        summary.innerHTML = `<p class="pending-label">Calculating tree difference…</p>`;
        summary.append(pendingBars(PENDING_FILE_WIDTHS.slice(0, 3)));
        files.append(pendingBars(PENDING_FILE_WIDTHS));
        return;
      }
      this.#renderComparison(summary, files, this.#comparison);
      return;
    }
    const commit = this.#details?.commit ?? this.#page.commits.find((item) => item.oid === this.#selectedOid);
    if (!commit) {
      summary.innerHTML = `<p class="pending-label">Reading commit object…</p>`;
      summary.append(pendingBars(PENDING_FILE_WIDTHS.slice(0, 3)));
      return;
    }
    const text = (this.#details?.body ?? commit.message).trim();
    const title = commit.message.trim().split("\n", 1)[0]!;
    summary.append(textElement("h2", "details-heading", title));
    if (commit.author) {
      const byline = document.createElement("div");
      byline.className = "byline";
      if (this.avatars) byline.append(this.#avatarElement(commit));
      byline.append(textElement("strong", "", commit.author.name));
      if (commit.author.email) byline.append(textElement("span", "", `<${commit.author.email}>`));
      // Always the absolute timestamp, whatever the column shows.
      byline.append(textElement("span", "", formatDate(this.#commitDate(commit))));
      summary.append(byline);
    }
    const body = (text.startsWith(title) ? text.slice(title.length) : text).trim();
    if (body) summary.append(textElement("p", "commit-body", body));
    summary.append(this.#identityElement(commit));
    const actions = document.createElement("div");
    actions.className = "actions";
    if (commit.kind !== "working-tree") {
      const copy = this.#actionButton("copy", "Copy SHA", () => void this.#copy(commit.oid));
      copy.classList.add("primary");
      actions.append(copy);
    }
    // Only offered when the provider can actually diff two revisions, so the
    // affordance never leads to a silent no-op.
    if (this.#provider?.compare) {
      const compare = this.#actionButton("compare", "Compare with…", () => {
        compare.lastElementChild!.textContent = `${IS_APPLE ? "Cmd" : "Ctrl"}-click another commit`;
        compare.disabled = true;
        this.#root.querySelector<HTMLElement>(".scroller")?.focus();
      });
      actions.append(compare);
    }
    if (commit.url) {
      actions.append(
        this.#actionButton("external", "Open remote", () =>
          window.open(commit.url, "_blank", "noopener,noreferrer")
        )
      );
    }
    summary.append(actions);
    // Everything above is already known from the commit row, so it paints at
    // once and only the file list — the part that needs a Git call — waits.
    if (pending) {
      files.append(pendingBars(PENDING_FILE_WIDTHS));
      return;
    }
    if (this.#detailsError) {
      files.append(this.#panelNote(this.#detailsError));
      return;
    }
    const changes = this.#details?.changes ?? [];
    // A commit's file diffs run from its first parent; the working-tree
    // pseudo commit lists HEAD there, so the same shape covers both. Root
    // commits have no parent revision to diff against and stay event-only.
    const parentOid = commit.parents[0];
    const diff: FileDiffContext | undefined =
      parentOid && this.#provider?.getFileDiff
        ? { base: { kind: "commit", oid: parentOid }, head: revisionFor(commit) }
        : undefined;
    this.#showPatch(summary);
    this.#renderFileTree(files, changes, diff);
  }

  #panelNote(text: string): HTMLElement {
    return textElement("p", "no-changes", text);
  }

  #actionButton(name: IconName, label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.className = "action";
    button.type = "button";
    button.innerHTML = icon(name);
    button.append(textElement("span", "", label));
    button.addEventListener("click", onClick);
    return button;
  }

  /** The full hash, and the parents — as links where the commit is loaded. */
  #identityElement(commit: GitGraphCommit): HTMLElement {
    const meta = document.createElement("div");
    meta.className = "meta";
    const field = (label: string, ...values: HTMLElement[]) => {
      const element = textElement("span", "", label);
      for (const value of values) element.append(" ", value);
      meta.append(element);
    };
    if (commit.kind !== "working-tree") field("Commit", textElement("span", "oid-value", commit.oid));
    if (commit.parents.length === 0) field("Root commit");
    else {
      const loaded = new Set(this.#page.commits.map((item) => item.oid));
      const parents = commit.parents.map((oid) => {
        if (!loaded.has(oid)) return textElement("span", "oid-value", shortOid(oid));
        const link = textElement("button", "oid-value", shortOid(oid));
        link.type = "button";
        link.addEventListener("click", () => this.selectCommit(oid));
        return link;
      });
      field(parents.length > 1 ? "Parents" : "Parent", ...parents);
    }
    return meta;
  }

  /** Drops the shown patch together with any request still reading one. */
  #clearFileDiff(): void {
    this.#diffAbort?.abort();
    this.#fileDiff = undefined;
  }

  /** Shows the open file's patch, and brings it into view past a long message. */
  #showPatch(summary: HTMLElement): void {
    if (!this.#fileDiff) return;
    const patch = this.#patchElement();
    summary.append(patch);
    summary.scrollTop = patch.offsetTop - summary.offsetTop - 8;
  }

  #patchElement(): HTMLElement {
    const patch = document.createElement("pre");
    patch.className = "patch";
    patch.textContent =
      this.#fileDiff?.patch ??
      this.#fileDiff?.unavailableReason ??
      (this.#fileDiff?.binary ? "Binary file — patch unavailable." : "No textual patch.");
    return patch;
  }

  #renderComparison(summary: HTMLElement, files: HTMLElement, comparison: GitGraphComparison): void {
    const range = `${this.#revisionLabel(comparison.base)} → ${this.#revisionLabel(comparison.head)}`;
    summary.append(textElement("h2", "details-heading", range));
    if (comparison.truncated) summary.append(this.#panelNote("Only part of the changed files is listed."));
    if (comparison.note) summary.append(this.#panelNote(comparison.note));
    this.#showPatch(summary);
    this.#renderFileTree(files, comparison.changes, {
      base: comparison.base,
      head: comparison.head,
      comparison
    });
  }

  #renderFileTree(
    container: HTMLElement,
    changes: readonly GitGraphChange[],
    diff?: FileDiffContext
  ): void {
    if (changes.length === 0) {
      container.innerHTML = `<p class="no-changes">No file changes.</p>`;
      return;
    }
    const summary = document.createElement("p");
    summary.className = "files-summary";
    summary.append(textElement("strong", "", `${changes.length} ${changes.length === 1 ? "file" : "files"} changed`));
    const total = (key: "additions" | "deletions") =>
      changes.some((change) => change[key] !== undefined)
        ? changes.reduce((sum, change) => sum + (change[key] ?? 0), 0)
        : undefined;
    summary.append(
      this.#statsElement(
        diff?.comparison?.additions ?? total("additions"),
        diff?.comparison?.deletions ?? total("deletions")
      )
    );
    const list = document.createElement("ul");
    list.className = "tree";
    this.#renderTreeLevel(list, buildFileTree(changes), "", diff);
    container.append(summary, list);
  }

  #statsElement(additions = 0, deletions = 0): HTMLElement {
    const stats = document.createElement("span");
    stats.className = "stats";
    if (additions > 0) stats.append(textElement("span", "added", `+${additions}`));
    if (deletions > 0) stats.append(textElement("span", "deleted", `−${deletions}`));
    return stats;
  }

  /** How a file's change splits into added and deleted lines, at a glance. */
  #changeBar(additions: number, deletions: number): HTMLElement {
    const bar = document.createElement("span");
    bar.className = "change-bar";
    bar.setAttribute("aria-hidden", "true");
    // Either side keeps at least one square as long as it has any lines.
    const share = Math.round((CHANGE_BAR * additions) / (additions + deletions));
    const added = Math.min(Math.max(share, additions > 0 ? 1 : 0), CHANGE_BAR - (deletions > 0 ? 1 : 0));
    for (let index = 0; index < CHANGE_BAR; index += 1) {
      bar.append(textElement("i", index < added ? "on" : "", ""));
    }
    return bar;
  }

  #renderTreeLevel(
    list: HTMLElement,
    node: FileTreeNode,
    prefix: string,
    diff?: FileDiffContext
  ): void {
    for (let [name, dir] of [...node.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      // Join single-child folder chains the way file explorers compact them.
      while (dir.files.length === 0 && dir.dirs.size === 1) {
        const [entry] = dir.dirs;
        name = `${name}/${entry![0]}`;
        dir = entry![1];
      }
      const path = prefix ? `${prefix}/${name}` : name;
      const collapsed = this.#collapsedDirs.has(path);
      const item = document.createElement("li");
      const toggle = document.createElement("button");
      toggle.className = "tree-dir";
      toggle.type = "button";
      toggle.setAttribute("aria-expanded", String(!collapsed));
      const twistie = document.createElement("span");
      twistie.className = "twistie";
      twistie.innerHTML = icon("down");
      toggle.append(twistie, textElement("span", "dir-name", name));
      toggle.addEventListener("click", () => {
        if (collapsed) this.#collapsedDirs.delete(path);
        else this.#collapsedDirs.add(path);
        this.#renderDetailsPanel();
      });
      item.append(toggle);
      if (!collapsed) {
        const children = document.createElement("ul");
        this.#renderTreeLevel(children, dir, path, diff);
        item.append(children);
      }
      list.append(item);
    }
    for (const change of [...node.files].sort((a, b) => a.path.localeCompare(b.path))) {
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.className = "tree-file";
      button.type = "button";
      if (this.#fileDiff?.path === change.path) button.classList.add("active");
      button.title = change.previousPath ? `${change.previousPath} → ${change.path}` : change.path;
      const code = document.createElement("span");
      code.className = `change-code ${change.kind}`;
      code.textContent = change.kind.slice(0, 1).toUpperCase();
      const path = document.createElement("span");
      path.className = "change-path";
      path.textContent = change.previousPath
        ? `${baseName(change.previousPath)} → ${baseName(change.path)}`
        : baseName(change.path);
      const { additions = 0, deletions = 0 } = change;
      const stats = change.binary ? textElement("span", "stats", "binary") : this.#statsElement(additions, deletions);
      if (!change.binary && additions + deletions > 0) stats.append(this.#changeBar(additions, deletions));
      button.append(code, path, stats);
      button.addEventListener("click", async () => {
        const proceed = this.dispatchEvent(
          new CustomEvent("gitgraph-file-open", {
            bubbles: true,
            composed: true,
            cancelable: true,
            detail: { change, base: diff?.base, head: diff?.head, comparison: diff?.comparison }
          })
        );
        if (!proceed || !diff || !this.#provider?.getFileDiff) return;
        // Only the file clicked last may fill the panel.
        this.#diffAbort?.abort();
        const abort = new AbortController();
        this.#diffAbort = abort;
        if (change.unavailableReason) {
          // The provider already announced there is no readable patch (e.g.
          // untracked working-tree files); skip the round trip.
          this.#fileDiff = {
            base: diff.base,
            head: diff.head,
            path: change.path,
            unavailableReason: change.unavailableReason
          };
          this.#renderDetailsPanel();
          return;
        }
        try {
          const fileDiff = await this.#provider.getFileDiff(
            this.#page.repositoryId,
            diff.base,
            diff.head,
            change.path,
            3,
            abort.signal
          );
          if (abort.signal.aborted) return;
          this.#fileDiff = fileDiff;
        } catch (error) {
          if (abort.signal.aborted) return;
          this.#emitError(error);
        }
        this.#renderDetailsPanel();
      });
      item.append(button);
      list.append(item);
    }
  }

  #commitDate(commit: GitGraphCommit): string | undefined {
    return this.dateType === "authored"
      ? commit.authoredAt ?? commit.committedAt
      : commit.committedAt ?? commit.authoredAt;
  }

  #revisionLabel(revision: GitGraphRevision): string {
    if (revision.kind === "working-tree") return "working tree";
    return shortOid(revision.oid);
  }

  #closeDetails(): void {
    const closing = this.#selectedIndex();
    this.#stopMotion();
    this.#selectedOid = undefined;
    this.#compareOid = undefined;
    this.#details = undefined;
    this.#detailsPending = false;
    this.#detailsError = undefined;
    this.#comparison = undefined;
    this.#clearFileDiff();
    this.#collapsedDirs.clear();
    // The commit is closed from here on; what is on screen slides shut and is
    // rendered again once it has, or by whatever renders before that.
    if (closing >= 0) this.#slidePanel(-1, closing, true);
    if (this.#motion.length === 0) this.#renderWindow();
  }

  #selectedIndex(): number {
    if (!this.#selectedOid) return -1;
    return this.#page.commits.findIndex((commit) => commit.oid === this.#selectedOid);
  }

  #rowTop(index: number, selectedIndex: number): number {
    return (
      index * this.#rowHeight +
      (selectedIndex >= 0 && index > selectedIndex ? this.#detailsHeight : 0)
    );
  }

  #revealDetails(oid: string): void {
    if (this.#selectedOid !== oid) return;
    const selectedIndex = this.#selectedIndex();
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    if (selectedIndex < 0 || !scroller) return;
    const rowTop = selectedIndex * this.#rowHeight;
    const blockBottom = rowTop + this.#rowHeight + this.#detailsHeight;
    let target = scroller.scrollTop;
    if (blockBottom > target + scroller.clientHeight) target = blockBottom - scroller.clientHeight;
    if (rowTop < target) target = rowTop;
    if (target !== scroller.scrollTop) scroller.scrollTo({ top: target, behavior: "smooth" });
  }

  /**
   * `extra` asks a view-preserving reload for that many commits beyond the ones
   * already loaded.
   */
  async #load(append: boolean, preserveView = false, extra = 0): Promise<void> {
    if (!this.#provider) return;
    // The next page belongs to the history on screen. While that history is
    // being replaced its cursor is about to become stale, so appending must
    // neither start nor cancel the request that replaces it.
    if (append && (!this.#page.hasMore || this.#abort)) return;
    this.#abort?.abort();
    const abort = new AbortController();
    this.#abort = abort;
    // A preserving reload keeps the current rows on screen while it runs, so
    // the graph does not blank out and reappear.
    this.#loading = !append && !preserveView;
    this.#loadingMore = append;
    this.#loadMoreFailed = false;
    this.#error = undefined;
    // Hosts read aria-busy to know when the first history has landed — the
    // VS Code webview keeps its own boot animation up until it clears.
    this.setAttribute("aria-busy", "true");
    this.#renderWindow();
    try {
      const page = preserveView
        ? await this.#readLoadedHistory(this.#provider, abort.signal, extra)
        : await this.#readPage(this.#provider, abort.signal, append ? this.#page.cursor : undefined);
      // Providers may ignore the signal, so a superseded answer can still land.
      if (this.#abort !== abort) return;
      if (append) this.appendPage(page);
      else {
        // Captured now, not before the wait: the reader may have moved on since.
        const view = preserveView
          ? {
              scrollTop: this.#root.querySelector<HTMLElement>(".scroller")?.scrollTop ?? 0,
              selectedOid: this.#selectedOid,
              details: this.#details,
              compareOid: this.#compareOid,
              comparison: this.#comparison,
              detailsError: this.#detailsError
            }
          : undefined;
        this.setData(page);
        if (view) this.#restoreView(view);
      }
    } catch (error) {
      if (this.#abort !== abort) return;
      if (append && (error as { code?: unknown } | undefined)?.code === "snapshot_expired") {
        // The cursor is dead for good; re-reading the history gets a new one.
        void this.#load(false, true, PAGE_SIZE);
        return;
      }
      this.#loadMoreFailed = append;
      this.#emitError(error);
    } finally {
      // A load that has been superseded must not end the newer one's wait.
      if (this.#abort === abort) {
        this.#abort = undefined;
        this.#loading = false;
        this.#loadingMore = false;
        this.setAttribute("aria-busy", "false");
        this.#renderWindow();
      }
    }
  }

  #readPage(provider: GitGraphProvider, signal: AbortSignal, cursor?: string): Promise<GitGraphPage> {
    return provider.getHistory({
      repositoryId: this.#page.repositoryId,
      refs: this.#selectedRefs.length ? this.#selectedRefs : undefined,
      cursor,
      limit: PAGE_SIZE,
      includeWorkingTree: true,
      signal
    });
  }

  /** Re-reads as much history as is loaded, so a refresh never shortens it. */
  async #readLoadedHistory(
    provider: GitGraphProvider,
    signal: AbortSignal,
    extra: number
  ): Promise<GitGraphPage> {
    const wanted = this.#page.commits.length + extra;
    let page = await this.#readPage(provider, signal);
    if (extra === 0 && page.commits.length < wanted) {
      const unchanged = this.#withLoadedTail(page);
      if (unchanged) return unchanged;
    }
    while (page.hasMore && page.cursor && page.commits.length < wanted && !signal.aborted) {
      page = this.#joinPages(page, await this.#readPage(provider, signal, page.cursor));
    }
    return page;
  }

  /**
   * Hosts refresh on every `.git` write, and most of those move no ref. When the
   * refs and the first page are what they were, so is everything below them, and
   * the pages already loaded are kept instead of being read again.
   */
  #withLoadedTail(page: GitGraphPage): GitGraphPage | undefined {
    const oids = ({ commits }: GitGraphPage) =>
      commits.filter((commit) => commit.kind !== "working-tree").map((commit) => commit.oid);
    const refs = (value: GitGraphPage) =>
      value.refs.map((ref) => `${ref.kind}:${ref.name}:${ref.target}`).join("\n");
    const fresh = oids(page);
    const loaded = oids(this.#page);
    if (refs(page) !== refs(this.#page) || fresh.some((oid, index) => oid !== loaded[index])) return undefined;
    const tail = this.#page.commits.slice(this.#page.commits.length - (loaded.length - fresh.length));
    return {
      ...page,
      commits: [...page.commits, ...tail],
      cursor: this.#page.cursor,
      hasMore: this.#page.hasMore
    };
  }

  /**
   * Reapplies the pre-reload view. The selection is restored without the reveal
   * animation and the scroll offset is written back synchronously, so a refresh
   * is invisible when the history has not changed.
   */
  #restoreView(view: {
    scrollTop: number;
    selectedOid?: string;
    details?: GitGraphCommitDetails;
    compareOid?: string;
    comparison?: GitGraphComparison;
    detailsError?: string;
  }): void {
    const find = (oid?: string) => (oid ? this.#page.commits.find((item) => item.oid === oid) : undefined);
    const commit = find(view.selectedOid);
    if (commit) {
      this.#selectedOid = commit.oid;
      // setData() cleared the panel; putting the previous answer back before the
      // re-read starts is what keeps a background refresh invisible.
      if (view.details?.commit.oid === commit.oid) this.#details = view.details;
      if (find(view.compareOid)) {
        this.#compareOid = view.compareOid;
        this.#comparison = view.comparison;
        this.#detailsError = view.detailsError;
      } else void this.#loadDetails(commit);
    }
    this.#renderWindow();
    const scroller = this.#root.querySelector<HTMLElement>(".scroller");
    if (scroller && view.scrollTop !== scroller.scrollTop) {
      scroller.scrollTop = view.scrollTop;
      this.#renderWindow();
    }
  }

  #emitError(error: unknown): void {
    this.#error = error instanceof Error ? error.message : String(error);
    this.dispatchEvent(
      new CustomEvent("gitgraph-error", {
        bubbles: true,
        composed: true,
        detail: { error }
      })
    );
    this.#renderWindow();
  }
}

export function defineWebGitGraph(name = ELEMENT_NAME): typeof WebGitGraphElement {
  if (typeof customElements !== "undefined" && !customElements.get(name)) {
    customElements.define(name, WebGitGraphElement);
  }
  return WebGitGraphElement;
}

declare global {
  interface HTMLElementTagNameMap {
    "web-git-graph": WebGitGraphElement;
  }
}
