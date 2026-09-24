import type { RepositoryMetadata } from "@/lib/types";
import type { RepositorySnapshot, SourceFile } from "./github";

interface Chunk {
  path: string;
  start: number;
  end: number;
  text: string;
  lines: string[];
  terms: Map<string, number>;
}

const LANGUAGE_BY_EXTENSION: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript",
  mjs: "JavaScript", cjs: "JavaScript", py: "Python", go: "Go", rs: "Rust",
  java: "Java", kt: "Kotlin", swift: "Swift", c: "C", cc: "C++", cpp: "C++",
  h: "C/C++", hpp: "C++", cs: "C#", rb: "Ruby", php: "PHP", vue: "Vue",
  svelte: "Svelte", astro: "Astro", html: "HTML", css: "CSS", scss: "SCSS",
  sass: "Sass", less: "Less", sql: "SQL", graphql: "GraphQL", gql: "GraphQL",
  sh: "Shell", bash: "Shell", ps1: "PowerShell",
};

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "code", "does", "for", "from",
  "how", "i", "in", "is", "it", "me", "of", "on", "or", "our", "repo", "repository", "show",
  "the", "this", "to", "us", "what", "where", "which", "with", "you",
]);

const BROAD_TERMS = new Set([
  "about", "app", "application", "begin", "codebase", "data", "describe", "do", "entry",
  "explain", "files", "file", "first", "flow", "flows", "getting", "give", "high", "level",
  "main", "overall", "overview", "project", "purpose", "read", "reading", "request",
  "start", "structure", "structured", "through", "work", "works", "architecture",
  "should", "stack", "technology", "technologies", "summary", "this",
]);

export function repositoryQuestionIntent(question: string): "onboarding" | "structure" | "flow" | "specific" {
  const hasFileName = /\b[\w-]+\.(?:tsx?|jsx?|py|go|rs|java|md|json|ya?ml)\b/i.test(question);
  if (hasFileName) return "specific";
  if (/\b(where (?:should|do|can) (?:i|we) (?:start|begin)|where to start|start reading|read first|getting started|which files? (?:first|to read)|reading order)\b/i.test(question)) {
    return "onboarding";
  }
  if (/\b(?:data|request|main|application|project) flows?\b|\bhow (?:does|do) (?:data|requests?) (?:move|flow)\b|\bflow of (?:data|requests?)\b/i.test(question)) {
    return "flow";
  }
  const specificTerms = termsFor(question).filter((term) => !BROAD_TERMS.has(term));
  if (specificTerms.length > 0) return "specific";
  if (/\b(overview|purpose|about|architecture|tech stack|summary|structure|structured|how (?:it|this|the app|the project) works|what (?:does|is) (?:this|the) (?:project|app|repository|codebase)|entry points?)\b/i.test(question)) {
    return "structure";
  }
  return "specific";
}

function isManifest(path: string): boolean {
  return /(^|\/)(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|pom\.xml|build\.gradle|composer\.json|gemfile)$/i.test(path);
}

function isEntrypoint(path: string): boolean {
  return /(^|\/)(app\/page\.[jt]sx?|pages\/index\.[jt]sx?|src\/(?:index|main|app)\.[jt]sx?|(?:src\/)?main\.(?:py|go|rs)|(?:src\/)?app\.[jt]sx?|(?:src\/)?server\.[jt]s)$/i.test(path);
}

function overviewPriority(path: string): number {
  const depth = path.split("/").length - 1;
  if (/(^|\/)readme(?:\.[a-z]+)?$/i.test(path)) return 36 - depth * 4;
  if (isManifest(path)) return 28 - depth * 4;
  if (isEntrypoint(path)) return 20 - depth * 2;
  if (/(^|\/)(app|pages)\/api\/.*\/route\.[jt]s$/i.test(path)) return 8;
  if (/\.(?:css|scss|sass|less)$/i.test(path)) return -5;
  return 0;
}

