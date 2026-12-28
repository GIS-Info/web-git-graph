# 更新日志 / Changelog

每个版本先列中文说明，英文说明折叠在 “English” 里。
Each release lists Chinese first; the English notes are folded under "English".

## Unreleased

## 1.0.10

- 标签页显示 Web Git Graph 图标。

<details>
<summary>English</summary>

- The editor tab shows the Web Git Graph icon.

</details>

## 1.0.9

- 鼠标移到可点击的提交行和“Remote branches”勾选项上时显示手型光标。

<details>
<summary>English</summary>

- Commit rows and the "Remote branches" checkbox show a pointer cursor.

</details>

## 1.0.8

- 修复提交对比：结果返回后会正常显示，不再停在 “Calculating tree difference…”；
  后台刷新不会关掉对比，失败时会说明原因。
- 后台刷新不再重新打开已关闭的提交，也不再丢掉已加载的后续页或把滚动位置拉回去。
- 切换分支时滚动到底不会再取消切换；首次加载期间切换也不会闪现
  “No commits match this view.”。
- 加载下一页失败时会显示原因并等待手动重试；分页快照过期会自动恢复。
- 附注标签会显示在对应的提交上；改名文件显示真实改动；路径里的 `[id]` 不再匹配到
  其他文件；非 UTF-8 编码（如 GBK）的提交信息能正常显示。
- 分支或标签极多的仓库不再因命令行过长而无法打开；读取历史不再改写 `.git/index`。
- 连续点击文件时只显示最后点的那个；工作区文件列表会随刷新更新；方向键、Home、End
  可以走完整个历史。
- `ongitgraph…` 事件属性现在会真正触发。两个拼错的名字已更正为
  `ongitgraphcommitselect` 和 `ongitgraphcommitopen`。
- 界面重新梳理：提交说明从同一条线开始，分支与标签移到该列末尾；日期、作者左对齐，
  次要信息退后；泳道换用新的深色、浅色配色，合并、暂存和未提交改动用不同形状的节点。
  详情面板先标题、后作者与正文，文件列表带总计和增删比例，父提交可点击跳转。
- 展开、切换和关闭提交时，下方的行与泳道会平滑滑动，不再瞬间跳开；系统开启“减少动态
  效果”时直接到位。
- 滚动时复用仍在视野内的行，不再每次重建整屏，快速滚动更顺，头像不再闪动；加载占位
  动画不再占用主线程。
- GitHub 数据源：附注标签显示在对应的提交上（最近 100 个版本），刷新会更新分支和标签，
  先选新提交再选旧提交也能对比，两边已分叉时会注明结果只包含一侧。

<details>
<summary>English</summary>

- Comparisons show their result instead of staying on "Calculating tree
  difference…", survive a background refresh, and say why when they fail.
- A background refresh no longer reopens a commit you closed, drops the pages
  already loaded, or moves the scroll position.
- Scrolling to the end no longer cancels a branch switch, and switching during
  the first load no longer flashes "No commits match this view."
- A failed next page says why and waits for a retry; an expired history snapshot
  recovers on its own.
- Annotated tags appear on their commit, renamed files show their real changes,
  brackets in a path (`[id]`) no longer match other files, and commit messages
  in other encodings such as GBK are decoded.
- Repositories with very many refs no longer exceed the command-line limit, and
  reading history no longer rewrites `.git/index`.
- Only the file clicked last fills the diff, the working tree's file list follows
  a refresh, and the arrow keys, Home and End travel the whole history.
- The `ongitgraph…` handler properties now fire. Two misspelt names are corrected
  to `ongitgraphcommitselect` and `ongitgraphcommitopen`.
- A clearer layout: messages all start on one line, with branches and tags at the
  end of the column; dates and authors are left-aligned and secondary text steps
  back; lanes have new dark and light palettes, and merges, stashes and
  uncommitted changes get their own node shapes. The details panel leads with the
  subject, then the author and body; the file list has totals and change bars,
  and a parent commit can be clicked to open it.
- Opening, switching and closing a commit slides the rows and lanes below it
  instead of making them jump; with reduced motion they move at once.
- Scrolling reuses the rows still in view instead of rebuilding the screen, so
  fast scrolling is smoother and avatars no longer flicker. The loading
  placeholder animates off the main thread.
