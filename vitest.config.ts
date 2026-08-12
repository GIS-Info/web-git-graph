import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: [
      {
        find: "@web-git-graph/protocol/http",
        replacement: fileURLToPath(new URL("./packages/protocol/src/http.ts", import.meta.url))
      },
      {
        find: "@web-git-graph/protocol",
        replacement: fileURLToPath(new URL("./packages/protocol/src/index.ts", import.meta.url))
      },
      {
        find: "@web-git-graph/web/providers/http",
        replacement: fileURLToPath(new URL("./packages/web/src/providers/http.ts", import.meta.url))
      },
      {
        find: "@web-git-graph/web",
        replacement: fileURLToPath(new URL("./packages/web/src/index.ts", import.meta.url))
      },
      {
        find: "@web-git-graph/node",
        replacement: fileURLToPath(new URL("./packages/node/src/index.ts", import.meta.url))
      }
    ]
  },
  test: {
    // No `include` here: the packages have no config of their own and inherit
    // this one, so a root-relative include would leave `pnpm -r test` with no
    // test files. Suite selection stays on the command line instead.
    coverage: {
      provider: "v8",
      reporter: ["text-summary", "lcov", "json-summary"],
      reportsDirectory: "./coverage",
      include: ["packages/*/src/**/*.ts"],
      exclude: [
        "packages/*/src/**/*.d.ts",
        // Type-only modules compile to nothing; v8 still reports them as 0%.
        "packages/protocol/src/types.ts",
        "packages/web/src/events.ts",
        "packages/web/src/provider.ts",
        "packages/vscode/src/rpc.ts"
      ]
    }
  }
});
