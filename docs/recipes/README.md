# Web Git Graph 教程 / Recipes

面向 coding agent 与宿主 UI 的任务导向指南。做集成时优先看这里，而不是架构文档。

Task-oriented guides for coding agents and host UIs. Prefer these over
architecture docs when integrating.

| 目的 / Intent | 教程 / Recipe |
| --- | --- |
| 在 agent / IDE webview 中嵌入 Git 历史面板<br />Embed a Git history panel in an agent / IDE webview | [embed-in-agent-ui.md](./embed-in-agent-ui.md) |
| 通过 HTTP 展示本地仓库<br />Show a local repository over HTTP | [local-repo-http-backend.md](./local-repo-http-backend.md) |
| 加载公开 GitHub 仓库<br />Load a public GitHub repository | [github-public-repo.md](./github-public-repo.md) |
| 适配自有 Git API 或 MCP<br />Adapt your own Git API or MCP | [custom-provider.md](./custom-provider.md) |
| 把图上的事件接到 agent 工具<br />Wire graph events into agent tools | [bridge-events-to-agent-actions.md](./bridge-events-to-agent-actions.md) |

## 决策树 / Decision tree

1. 需要提交历史 / 泳道 / 比较的 **UI** → `@web-git-graph/web`
2. 数据来自**公开 GitHub** → `GitHubGitGraphProvider`
3. 数据来自**本地磁盘** → `@web-git-graph/node` + `HttpGitGraphProvider`
4. 数据来自**自有后端 / MCP** → 实现 `GitGraphProvider`（见自定义 Provider 教程）
5. 只需要**类型 / OpenAPI** → `@web-git-graph/protocol`

<details>
<summary>English</summary>

1. Need **UI** for commit history / lanes / compare → `@web-git-graph/web`
2. Data from **public GitHub** → `GitHubGitGraphProvider`
3. Data from **local disk** → `@web-git-graph/node` + `HttpGitGraphProvider`
4. Data from **your backend / MCP** → implement `GitGraphProvider` (see custom provider)
5. Need **types / OpenAPI only** → `@web-git-graph/protocol`

</details>

## 恒定约束 / Constraints (always)

- **只读**：没有 checkout、merge、rebase、reset 或任何 Git 写操作。
- 复杂值（`provider`、`data`、`refs`）是 **JS 属性**，不是 HTML 属性。
- 使用 `<web-git-graph>` 前一定要 `import "@web-git-graph/web/register"`。
- 协议版本是 `"1"`（`GIT_GRAPH_PROTOCOL_VERSION`）。
- 头像默认**关闭**（Gravatar 会暴露邮箱哈希）。

<details>
<summary>English</summary>

- **Read-only**: no checkout, merge, rebase, reset, or other Git mutations.
- Complex values (`provider`, `data`, `refs`) are **JS properties**, not HTML attributes.
- Always `import "@web-git-graph/web/register"` before using `<web-git-graph>`.
- Protocol version is `"1"` (`GIT_GRAPH_PROTOCOL_VERSION`).
- Avatars default **off** (Gravatar discloses email hashes).

</details>

不写代码也想看图？把仓库放进 URL 即可：
`https://gis-info.github.io/web-git-graph/graph.html?repo=owner/name`。
No code needed to just look at a graph — put the repository in the URL.

另见 / See also：[AGENTS.md](../../AGENTS.md)、[SKILL.md](../../skills/web-git-graph/SKILL.md)。