- GitHub provider: annotated tags appear on their commit (100 latest versions), a
  refresh updates branches and tags, comparing works whichever commit is picked
  first, and a comparison of diverged commits says it is one-sided.

</details>

## 1.0.7

- 展开某个提交时泳道不再中断：图会画在内嵌详情面板之上，且每条过渡曲线都锚定在
  它所属的节点上，与 vscode-git-graph 的表现一致。
- 扩展宿主启动、读取第一页历史期间，面板会绘制呼吸式渐变，打开图不再闪一下空白。
- 打开提交会立刻显示元信息，并在文件列表位置显示呼吸式占位，而不是短暂地声称
  “No file changes”。后台刷新时，已展开提交的文件列表会保留在屏幕上。
- 面向人的文档改为中文在前、英文在后，包括本插件的 README 与更新日志。
- 在线演示新增全屏页：`https://gis-info.github.io/web-git-graph/graph.html?repo=owner/name`
  可以直接打开某个 GitHub 仓库的图，并提供可放进 README 的徽章。

<details>
<summary>English</summary>

- Lanes now run across an expanded commit instead of stopping at it: the graph
  is drawn over the inline details panel, and each transition curve stays
  anchored to the node it belongs to, matching vscode-git-graph.
- The panel paints a breathing gradient while the extension host starts and the
  first history is read, so opening the graph no longer flashes an empty frame.
- Opening a commit shows its metadata immediately and a breathing placeholder
  where the file list will be, instead of briefly claiming "No file changes."
  A background refresh keeps the open commit's file list on screen while it is
  re-read.
- Human-facing docs are now Chinese first and English second, including this
  extension's README and changelog.
- The live demo gained a fullscreen page:
  `https://gis-info.github.io/web-git-graph/graph.html?repo=owner/name` opens a
  GitHub repository's graph directly, and ships a badge for your README.

</details>

## 1.0.5

- npm 发布改用 Trusted Publishing（GitHub Actions OIDC），发版不再需要长期有效的
  `NPM_TOKEN`。

<details>
<summary>English</summary>

- npm publishes now use Trusted Publishing (GitHub Actions OIDC) from
  `publish.yml`, so releases no longer need a long-lived `NPM_TOKEN`.

</details>

## 1.0.4

- 图会跟随宿主的配色主题（`--vscode-*` token），自定义浅色主题（例如 Kiro 的米色
  界面）不再被强制渲染成白色面板。
- 视图变窄时分支标签保留完整名称，先省略的是提交信息，与 vscode-git-graph 一致。
- 图形描边被裁剪在图列之内，窄布局改用 webview 自身的宽度（容器查询），描述文字
  不再和泳道绘制重叠。

<details>
<summary>English</summary>

