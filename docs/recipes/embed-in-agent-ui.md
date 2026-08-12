# 教程：在 agent 界面中嵌入 Git 历史 / Recipe: Embed Git history in an agent UI

**用途 / Intent：**
在 coding-agent 对话、review 界面或 IDE webview 旁边加上一张高密度、虚拟滚动的提交图。
Add a dense, virtualized commit graph beside a coding-agent chat, review surface, or IDE webview.

**适用 / When：**
构建 agent 宿主、PR review 工具或仓库浏览器，需要展示提交 DAG / ref / 搜索，又不想引入
绑定 React 的 Git UI 套件。
Building agent hosts, PR review tools, or repo explorers that must show commit DAG / refs /
search without React-specific Git UI kits.

**安装 / Install:**

```bash
npm install @web-git-graph/web @web-git-graph/protocol
```

**最小宿主 / Minimal host:**

```html
<web-git-graph id="history" theme="dark" density="compact"></web-git-graph>

<script type="module">
  import "@web-git-graph/web/register";
  import { GitHubGitGraphProvider } from "@web-git-graph/web/providers/github";

  const graph = document.querySelector("#history");
  graph.provider = new GitHubGitGraphProvider({
    repository: "owner/repo"
  });

  graph.addEventListener("gitgraph-commit-select", (event) => {
    // Feed the selected OID into your agent tool / context
    const { oid, message } = event.detail.commit;
    console.log(oid, message.split("\n", 1)[0]);
  });
</script>
```

**React（Web Component）/ React (Web Component):**

```tsx
import "@web-git-graph/web/register";
import "@web-git-graph/web/jsx";
import { useEffect, useRef } from "react";
import { GitHubGitGraphProvider } from "@web-git-graph/web/providers/github";

export function AgentGitPanel({ repository }: { repository: string }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current as HTMLElement & { provider?: unknown };
    if (!el) return;
    el.provider = new GitHubGitGraphProvider({ repository });
  }, [repository]);

  return <web-git-graph ref={ref} theme="dark" style={{ height: "100%" }} />;
}
```

**常用属性 / Useful attributes：**
`theme`（`light`|`dark`）、`density`、`columns`（`date,author,commit`）、`date-format`、
`date-type`、`avatars`。

**注意事项 / Pitfalls：**

- 挂载后把 `provider` 作为**属性**赋值，不要序列化成 HTML attribute。
- 给元素一个明确的高度（`100%` / flex 子项）；虚拟滚动需要有界的视口。
- 本地仓库不要让浏览器直接指向文件系统路径，改用
  [HTTP 后端教程](./local-repo-http-backend.md)。

<details>
<summary>English</summary>

- Set `provider` as a property after mount; do not serialize it as an attribute.
- Give the element an explicit height (`100%` / flex child); virtualization needs a bounded viewport.
- For local repos, do not point the browser at filesystem paths — use the
  [HTTP backend recipe](./local-repo-http-backend.md).

</details>
