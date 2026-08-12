# @web-git-graph/web

零框架的 Git 历史图渲染、虚拟化交互与浏览器端 Provider 适配器，适合
coding-agent 界面与 IDE webview。

Framework-free Git history graph rendering, virtualized interactions, and
browser provider adapters — suited to coding-agent UIs and IDE webviews.

```ts
import "@web-git-graph/web/register";
import { GitHubGitGraphProvider } from "@web-git-graph/web/providers/github";
```

## 中文

- 注册后即可使用 `<web-git-graph>`；`provider`、`data`、`refs` 用 **JavaScript
  属性**赋值，不要写成 HTML 属性。
- 共享的 Git 图 DTO 由 `@web-git-graph/protocol` 导出。
- 组件必须有确定的高度（内部是虚拟列表）。
- 只读：不提供 checkout、merge、rebase、reset 等写操作。

在浏览器里看效果：[在线演示](https://gis-info.github.io/web-git-graph/)，
或用一个链接直接打开某个公开仓库的图：
[全屏图页面](https://gis-info.github.io/web-git-graph/graph.html?repo=OWNER/NAME)。

Agent 集成：见仓库根目录的 [AGENTS.md](../../AGENTS.md)、
[recipes](../../docs/recipes/README.md) 与
[skill](../../skills/web-git-graph/SKILL.md)。

## English

- Register once, then use `<web-git-graph>`; assign `provider`, `data` and
  `refs` as **JavaScript properties**, never as HTML attributes.
- Shared Git graph DTOs are exported by `@web-git-graph/protocol`.
- Give the element a bounded height — the row list is virtualized.
- Read-only: no checkout, merge, rebase or reset is exposed.

See it in a browser: [live demo](https://gis-info.github.io/web-git-graph/), or
open any public repository from a single link:
[fullscreen graph](https://gis-info.github.io/web-git-graph/graph.html?repo=OWNER/NAME).

Agent integration: see the repo [AGENTS.md](../../AGENTS.md),
[recipes](../../docs/recipes/README.md), and
[skill](../../skills/web-git-graph/SKILL.md).
