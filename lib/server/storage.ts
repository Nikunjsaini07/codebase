import type { RepositorySnapshot, SourceFile } from "./github";

type Evidence = { path: string; line: number };

const PROVIDERS = [
  { name: "PostgreSQL", kind: "relational database", pattern: /postgres(?:ql)?:\/\/|postgresql\+|\bpgvector\b|\bpsycopg\d?\b|\basyncpg\b|\bpg\.Pool\b|\bnew Pool\(/i },
  { name: "Pinecone", kind: "vector database", pattern: /PINECONE_API_KEY|@pinecone-database\/pinecone|\bfrom pinecone\b|\bimport pinecone\b|pinecone\.io|\bPinecone\(/i },
  { name: "SQLite", kind: "local SQL database", pattern: /sqlite:\/\/|\bsqlite3\b|better-sqlite3|@libsql\/client/i },
  { name: "MongoDB", kind: "document database", pattern: /mongodb(?:\+srv)?:\/\/|\bmongoose\b|\bpymongo\b|\bMongoClient\b|motor\.motor_asyncio/i },
  { name: "MySQL", kind: "relational database", pattern: /mysql(?:2)?:\/\/|\bmysql2\b|\bpymysql\b/i },
  { name: "Redis", kind: "key-value store or cache", pattern: /redis(?:s)?:\/\/|\bioredis\b|\bredis\.createClient\b|\bfrom redis import\b/i },
  { name: "Chroma", kind: "vector store", pattern: /\bchromadb\b|\bChroma\(/i },
  { name: "Qdrant", kind: "vector database", pattern: /QDRANT_URL|@qdrant\/js-client-rest|\bqdrant_client\b/i },
] as const;

function isDocumentation(path: string): boolean {
  return /(?:^|\/)(?:readme|docs?\/|.*\.mdx?$)/i.test(path);
}

function evidenceFor(files: SourceFile[], pattern: RegExp): Evidence | null {
  for (const file of files) {
    const lineIndex = file.lines.findIndex((line) => !line.includes("pattern: /") && pattern.test(line));
    if (lineIndex !== -1) return { path: file.path, line: lineIndex + 1 };
  }
  return null;
}

function citation(repository: RepositorySnapshot, evidence: Evidence): string {
  const path = evidence.path.split("/").map(encodeURIComponent).join("/");
  const label = evidence.path.replace(/([\\`\[\]])/g, "\\$1");
  return `[\`${label}:${evidence.line}\`](${repository.url}/blob/${encodeURIComponent(repository.branch)}/${path}#L${evidence.line})`;
}

export function answersStorageQuestion(question: string): boolean {
  const storageTerm = /\b(?:databases?|db|datastores?|storage|stored|persistence|persistent|postgres(?:ql)?|sqlite|mongodb|pinecone|in[ -]?memory|inmemory)\b/i;
  const questionTerm = /\b(?:what|which|where|how|is|are|does|do|use|using|used|store|stored|persist|backed)\b/i;
  return question.length <= 350 && storageTerm.test(question) && questionTerm.test(question);
}

export function storageAnswer(repository: RepositorySnapshot): string {
  const source = repository.files.filter((file) => !isDocumentation(file.path));
  const docs = repository.files.filter((file) => isDocumentation(file.path));
  const found = PROVIDERS.map((provider) => ({
    ...provider,
    sourceEvidence: evidenceFor(source, provider.pattern),
    docsEvidence: evidenceFor(docs, provider.pattern),
  }));
  const verified = found.filter((provider) => provider.sourceEvidence);
  const mentioned = found.filter((provider) => !provider.sourceEvidence && provider.docsEvidence);
  const memoryEvidence = evidenceFor(source, /\b(?:cache|memo|sessions?|snapshots?|repositories)\s*(?::[^=]+)?=\s*new Map\b|\bnew LRUCache\b|@lru_cache\b|functools\.lru_cache\b/i);
  const scope = `${repository.files.length} scanned ${repository.files.length === 1 ? "file" : "files"}`;

  if (verified.length) {
    const lines = verified.map((provider) => {
      const label = provider.name === "PostgreSQL" && source.some((file) => /\bpgvector\b/i.test(file.content))
        ? "PostgreSQL with pgvector" : provider.name;
      return `- **${label}** (${provider.kind}) — found in ${citation(repository, provider.sourceEvidence!)}.`;
    });
    const memory = memoryEvidence
      ? `\nI also found a process-memory cache in ${citation(repository, memoryEvidence)}. That cache is temporary; it is separate from the storage integration above.`
      : "\nThis is not solely an in-memory setup; the source includes an external or file-backed storage integration.";
    return `**Storage found in this repository:**\n\n${lines.join("\n")}${memory}\n\nBased on ${scope}${repository.eligibleCount > repository.files.length ? ` of ${repository.eligibleCount} readable files` : ""}.`;
  }

  if (mentioned.length) {
    const details = mentioned.map((provider) => `**${provider.name}** in ${citation(repository, provider.docsEvidence!)}`).join(", ");
    return `The documentation mentions ${details}, but I couldn't verify a working database connection in the ${scope}. ${memoryEvidence ? `I found a process-memory cache in ${citation(repository, memoryEvidence)}.` : "I can't confirm whether data is kept only in memory."}`;
  }

  if (memoryEvidence) {
    return `I found a process-memory cache in ${citation(repository, memoryEvidence)}. I couldn't confirm a durable database in the ${scope}, so I can't say the whole project is in-memory.`;
  }
  return `I couldn't identify a database or a process-memory store from the ${scope}. The repository may configure storage in files outside Atlas's scan; I won't guess.`;
}