function flowPriority(path: string): number {
  if (/(^|\/)(app|pages)\/api\/.*\/route\.[jt]s$/i.test(path) || /(^|\/)(api|routes?)\/.*\.(?:py|[jt]s)$/i.test(path)) return 38;
  if (isEntrypoint(path)) return 36;
  if (/(^|\/)(services?|workers?|storage|db|database|research)(\/|\.)/i.test(path)) return 30;
  if (/(^|\/)readme(?:\.[a-z]+)?$/i.test(path)) return 14;
  if (isManifest(path)) return 4;
  return overviewPriority(path);
}

function flowChunkPriority(text: string): number {
  const routeHandlers = (text.match(/@(?:app|router)\.(?:get|post|put|patch|delete)\b|export\s+(?:async\s+)?function\s+(?:GET|POST|PUT|PATCH|DELETE)\b/gi) || []).length;
  const operations = (text.match(/\b(?:fetch|insert|query|retrieve|save|upload|process|embed|enqueue|queue|worker|create|update|stream)\b/gi) || []).length;
  return Math.min(routeHandlers, 4) * 9 + Math.min(operations, 12);
}

function termsFor(text: string): string[] {
  return (text.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().match(/[a-z0-9]{2,}/g) || [])
    .filter((word) => !STOP_WORDS.has(word));
}

function termCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const term of termsFor(text)) counts.set(term, (counts.get(term) || 0) + 1);
  return counts;
}

function chunksFor(file: SourceFile): Chunk[] {
  const chunks: Chunk[] = [];
  for (let start = 0; start < file.lines.length; start += 62) {
    const end = Math.min(start + 72, file.lines.length);
    const lines = file.lines.slice(start, end);
    const text = lines.join("\n").slice(0, 5000);
    chunks.push({ path: file.path, start: start + 1, end, lines, text, terms: termCounts(text) });
    if (end === file.lines.length) break;
  }
  return chunks;
}

function allChunks(repository: RepositorySnapshot): Chunk[] {
  return repository.files.flatMap(chunksFor);
}

export function chunksForSemanticIndex(repository: RepositorySnapshot): Array<Pick<Chunk, "path" | "start" | "end" | "text">> {
  const byFile = repository.files.map(chunksFor);
  const selected: Chunk[] = [];
  for (let round = 0; selected.length < 48; round++) {
    let added = false;
    for (const chunks of byFile) {
      if (!chunks[round]) continue;
      selected.push(chunks[round]);
      added = true;
      if (selected.length >= 48) break;
    }
    if (!added) break;
  }
  return selected.map(({ path, start, end, text }) => ({ path, start, end, text }));
}

function rankChunks(repository: RepositorySnapshot, question: string, limit = 6): Chunk[] {
  const chunks = allChunks(repository);
  const intent = repositoryQuestionIntent(question);
  const terms = [...new Set(termsFor(question).filter((term) => intent === "specific" || !BROAD_TERMS.has(term)))];
  const frequency = new Map<string, number>();
  for (const chunk of chunks) {
    for (const term of terms) {
      if (chunk.terms.has(term)) frequency.set(term, (frequency.get(term) || 0) + 1);
    }
  }
  const scored = chunks.map((chunk) => {
    const pathTerms = new Set(termsFor(chunk.path));
    let score = 0;
    for (const term of terms) {
      const idf = Math.log(1 + chunks.length / (1 + (frequency.get(term) || 0)));
      score += Math.min(chunk.terms.get(term) || 0, 5) * idf;
      if (pathTerms.has(term)) score += 4 * idf;
      else if (chunk.path.toLowerCase().includes(term)) score += 2 * idf;
    }
    if (intent !== "specific") {
      score += intent === "flow"
        ? flowPriority(chunk.path)
        : overviewPriority(chunk.path);
      if (intent === "flow") score += flowChunkPriority(chunk.text);
    }
    return { chunk, score };
  });
  scored.sort((a, b) => b.score - a.score || a.chunk.path.localeCompare(b.chunk.path));
  const results: Chunk[] = [];
  const perFile = new Map<string, number>();
  for (const item of scored) {
    if (item.score <= 0 && results.length > 0) break;
    if ((perFile.get(item.chunk.path) || 0) >= (intent === "specific" || intent === "flow" ? 2 : 1)) continue;
    results.push(item.chunk);
    perFile.set(item.chunk.path, (perFile.get(item.chunk.path) || 0) + 1);
    if (results.length >= limit) break;
  }
  return results;
}

