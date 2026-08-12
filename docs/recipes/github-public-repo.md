# 教程：公开 GitHub 仓库 / Recipe: Public GitHub repository

**用途 / Intent：**
不跑 Node 后端，直接预览公开 GitHub 仓库的提交历史。
Preview commit history for a public GitHub repo without running a Node backend.

**适用 / When：**
agent 演示、文档站，或只需要远程公开历史的工具。
Agent demos, documentation sites, or tools that only need remote public history.

**不写代码 / No code at all：**
把仓库放进 URL 就能看图，可以直接分享或写进 README：
Put the repository in the URL and share the link, or drop it into a README:

```text
https://gis-info.github.io/web-git-graph/graph.html?repo=owner/name
```

```markdown
[![git graph](https://gis-info.github.io/web-git-graph/brand/git-graph-badge.svg)](https://gis-info.github.io/web-git-graph/graph.html?repo=OWNER/NAME)
```

**安装 / Install:**

```bash
npm install @web-git-graph/web @web-git-graph/protocol
```

**代码 / Code:**

```ts
import "@web-git-graph/web/register";
import { GitHubGitGraphProvider } from "@web-git-graph/web/providers/github";

const graph = document.querySelector("#history") as HTMLElement & {
  provider?: unknown;
};

graph.provider = new GitHubGitGraphProvider({
  repository: "GIS-Info/web-git-graph",
  // Optional: raise rate limits
  token: () => localStorage.getItem("github_pat") ?? undefined,
  pageSize: 50
});
```

**选项 / Options:**

| 选项 / Option | 作用 / Purpose |
| --- | --- |
| `repository` | `owner/repo` 或 `https://github.com/owner/repo` |
| `token` | PAT 字符串，或返回 PAT 的（异步）getter |
| `fetch` | 可注入的 `fetch`（测试 / 代理） |
| `apiBaseUrl` | GitHub Enterprise 的 API base |
| `pageSize` | 拉取历史时的分页大小 |

**能力 / Capabilities：**
GitHub 是纯远程数据源，工作区与 stash 被禁用。
Working tree and stashes are disabled for GitHub (remote-only).

**注意事项 / Pitfalls：**

- 未认证的 GitHub API 限流很低；`gitgraph-error` 报告限流时应提示用户填入 PAT。
- 私有仓库需要具备相应 scope 的 token；不要把长期有效的密钥打进前端产物。
- 这个 Provider 用于**历史可视化**，不用于修改 GitHub。

<details>
<summary>English</summary>

- Unauthenticated GitHub API rate limits are low; prompt for a PAT when `gitgraph-error` reports rate limiting.
- Private repos need a token with appropriate scope; never embed long-lived secrets in front-end bundles.
- This provider is for **history visualization**, not for mutating GitHub.

</details>