- The graph follows the host colour theme (`--vscode-*` tokens), so custom
  light themes (for example Kiro's beige UI) no longer force a white panel.
- Branch chips keep their full names when the view is narrow; the commit
  message ellipsises first, matching vscode-git-graph.
- Graph strokes are clipped to the graph column, and narrow layouts use the
  webview's own width (container queries) so description text no longer
  overlaps the lane drawing.

</details>

## 1.0.3

- `WebGitGraphElement` 上的 `addEventListener` / `removeEventListener` 现在按
  `WebGitGraphElementEventMap` 定型，宿主无需强制类型转换即可从事件名推导
  `event.detail`；对应的 `ongitgraph-*` 属性同样有类型。
- `@web-git-graph/web/jsx` 入口会扩展 `React.JSX.IntrinsicElements`，React +
  TypeScript 宿主无需本地 ambient 声明即可渲染 `<web-git-graph>`。它是纯类型入口：
  包里不会带上 React 依赖。
- Node HTTP handler 接受 `basePath` 选项（CLI 对应 `--base-path`），挂在子路径下的
  后端无需宿主重写 URL 即可提供 v1 协议。根路径挂载行为不变。

<details>
<summary>English</summary>

- `addEventListener` / `removeEventListener` on `WebGitGraphElement` are now
  typed against `WebGitGraphElementEventMap`, so `event.detail` type-checks from
  the event name without host-side casts; the matching `ongitgraph-*` handler
  properties are typed too.
- The `@web-git-graph/web/jsx` entry augments `React.JSX.IntrinsicElements`, so
  React + TypeScript hosts can render `<web-git-graph>` without a local ambient
  declaration. It is a type-only entry: no React dependency ships in the package.
- The Node HTTP handler accepts a `basePath` option (and the CLI a
  `--base-path` flag), so a backend mounted under a subpath serves the v1
  protocol without host-side URL rewriting. Root mounting is unchanged.

</details>

## 1.0.2

- 远程分支标签（`origin/*`）不再画成虚线边框，而是靠配色后退一层：灰色描边、
  无填充；本地分支保留泳道配色和淡色填充。

<details>
<summary>English</summary>

- Remote branch chips (`origin/*`) are no longer drawn with a dashed border.
  They now recede by colour — a grey outline with no fill — while local
  branches keep their lane-coloured, tinted chip.

</details>

## 1.0.1

- 右键提交不再让整行闪烁：菜单盖住指针期间该行保持高亮，且这个手势不再移动焦点。
- 仓库发现结果被缓存，打开提交或 diff 不再先遍历一遍工作区目录树。
- 后台刷新（VS Code 自带的 Git 集成会频繁改动索引）改为原地重载，保留滚动位置和
  已展开的提交，不再跳回顶部。

<details>
<summary>English</summary>

- Right-clicking a commit no longer makes the row blink: the row keeps its
  highlight while its own menu covers the pointer, and the gesture no longer
  moves focus.
- Repository discovery is cached, so opening a commit or a diff no longer walks
  the workspace tree first.
- A background refresh (VS Code's Git integration touches the index often) now
  reloads the graph in place, keeping the scroll position and the open commit
  instead of jumping back to the top.

</details>

## 1.0.0

- 嵌套在工作区文件夹下的仓库同样会被找到，深度上限为
  `webGitGraph.maxDepthOfRepoSearch`（默认 2 层）。
- 分支选择器支持同时勾选多个分支、远程分支与标签，图从这些 tip 的并集开始遍历。
- 搜索框旁新增手动刷新按钮。
- 可选的作者头像（`webGitGraph.fetchAvatars`，默认关闭）。
- 可配置的日期渲染（`webGitGraph.date.format`、`webGitGraph.date.type`）与列显示
  （`webGitGraph.columns`）。
- 右键提交会弹出菜单，包含 **Copy Commit Hash**、**Copy Commit Subject** 与
  **Compare with Selected Commit**。
- 修复提交详情面板闪烁：图重新渲染时不再重播展开动画，右键也不再移动选中项。
- 工作区只有一个仓库时隐藏仓库选择器。

<details>
<summary>English</summary>

- Repositories nested below a workspace folder are found too, up to
  `webGitGraph.maxDepthOfRepoSearch` levels (default 2).
- The branch picker takes several branches, remotes and tags at once; the graph
  is walked from the union of the ticked tips.
- Added a manual refresh button next to the search box.
- Optional author avatars (`webGitGraph.fetchAvatars`, off by default).
- Configurable date rendering (`webGitGraph.date.format`, `webGitGraph.date.type`)
  and column visibility (`webGitGraph.columns`).
- Right-clicking a commit opens a context menu with **Copy Commit Hash**,
  **Copy Commit Subject** and **Compare with Selected Commit**.
- Fixed the commit details panel flickering: it no longer replays its open
  animation whenever the graph re-renders, and right-clicking no longer moves
  the selection.
- The repository picker is hidden when the workspace has a single repository.

</details>

## 0.1.0

- 首个版本：只读提交图，确定性泳道，提交详情、搜索、stash 与工作区伪提交。
- 入口：状态栏项、源代码管理视图标题按钮与命令面板。
- 单个文件的版本差异使用 VS Code 原生 diff 编辑器打开。
- `HEAD`、ref 与索引变化时自动刷新。
- 窗口重载后 webview 状态保持。

<details>
<summary>English</summary>

- Initial release: read-only commit graph with deterministic lanes, commit
  details, search, stashes and a working-tree pseudo commit.
- Entry points: status bar item, Source Control view title button and the
  command palette.
- Native VS Code diff editor for per-file changes at any revision.
- Automatic refresh on `HEAD`, ref and index changes.
- Webview persistence across window reloads.

</details>
