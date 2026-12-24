import { describe, expect, it, vi } from "vitest";
import { GitHubGitGraphProvider } from "../src/providers/github";
import { HttpGitGraphProvider } from "../src/providers/http";

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" }
  });
}

describe("browser provider adapters", () => {
  it("maps the HTTP transport onto the provider interface", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      expect(String(input)).toBe("https://graph.test/v1/capabilities");
      return json({
        protocolVersion: "1",
        history: true,
        details: true,
        compare: true,
        diff: true,
        workingTree: false,
        stashes: false,
        maxPageSize: 100
      });
    });
    const provider = new HttpGitGraphProvider({
      baseUrl: "https://graph.test/",
      repositoryId: "repo",
      fetch
    });

    await expect(provider.getCapabilities()).resolves.toMatchObject({
      protocolVersion: "1",
      history: true
    });
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("normalizes GitHub history into protocol DTOs", async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/repos/acme/project")) {
        return json({ name: "project", full_name: "acme/project", default_branch: "main" });
      }
      if (url.includes("/commits?")) {
        return json([
          {
            sha: "a".repeat(40),
            html_url: "https://github.com/acme/project/commit/a",
            parents: [],
            commit: {
              message: "initial",
              author: { name: "Ada", date: "2026-01-01T00:00:00Z" },
              committer: { date: "2026-01-01T00:00:00Z" }
            }
          }
        ]);
      }
      if (url.endsWith("/git/matching-refs/heads/")) {
        return json([{ ref: "refs/heads/main", object: { sha: "a".repeat(40), type: "commit" } }]);
      }
      if (url.endsWith("/git/matching-refs/tags/")) return json([]);
      return json({ message: "not found" }, 404);
    });
    const provider = new GitHubGitGraphProvider({
      repository: "acme/project",
      fetch,
      pageSize: 10
    });

    const page = await provider.getHistory();
    expect(page.repositoryId).toBe("acme/project");
    expect(page.commits[0]).toMatchObject({ message: "initial", kind: "commit" });
    expect(page.refs[0]).toMatchObject({ name: "main", kind: "current" });
  });

  describe("GitHub refs and comparisons", () => {
    const [oldOid, newOid, sideOid, tagObject] = ["a", "b", "c", "d"].map((digit) => digit.repeat(40)) as [
      string, string, string, string
    ];
    const commit = (oid: string) => ({ kind: "commit" as const, oid });

    /** A repository whose branch tip and tags the test can move. */
    function scripted(tags: Array<{ ref: string; object: { sha: string; type: string } }> = []) {
      const state = { tip: oldOid };
      const requests: string[] = [];
      const fetch = vi.fn<typeof globalThis.fetch>(async (input) => {
        const path = String(input).split("/repos/acme/project")[1]!;
        requests.push(path);
        if (path === "") return json({ name: "project", full_name: "acme/project", default_branch: "main" });
        if (path.startsWith("/commits?")) {
          return json([{ sha: state.tip, html_url: "", parents: [], commit: { message: "tip" } }]);
        }
        if (path.endsWith("/heads/")) {
          return json([{ ref: "refs/heads/main", object: { sha: state.tip, type: "commit" } }]);
        }
        if (path.endsWith("/tags/")) return json(tags);
        if (path === "/tags?per_page=100") return json([{ name: "v1", commit: { sha: oldOid } }]);
        const files = [{ filename: "a.txt", status: "added", additions: 3, deletions: 0, patch: "+a" }];
        if (path === `/compare/${oldOid}...${newOid}`) return json({ status: "ahead", files });
        if (path === `/compare/${newOid}...${oldOid}`) return json({ status: "behind", files: [] });
        if (path === `/compare/${newOid}...${sideOid}`) return json({ status: "diverged", files });
        return json({ message: "not found" }, 404);
      });
      return { state, requests, provider: new GitHubGitGraphProvider({ repository: "acme/project", fetch, pageSize: 1 }) };
    }

    it("resolves annotated tags to their commit, and only asks when there are any", async () => {
      const light = { ref: "refs/tags/light", object: { sha: newOid, type: "commit" } };
      const annotated = scripted([light, { ref: "refs/tags/v1", object: { sha: tagObject, type: "tag" } }]);
      const page = await annotated.provider.getHistory();
      const targets = Object.fromEntries(page.refs.map((ref) => [ref.name, ref.target]));
      expect(targets).toMatchObject({ "refs/tags/light": newOid, "refs/tags/v1": oldOid });

      const plain = scripted([light]);
      await plain.provider.getHistory();
      expect(plain.requests).not.toContain("/tags?per_page=100");
    });

    it("re-reads refs on a refresh but not for further pages", async () => {
      const { state, requests, provider } = scripted();
      const first = await provider.getHistory();
      requests.length = 0;
      await provider.getHistory({ cursor: first.cursor });
      expect(requests).toHaveLength(1);

      state.tip = newOid;
      const refreshed = await provider.getHistory();
      expect(refreshed.commits[0]?.oid).toBe(newOid);
      expect(refreshed.refs.find((ref) => ref.kind === "current")?.target).toBe(newOid);
    });

    it("compares old to new whichever commit was picked first", async () => {
      const { provider } = scripted();
      const comparison = await provider.compare(undefined, commit(newOid), commit(oldOid));
      expect(comparison).toMatchObject({ base: commit(oldOid), head: commit(newOid), additions: 3 });
      expect(comparison.note).toBeUndefined();
      const diff = await provider.getFileDiff(undefined, comparison.base, comparison.head, "a.txt");
      expect(diff.patch).toBe("+a");
    });

    it("says that a diverged comparison is one-sided", async () => {
      const comparison = await scripted().provider.compare(undefined, commit(newOid), commit(sideOid));
      expect(comparison.changes).toHaveLength(1);
      expect(comparison.note).toContain(`the ${sideOid.slice(0, 8)} side`);
    });
  });
});
