import {
  GitGraphProtocolError,
  type GitGraphCapabilities,
  type GitGraphCommitDetails,
  type GitGraphComparison,
  type GitGraphFileDiff,
  type GitGraphPage,
  type GitGraphRevision
} from "@web-git-graph/protocol";
import type {
  GitGraphHistoryRequest,
  GitGraphProvider,
  WebGitGraphElementEventMap
} from "@web-git-graph/web";
import {
  defineWebGitGraph,
  type WebGitGraphElement
} from "@web-git-graph/web";
import type {
  GitGraphRpcMethod,
  GitGraphRpcMethods,
  GitGraphRpcServerMessage
} from "../src/rpc";

interface VsCodeState {
  repositoryId?: string;
  selectedOid?: string;
}

interface VsCodeApi {
  postMessage(message: unknown): void;
  getState(): VsCodeState | undefined;
  setState(state: VsCodeState): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

defineWebGitGraph();

const vscode = acquireVsCodeApi();
const pending = new Map<
  string,
  {
    resolve(value: unknown): void;
    reject(reason: unknown): void;
  }
>();
let sequence = 0;

window.addEventListener("message", (event: MessageEvent<GitGraphRpcServerMessage>) => {
  const message = event.data;
  if (!("id" in message)) {
    if (message.method === "refresh") void refresh();
    else if (message.method === "configChanged") void applyConfig();
    return;
  }
  const request = pending.get(message.id);
  if (!request) return;
  pending.delete(message.id);
  if ("error" in message) {
    request.reject(
      new GitGraphProtocolError(message.error.code, message.error.message, {
        retryable: message.error.retryable,
        details: message.error.details
      })
    );
  } else {
    request.resolve(message.result);
  }
});

function rpc<Method extends GitGraphRpcMethod>(
  method: Method,
  params: GitGraphRpcMethods[Method]["params"],
  signal?: AbortSignal
): Promise<GitGraphRpcMethods[Method]["result"]> {
  const id = `${Date.now().toString(36)}-${sequence++}`;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("The operation was aborted.", "AbortError"));
      return;
    }
    const abort = () => {
      pending.delete(id);
      reject(new DOMException("The operation was aborted.", "AbortError"));
    };
    signal?.addEventListener("abort", abort, { once: true });
    pending.set(id, {
      resolve(value) {
        signal?.removeEventListener("abort", abort);
        resolve(value as GitGraphRpcMethods[Method]["result"]);
      },
      reject(reason) {
        signal?.removeEventListener("abort", abort);
        reject(reason);
      }
    });
    vscode.postMessage({ id, method, params });
  });
}

class VsCodeGitGraphProvider implements GitGraphProvider {
  /** The commit to reopen once, when the panel itself is being restored. */
  #restoreOid?: string;

  constructor(readonly repositoryId: string, restoreOid?: string) {
    this.#restoreOid = restoreOid;
  }

  getCapabilities(signal?: AbortSignal): Promise<GitGraphCapabilities> {
    return rpc("capabilities", {}, signal);
  }

  async getHistory(request: GitGraphHistoryRequest = {}): Promise<GitGraphPage> {
    const { repositoryId: _repositoryId, signal, ...query } = request;
    const page = await rpc(
      "history",
      { repositoryId: this.repositoryId, query },
      signal
    );
    const oid = this.#restoreOid;
    // Later reads are refreshes and further pages: reopening the commit there
    // would undo whatever the reader has closed or scrolled to since.
    this.#restoreOid = undefined;
    if (oid && page.commits.some((commit) => commit.oid === oid)) {
      window.setTimeout(() => {
        graph.selectCommit(oid);
        graph.focusCommit(oid);
      });
    }

    return page;
  }

  getCommitDetails(
    _repositoryId: string | undefined,
    revision: GitGraphRevision,
    signal?: AbortSignal
  ): Promise<GitGraphCommitDetails> {
    return rpc("details", { repositoryId: this.repositoryId, revision }, signal);
  }

  compare(
    _repositoryId: string | undefined,
    base: GitGraphRevision,
    head: GitGraphRevision,
    signal?: AbortSignal
  ): Promise<GitGraphComparison> {
    return rpc("compare", { repositoryId: this.repositoryId, base, head }, signal);
  }

  getFileDiff(
    _repositoryId: string | undefined,
    base: GitGraphRevision,
    head: GitGraphRevision,
    path: string,
    context = 3,
    signal?: AbortSignal
  ): Promise<GitGraphFileDiff> {
    return rpc(
      "diff",
      { repositoryId: this.repositoryId, base, head, path, context },
      signal
    );
  }
}

const graph = document.querySelector<WebGitGraphElement>("#graph")!;
const repositorySelect = document.querySelector<HTMLSelectElement>("#repository")!;
const boot = document.querySelector<HTMLElement>("#boot");

/**
 * How long the boot animation stays up at minimum. A warm extension host over a
 * small repository answers in well under 200ms, and an overlay that comes and
 * goes inside three frames is not read as a transition — it is read as the
 * blank flash it was meant to replace. Holding it briefly costs nothing on the
 * slow path and is the whole point on the fast one.
 */
