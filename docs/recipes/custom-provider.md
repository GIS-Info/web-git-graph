# 教程：自定义 Provider（自有 API / MCP）/ Recipe: Custom provider (your API / MCP)

**用途 / Intent：**
用自己的 Git 服务、agent MCP 桥接或进程内后端给 `<web-git-graph>` 供数。
Feed `<web-git-graph>` from your own Git service, agent MCP bridge, or in-process backend.

**适用 / When：**
宿主已经有提交 / 历史 API，只缺渲染器和泳道布局。
Host already has commit/history APIs and only needs the renderer + lane layout.

**契约 / Contract**（`GitGraphProvider`，来自 `@web-git-graph/web`）：

```ts
import type {
  GitGraphCapabilities,
  GitGraphCommitDetails,
  GitGraphComparison,
  GitGraphFileDiff,
  GitGraphPage,
  GitGraphRevision
} from "@web-git-graph/protocol";
import type {
  GitGraphHistoryRequest,
  GitGraphProvider
} from "@web-git-graph/web";

export class MyGitGraphProvider implements GitGraphProvider {
  async getCapabilities(signal?: AbortSignal): Promise<GitGraphCapabilities> {
    return {
      protocolVersion: "1",
      history: true,
      details: true,
      compare: true,
      diff: true,
      workingTree: false,
      stashes: false,
      maxPageSize: 100
    };
  }

  async getHistory(request?: GitGraphHistoryRequest): Promise<GitGraphPage> {
    // Map your API / MCP tool result → GitGraphPage
    // Include commits[].oid, parents, message, kind, author, refs as needed
    throw new Error("implement me");
  }

  async getCommitDetails?.(
    repositoryId: string | undefined,
    revision: GitGraphRevision,
    signal?: AbortSignal
  ): Promise<GitGraphCommitDetails> {
    throw new Error("implement me");
  }

  async compare?.(
    repositoryId: string | undefined,
    base: GitGraphRevision,
    head: GitGraphRevision,
    signal?: AbortSignal
  ): Promise<GitGraphComparison> {
    throw new Error("implement me");
  }

  async getFileDiff?(
    repositoryId: string | undefined,
    base: GitGraphRevision,
    head: GitGraphRevision,
    path: string,
    context?: number,
    signal?: AbortSignal
  ): Promise<GitGraphFileDiff> {
    throw new Error("implement me");
  }
}
```

**接上组件 / Wire it:**

```ts
import "@web-git-graph/web/register";

graph.provider = new MyGitGraphProvider();
```

**建议 / Tips：**

- 支持不了的可选方法直接省略，并把对应的能力位（`details`、`compare`、`diff`）设为
  `false`，UI 会隐藏这些操作。
- 字段形状对齐 `@web-git-graph/protocol` 的 JSON Schema（`GIT_GRAPH_JSON_SCHEMAS`）或
  OpenAPI（`@web-git-graph/protocol/http` 的 `OPENAPI_DOCUMENT`）。
- 优先使用不透明的 `repositoryId`；不要把宿主的文件系统路径泄露给浏览器。
- MCP 场景：在服务端暴露 list/history/details/compare/diff 工具，然后在 Provider 里适配
  工具结果——让 Web Component 只承担展示层。

<details>
<summary>English</summary>

- Omit optional methods you cannot support; set matching capability flags (`details`, `compare`, `diff`) to `false` so the UI hides those actions.
- Align field shapes with `@web-git-graph/protocol` JSON Schema (`GIT_GRAPH_JSON_SCHEMAS`) or OpenAPI (`OPENAPI_DOCUMENT` from `@web-git-graph/protocol/http`).
- Prefer opaque `repositoryId` values; do not leak host filesystem paths to the browser.
- For MCP: expose list/history/details/compare/diff tools server-side, then adapt tool results in the provider — keep the Web Component as the presentation layer only.

</details>