function packageDependencies(repository: RepositorySnapshot): Set<string> {
  const file = repository.files.find((item) => /(^|\/)package\.json$/i.test(item.path));
  if (!file) return new Set();
  try {
    const parsed = JSON.parse(file.content);
    return new Set([
      ...Object.keys(parsed.dependencies || {}),
      ...Object.keys(parsed.devDependencies || {}),
    ]);
  } catch {
    return new Set();
  }
}

function readmeDescription(repository: RepositorySnapshot): string {
  const readme = repository.files.find((file) => /(^|\/)readme(?:\.[a-z]+)?$/i.test(file.path));
  if (!readme) return "";
  const paragraphs = readme.content
    .replace(/```[\s\S]*?```/g, "")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph
      .replace(/^\s*#{1,6}\s+.*$/gm, "")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/<[^>]+>/g, "")
      .replace(/\s+/g, " ")
      .trim())
    .filter((paragraph) => paragraph.length >= 45 && !/^\[?!/.test(paragraph));
  return (paragraphs[0] || "").slice(0, 300);
}

export function summarizeLocal(repository: RepositorySnapshot): RepositoryMetadata {
  const paths = repository.files.map((file) => file.path.toLowerCase());
  const deps = packageDependencies(repository);
  const languages = new Set<string>();
  let lineCount = 0;
  for (const file of repository.files) {
    lineCount += file.lines.length;
    const extension = file.path.split(".").pop()?.toLowerCase() || "";
    const language = LANGUAGE_BY_EXTENSION[extension];
    if (language) languages.add(language);
  }

  const techStack: string[] = [];
  const addTech = (label: string, condition: boolean) => {
    if (condition && !techStack.includes(label)) techStack.push(label);
  };
  addTech("Next.js", deps.has("next"));
  addTech("React", deps.has("react") || deps.has("react-dom"));
  addTech("Vue", deps.has("vue") || paths.some((path) => path.endsWith(".vue")));
  addTech("Svelte", deps.has("svelte") || paths.some((path) => path.endsWith(".svelte")));
  addTech("Astro", deps.has("astro"));
  addTech("Express", deps.has("express"));
  addTech("FastAPI", paths.some((path) => path.endsWith(".py")) && repository.files.some((file) => /\bfrom fastapi import\b/.test(file.content)));
  addTech("Django", paths.some((path) => path.endsWith("manage.py")));
  addTech("Tailwind CSS", deps.has("tailwindcss") || paths.some((path) => /tailwind\.config\./.test(path)));
  addTech("Prisma", deps.has("@prisma/client") || paths.some((path) => path.endsWith("schema.prisma")));
  addTech("PostgreSQL", deps.has("pg") || deps.has("postgres") || deps.has("psycopg2"));
  addTech("Vite", deps.has("vite"));
  for (const language of languages) {
    if (techStack.length >= 8) break;
    if (!techStack.includes(language)) techStack.push(language);
  }

  const patterns: string[] = [];
  const addPattern = (label: string, condition: boolean) => {
    if (condition) patterns.push(label);
  };
  addPattern("API routes", paths.some((path) => /(^|\/)(app|pages)\/api\//.test(path) || /(^|\/)routes\//.test(path)));
  addPattern("Component-based UI", paths.some((path) => /(^|\/)components\//.test(path)));
  addPattern("Automated tests", paths.some((path) => /(^|\/)(__tests__|tests?)\//.test(path) || /\.(test|spec)\.[jt]sx?$/.test(path)));
  addPattern("Database migrations", paths.some((path) => /(^|\/)migrations?\//.test(path)));
  addPattern("Containerized deployment", paths.some((path) => /(^|\/)(dockerfile|docker-compose\.ya?ml|compose\.ya?ml)$/.test(path)));
  addPattern("Monorepo", paths.some((path) => /(^|\/)(pnpm-workspace\.yaml|turbo\.json|lerna\.json)$/.test(path)));

  const description = (repository.description.trim() || readmeDescription(repository)).replace(/\s+/g, " ");
  const stackText = techStack.slice(0, 3).join(", ");
  const fileCount = `${repository.files.length} readable ${repository.files.length === 1 ? "file" : "files"}`;
  const summary = description
    ? `${description}${/[.!?]$/.test(description) ? "" : "."} The analysis covers ${fileCount}${stackText ? ` and identifies ${stackText}` : ""}.`
    : `${repository.name} is a public GitHub repository with ${fileCount}${stackText ? ` using ${stackText}` : ""}. Its source and documentation are available for questions below.`;

  return {
    summary,
    techStack,
    patterns: patterns.slice(0, 5),
    stats: {
      files: repository.files.length,
      lines: lineCount >= 1000 ? `${(lineCount / 1000).toFixed(1)}k` : String(lineCount),
      languages: languages.size,
    },
  };
}

function sourceUrl(repository: RepositorySnapshot, chunk: Chunk): string {
  const path = chunk.path.split("/").map(encodeURIComponent).join("/");
  return `${repository.url}/blob/${encodeURIComponent(repository.branch)}/${path}#L${chunk.start}-L${chunk.end}`;
}

function readingOrder(repository: RepositorySnapshot): Array<{ file: SourceFile; reason: string }> {
  const files = [...repository.files].sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path));
  const readme = files.find((file) => /(^|\/)readme(?:\.[a-z]+)?$/i.test(file.path));
  const manifest = files.find((file) => isManifest(file.path));
  const entry = files.find((file) => isEntrypoint(file.path));
  const route = files.find((file) => /(^|\/)(app|pages)\/api\/.*\/route\.[jt]s$/i.test(file.path));
  const selected = [
    readme && { file: readme, reason: "project purpose and setup" },
    manifest && { file: manifest, reason: "dependencies and project setup" },
    entry && { file: entry, reason: "main application entry point" },
    route && { file: route, reason: "server request handling" },
  ].filter((item): item is { file: SourceFile; reason: string } => Boolean(item));
  const unique = new Set<string>();
  return selected.filter(({ file }) => {
    if (unique.has(file.path)) return false;
    unique.add(file.path);
    return true;
  }).slice(0, 3);
}

function excerpt(chunk: Chunk, question: string): string {
  const terms = termsFor(question);
  let best = 0;
  let bestScore = -1;
  for (let index = 0; index < chunk.lines.length; index++) {
    const line = chunk.lines[index].toLowerCase();
    const score = terms.reduce((sum, term) => sum + (line.includes(term) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = index;
    }
  }
  const start = Math.max(0, best - 2);
  return chunk.lines.slice(start, start + 7).join("\n").slice(0, 650);
}

export function localAnswer(repository: RepositorySnapshot, question: string): string {
  if (repositoryQuestionIntent(question) === "onboarding") {
    const order = readingOrder(repository);
    if (order.length > 0) {
      return "Start with these files, in order:\n\n" + order.map(({ file, reason }, index) => {
        const chunk = chunksFor(file)[0];
        return `${index + 1}. [\`${file.path}\`](${sourceUrl(repository, chunk)}) — ${reason}.`;
      }).join("\n");
    }
  }
  const matches = rankChunks(repository, question, 3);
  const overview = /\b(overview|purpose|what does|what is this|tech stack|architecture|summary)\b/i.test(question);
  const metadata = overview ? summarizeLocal(repository) : null;
  const intro = metadata
    ? `${metadata.summary}\n\n`
    : "These are the closest source matches I found:\n\n";
  if (matches.length === 0) {
    return `${intro}I couldn't find a clear match in the indexed files. Try asking about a file, function, or technology by name.`;
  }
  return intro + matches.map((chunk) => {
    const sample = excerpt(chunk, question);
    const fence = sample.includes("```") ? "````" : "```";
    return `- [\`${chunk.path}\`](${sourceUrl(repository, chunk)}) · lines ${chunk.start}–${chunk.end}\n\n${fence}\n${sample}\n${fence}`;
  }).join("\n\n");
}

export function guidedAnswer(repository: RepositorySnapshot, question: string): string | null {
  const intent = repositoryQuestionIntent(question);
  if (intent === "onboarding") return localAnswer(repository, question);
  if (intent !== "structure") return null;

  const folders = new Map<string, number>();
  for (const file of repository.files) {
    const folder = file.path.includes("/") ? file.path.split("/")[0] : "root";
    folders.set(folder, (folders.get(folder) || 0) + 1);
  }
  const leading = [...folders]
    .filter(([folder]) => !folder.startsWith("."))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 4);
  const roleForFolder = (folder: string): string => ({
    app: "pages and API routes", pages: "pages and API routes", components: "UI components",
    backend: "server code", server: "server code", api: "API handlers", lib: "shared modules",
    src: "application source", tests: "tests", test: "tests", docs: "documentation",
    root: "top-level setup and docs",
  }[folder] || "source files");
  const stack = summarizeLocal(repository).techStack.slice(0, 4);
  const order = readingOrder(repository);
  const lines = [
    `I scanned **${repository.files.length} readable files**${stack.length ? `; the detected stack includes **${stack.join(", ")}**` : ""}.`,
    "",
    "**Main areas:**",
    ...leading.map(([folder, count]) => `- \`${folder === "root" ? "root" : `${folder}/`}\` — ${count} ${count === 1 ? "file" : "files"}; ${roleForFolder(folder)}`),
  ];
  if (order.length) {
    lines.push("", "**Start here:**", ...order.map(({ file, reason }) => {
      const chunk = chunksFor(file)[0];
      return `- [\`${file.path}\`](${sourceUrl(repository, chunk)}) — ${reason}`;
    }));
  }
  if (repository.eligibleCount > repository.files.length) {
    lines.push("", `_This map covers a sample of ${repository.files.length} from ${repository.eligibleCount} eligible files._`);
  }
  return lines.join("\n");
}

export interface FlowEvidence {
  id: string;
  path: string;
  start: number;
  end: number;
  text: string;
  url: string;
}

export function evidenceForDataFlow(repository: RepositorySnapshot, question: string): FlowEvidence[] {
  return rankChunks(repository, question, 8).map((chunk, index) => ({
    id: `F${index + 1}`,
    path: chunk.path,
    start: chunk.start,
    end: chunk.end,
    text: chunk.text.slice(0, 2200),
    url: sourceUrl(repository, chunk),
  }));
}

export function localDataFlowAnswer(evidence: FlowEvidence[]): string {
  if (!evidence.length) return "I couldn't find enough readable source files to trace a data flow in this sample.";
  return "I can point to the likely flow, but can't confirm the complete path from this source sample:\n\n" +
    evidence.slice(0, 4).map((item, index) => `${index + 1}. [\`${item.path}\`](${item.url}) · lines ${item.start}–${item.end}`).join("\n") +
    "\n\nAsk about one of these files for a closer trace.";
}

export function contextForQuestion(repository: RepositorySnapshot, question: string): string {
  return rankChunks(repository, question, 6)
    .map((chunk) => `FILE ${chunk.path} (lines ${chunk.start}-${chunk.end})\n${chunk.text}`)
    .join("\n\n---\n\n")
    .slice(0, 18_000);
}

export function contextForSummary(repository: RepositorySnapshot): string {
  const important = repository.files
    .filter((file) => /(^|\/)(readme(?:\.[a-z]+)?|package\.json|pyproject\.toml|cargo\.toml|go\.mod|requirements\.txt|dockerfile)$/i.test(file.path))
    .slice(0, 5)
    .map((file) => `FILE ${file.path}\n${file.content.slice(0, 3500)}`)
    .join("\n\n---\n\n");
  return important.slice(0, 12_000);
}
