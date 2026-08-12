# 教程：本地仓库 + HTTP v1 后端 / Recipe: Local repository + HTTP v1 backend

**用途 / Intent：**
用一个只读后端，把开发者（或 agent）的本地 Git 仓库展示在浏览器里。
Show a developer's (or agent's) local Git repo in the browser with a read-only backend.

**适用 / When：**
运行在工作区目录上的 agent 界面、本地历史演示，或已经带有 Node 的桌面应用。
Agent UIs running against workspace folders, demos of local history, or desktop apps
that already have Node.

**安装 / Install:**

```bash
npm install @web-git-graph/web @web-git-graph/node @web-git-graph/protocol
```

**启动后端（CLI）/ Start the backend (CLI):**

```bash
npx @web-git-graph/node serve --repo . \
  --cors-origin http://127.0.0.1:4173
```

默认：监听 `127.0.0.1:4174`，只读，并提供 OpenAPI。优先使用 loopback；非 loopback 的
`--host` 会给出告警。
Defaults: bind `127.0.0.1:4174`, read-only, serves OpenAPI. Prefer loopback; non-loopback
`--host` warns.

**连接组件 / Connect the component:**

```ts
import "@web-git-graph/web/register";
import { HttpGitGraphProvider } from "@web-git-graph/web/providers/http";

const graph = document.querySelector("#history") as HTMLElement & {
  provider?: unknown;
};

graph.provider = new HttpGitGraphProvider({
  baseUrl: "http://127.0.0.1:4174",
  repositoryId: "local"
});
```

**协议接口（v1）/ Protocol surface (v1):**

| Method | Path |
| --- | --- |
| GET | `/v1/capabilities` |
| GET | `/v1/repositories` |
| GET | `/v1/repositories/{id}/history` |
| GET | `/v1/repositories/{id}/commits/{oid}` |
| POST | `/v1/repositories/{id}/compare` |
| POST | `/v1/repositories/{id}/diff` |

OpenAPI 文档以 `OPENAPI_DOCUMENT` 的形式位于 `@web-git-graph/protocol/http`；内容类型为
`application/vnd.web-git-graph.v1+json`。带示例的完整参考见
[协议页面](https://gis-info.github.io/web-git-graph/protocol.html)。
OpenAPI lives in `@web-git-graph/protocol/http` as `OPENAPI_DOCUMENT`. Content type:
`application/vnd.web-git-graph.v1+json`.

**注意事项 / Pitfalls：**

- 浏览器只会看到不透明的 `repositoryId`——协议里绝不放文件系统路径。
- CORS 要配置明确的来源；生产环境不要放开 CORS。
- 部署在你自己的鉴权之后（`authorize` 钩子），参见 [SECURITY.md](../../SECURITY.md)。
- 后端支持时才会出现工作区 / stash 节点；裸仓库两者都没有。

<details>
<summary>English</summary>

- Browser clients only see opaque `repositoryId` — never put filesystem paths in the protocol.
- Configure CORS with an explicit origin; do not open CORS broadly in production.
- Deploy behind your own auth (`authorize` hook). See [SECURITY.md](../../SECURITY.md).
- Working tree / stash nodes appear when the backend supports them; bare repos skip both.

</details>
