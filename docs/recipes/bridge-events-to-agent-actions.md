# 教程：把图上的事件接到 agent 动作 / Recipe: Bridge graph events to agent actions

**用途 / Intent：**
把用户在图上的交互转成 agent 工具调用、对话上下文或宿主命令。
Turn user interactions on the graph into agent tools, chat context, or host commands.

**适用 / When：**
需要打开文件、引用提交、比较版本，或在工具跑完后刷新的 coding-agent 界面。
Coding-agent UIs that should open files, quote commits, compare revisions, or refresh
after a tool run.

**事件 / Events**（`<web-git-graph>` 上冒泡的 `CustomEvent`）：

| 事件 / Event | `detail` | 说明 / Notes |
| --- | --- | --- |
| `gitgraph-commit-select` | `{ commit }` | 选中项变化 / Selection changed |
| `gitgraph-commit-open` | `{ commit }` | 打开 / 激活提交 / Open or activate commit |
| `gitgraph-compare` | `GitGraphComparison` | Ctrl/Cmd 点击比较之后 / After Ctrl/Cmd-click compare |
| `gitgraph-file-open` | `{ change, base?, head?, comparison? }` | 可取消；宿主可自行打开文件 / Cancelable; host may open the file |
| `gitgraph-load-more` | `{ cursor? }` | 可取消；默认加载下一页 / Cancelable; default loads next page |
| `gitgraph-error` | `{ error }` | Provider / 网络失败 / Provider or network failure |
| `gitgraph-refresh` | `{ repositoryId? }` | 可取消；默认重新拉取 Provider / Cancelable; default reloads provider |
| `gitgraph-context-menu` | `{ commit, clientX, clientY }` | 可取消；可替换内置菜单 / Cancelable; replace built-in menu |

**示例：写入 agent 上下文并在宿主中打开文件 / Example: feed agent context + open file in host:**

```ts
import "@web-git-graph/web/register";

const graph = document.querySelector("#history")!;

graph.addEventListener("gitgraph-commit-select", (event) => {
  const { commit } = event.detail;
  agent.setContext({
    kind: "git-commit",
    oid: commit.oid,
    subject: commit.message.split("\n", 1)[0],
    parents: commit.parents
  });
});

graph.addEventListener("gitgraph-file-open", (event) => {
  event.preventDefault(); // take over default diff fetch UI if desired
  const path = event.detail.change.path;
  host.openFile(path);
});

graph.addEventListener("gitgraph-context-menu", (event) => {
  event.preventDefault();
  host.showMenu({
    x: event.detail.clientX,
    y: event.detail.clientY,
    items: [
      {
        label: "Ask agent about this commit",
        run: () => agent.prompt(`Explain commit ${event.detail.commit.oid}`)
      },
      {
        label: "Copy OID",
        run: () => navigator.clipboard.writeText(event.detail.commit.oid)
      }
    ]
  });
});

// After an agent mutates the working tree via *other* tools, refresh the graph:
(graph as HTMLElement & { refresh(): void }).refresh();
```

**Git 工具跑完后刷新 / Refresh after agent Git tools：**

组件本身是只读的。如果 agent 通过*其他*工具执行了 `git commit` / checkout，请调用
`graph.refresh()`（保留滚动位置与已展开的提交），或者重新赋值 `provider`。要完全接管刷新
行为，监听 `gitgraph-refresh` 并 `preventDefault()`。

The component is read-only. If your agent runs `git commit` / checkout via separate tools,
call `graph.refresh()` (keeps scroll + open commit) or re-assign `provider`. To fully replace
refresh behavior, listen for `gitgraph-refresh` and `preventDefault()`.

**注意事项 / Pitfalls：**

- `gitgraph-refresh`、`gitgraph-context-menu`、`gitgraph-file-open`、`gitgraph-load-more`
  都遵守 `preventDefault()`——只有在你完全替代默认行为时才取消它们。
- 比较功能依赖 Provider 的 `compare` 方法；没有实现时 UI 不会提供该操作。

<details>
<summary>English</summary>

- `gitgraph-refresh` and `gitgraph-context-menu` / `gitgraph-file-open` / `gitgraph-load-more` honor `preventDefault()` / cancelable dispatch — cancel only when you fully replace the default behavior.
- Compare requires the provider's `compare` method; otherwise the UI will not offer it.

</details>