const BOOT_MIN_MS = 620;
const bootShownAt = Date.now();

/**
 * Fades out the boot animation that the initial HTML paints. Called from every
 * path that can end the wait — the first history landing, a workspace with no
 * repository, a failed handshake — and from a timeout, so a stalled extension
 * host can never leave the panel behind a permanent overlay.
 */
function dismissBoot(): void {
  if (!boot || boot.classList.contains("done")) return;
  const remaining = BOOT_MIN_MS - (Date.now() - bootShownAt);
  if (remaining > 0) {
    window.setTimeout(dismissBoot, remaining);
    return;
  }
  boot.classList.add("done");
  // transitionend does not fire when the host disables transitions (reduced
  // motion, or a webview that is hidden mid-fade), so the removal is also
  // scheduled outright.
  boot.addEventListener("transitionend", () => boot.remove(), { once: true });
  window.setTimeout(() => boot.remove(), 600);
}

// The component flips aria-busy while it reads history; the first time it
// settles, the graph underneath is real content and the overlay can go.
new MutationObserver(() => {
  if (graph.getAttribute("aria-busy") === "false") dismissBoot();
}).observe(graph, { attributes: true, attributeFilter: ["aria-busy"] });
window.setTimeout(dismissBoot, 8000);

function applyTheme(): void {
  graph.theme = document.body.classList.contains("vscode-light") ? "light" : "dark";
}

async function applyConfig(): Promise<void> {
  const config = await rpc("config", {});
  graph.dateFormat = config.dateFormat;
  graph.dateType = config.dateType;
  graph.columns = config.columns;
  graph.avatars = config.avatars;
}

function selectRepository(repositoryId: string, selectedOid?: string): void {
  repositorySelect.value = repositoryId;
  graph.provider = new VsCodeGitGraphProvider(repositoryId, selectedOid);
  vscode.setState({ repositoryId, selectedOid });
}

let knownRepositoryIds = "";

async function loadRepositories(): Promise<boolean> {
  const repositories = await rpc("repositories", {});
  const ids = repositories.map((repository) => `${repository.id} ${repository.name}`).join("\n");
  if (ids === knownRepositoryIds) return false;
  knownRepositoryIds = ids;
  const state = vscode.getState() ?? {};
  const preferred = repositorySelect.value || state.repositoryId;
  repositorySelect.replaceChildren();
  for (const repository of repositories) {
    const option = document.createElement("option");
    option.value = repository.id;
    option.textContent = repository.name;
    repositorySelect.append(option);
  }
  // The picker only carries information when there is a choice to make.
  const header = document.querySelector<HTMLElement>("header");
  if (header) header.hidden = repositories.length < 2;
  const target =
    repositories.find((repository) => repository.id === preferred) ?? repositories[0];
  if (target) selectRepository(target.id, state.selectedOid);
  // Without a repository no history will ever load, so nothing would clear
  // aria-busy: the wait is already over and the overlay has to go now.
  else dismissBoot();
  return true;
}

/**
 * Pushed by the extension host when .git changes, workspace folders change or
 * workspace trust is granted. VS Code's own Git integration touches the index
 * frequently, so this runs often: it must reload the graph in place rather than
 * rebuild the provider, which would reset the scroll position and close the
 * open commit on every background Git operation.
 */
async function refresh(): Promise<void> {
  try {
    if (!(await loadRepositories())) graph.refresh();
  } catch (error) {
    dismissBoot();
    console.error("Web Git Graph refresh failed", error);
  }
}

repositorySelect.addEventListener("change", () => selectRepository(repositorySelect.value));
graph.addEventListener("gitgraph-commit-select", (event) => {
  const commit = (event as WebGitGraphElementEventMap["gitgraph-commit-select"]).detail.commit;
  vscode.setState({ ...vscode.getState(), selectedOid: commit.oid });
});
graph.addEventListener("gitgraph-file-open", (event) => {
  const detail = (event as WebGitGraphElementEventMap["gitgraph-file-open"]).detail;
  const repositoryId = repositorySelect.value;
  if (!repositoryId) return;
  // VS Code shows revision diffs in its native diff editor instead of the
  // component's inline patch view.
  event.preventDefault();
  const { change, base, head } = detail;
  if (base && head) {
    void rpc("openDiff", {
      repositoryId,
      path: change.path,
      ...(change.previousPath ? { previousPath: change.previousPath } : {}),
      kind: change.kind,
      ...(change.binary ? { binary: true } : {}),
      base,
      head
    });
  } else {
    // No diff context (e.g. a root commit): fall back to the working-tree file.
    void rpc("openFile", { repositoryId, path: change.path });
  }
});

applyTheme();
new MutationObserver(applyTheme).observe(document.body, {
  attributes: true,
  attributeFilter: ["class"]
});
try {
  await applyConfig();
  await refresh();
} catch (error) {
  // A failed handshake still has to hand the panel back to the user, whatever
  // the component ends up showing.
  dismissBoot();
  console.error("Web Git Graph failed to start", error);
}
