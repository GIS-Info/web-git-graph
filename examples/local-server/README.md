# 服务端集成示例 / Server integration recipes

协议 handler 刻意不依赖任何 Node Web 框架，可以挂在你已有的服务上。

The protocol handler is deliberately independent from a Node web framework.

## 原生 Node HTTP / Native Node HTTP

```ts
import { createServer } from "node:http";
import {
  LocalGitBackend,
  createGitGraphNodeHandler
} from "@web-git-graph/node";

const backend = new LocalGitBackend({
  repositories: { project: "/srv/repos/project" },
  allowedRoots: ["/srv/repos"]
});

createServer(createGitGraphNodeHandler({ backend })).listen(4000);
```

## Express / Nest 中间件 / Express / Nest middleware

Express 的 request 与 response 继承自 Node 的 `IncomingMessage` 与 `ServerResponse`，
因此同一个 handler 可以直接挂载，`@web-git-graph/node` 不需要引入 Express 运行时依赖。

Express requests and responses extend Node's `IncomingMessage` and
`ServerResponse`, so the same handler can be mounted without an Express runtime
dependency in `@web-git-graph/node`.

```ts
const handler = createGitGraphNodeHandler({ backend });
app.use("/v1", (request, response) => handler(request, response));
```

使用默认的 `/v1` 路由时把 handler 挂在应用根路径，或者在转发前改写挂载路径。

Mount the handler at the application root when using the default `/v1` routes,
or rewrite the mount path before delegation.

## Fastify

```ts
const handler = createGitGraphNodeHandler({ backend });
fastify.all("/v1/*", async (request, reply) => {
  reply.hijack();
  await handler(request.raw, reply.raw);
});
```

## Next.js Route Handler / Hono / Bun

```ts
import { createGitGraphFetchHandler } from "@web-git-graph/node";

const handler = createGitGraphFetchHandler({ backend });
export const GET = handler;
export const POST = handler;
```

鉴权与 CORS 属于宿主应用的职责。用 `authorize`、`onRequest`、`onError` 钩子接入你已有的
策略与可观测性。

Authentication and CORS belong to the host application. Use the `authorize`,
`onRequest`, and `onError` hooks to connect existing policy and observability.
