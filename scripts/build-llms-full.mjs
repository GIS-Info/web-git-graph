#!/usr/bin/env node
/**
 * Regenerate llms-full.txt from the agent-facing docs it concatenates.
 *
 * The file used to be maintained by hand, which meant every edit to AGENTS.md
 * or a recipe silently left the bulk-ingest copy behind. Deriving it removes
 * that drift; run `pnpm docs:llms` (or build the demo, which calls it) after
 * touching any source below.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const SOURCES = [
  "AGENTS.md",
  "skills/web-git-graph/SKILL.md",
  "docs/recipes/README.md",
  "docs/recipes/embed-in-agent-ui.md",
  "docs/recipes/local-repo-http-backend.md",
  "docs/recipes/github-public-repo.md",
  "docs/recipes/custom-provider.md",
  "docs/recipes/bridge-events-to-agent-actions.md",
  "SECURITY.md"
];

const header = [
  "# Web Git Graph — llms-full.txt",
  "",
  "> 拼接后的 agent 向文档，供批量摄取；交互式使用请优先看 llms.txt。",
  "> Concatenated agent-oriented docs for bulk ingest. Prefer llms.txt for interactive use.",
  ""
].join("\n");

const body = SOURCES.map((name) => {
  const content = readFileSync(resolve(root, name), "utf8").trimEnd();
  return `\n-----\n# FILE: ${name}\n-----\n\n${content}\n`;
}).join("");

writeFileSync(resolve(root, "llms-full.txt"), `${header}${body}`);
console.log(`llms-full.txt rebuilt from ${SOURCES.length} files`);
