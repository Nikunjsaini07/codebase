import { createHash } from "node:crypto";
import type { RepositorySnapshot } from "./github";
import { chunksForSemanticIndex } from "./analysis";

const PINECONE_VERSION = "2025-10";
const EMBEDDING_DIMENSIONS = 1024;
const DEFAULT_EMBEDDING_MODEL = "BAAI/bge-large-en-v1.5";
const indexed = new Map<string, Promise<boolean>>();
let indexDescription: { host: string; expiresAt: number } | null = null;

function digest(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function revision(repository: RepositorySnapshot): string {
  return digest(`${repository.branch}:${repository.pushedAt}`).slice(0, 20);
}

function namespace(repository: RepositorySnapshot): string {
  return `atlas-${digest(repository.url.toLowerCase()).slice(0, 24)}`;
}

function configured(): boolean {
  return Boolean(process.env.HF_TOKEN?.trim() && process.env.PINECONE_API_KEY?.trim() && process.env.PINECONE_INDEX_NAME?.trim());
}

async function pineconeHost(): Promise<string> {
  if (indexDescription && indexDescription.expiresAt > Date.now()) return indexDescription.host;
  const name = process.env.PINECONE_INDEX_NAME!.trim();
  if (!/^[a-z0-9][a-z0-9-]{0,43}[a-z0-9]$/.test(name)) throw new Error("Invalid Pinecone index name");
  const response = await fetch(`https://api.pinecone.io/indexes/${name}`, {
    headers: { "Api-Key": process.env.PINECONE_API_KEY!.trim(), "X-Pinecone-Api-Version": PINECONE_VERSION },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Pinecone index check failed: HTTP ${response.status}`);
  const details = await response.json();
  if (details?.dimension !== EMBEDDING_DIMENSIONS || details?.status?.ready !== true || typeof details?.host !== "string") {
    throw new Error("Pinecone index is unavailable or has the wrong dimensions");
  }
  const host = new URL(`https://${details.host}`);
  if (host.protocol !== "https:" || !/^[a-z0-9.-]+\.pinecone\.io$/.test(host.hostname) || host.pathname !== "/") {
    throw new Error("Pinecone returned an invalid index host");
  }
  indexDescription = { host: host.origin, expiresAt: Date.now() + 10 * 60_000 };
  return host.origin;
}

async function embed(inputs: string[]): Promise<number[][]> {
  const model = process.env.HF_EMBEDDING_MODEL?.trim() || DEFAULT_EMBEDDING_MODEL;
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(model)) throw new Error("Invalid Hugging Face model name");
  const response = await fetch(`https://router.huggingface.co/hf-inference/models/${model}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.HF_TOKEN!.trim()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ inputs }),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Hugging Face embeddings failed: HTTP ${response.status}`);
  const vectors: unknown = await response.json();
  if (!Array.isArray(vectors) || vectors.length !== inputs.length || !vectors.every((vector) =>
    Array.isArray(vector) && vector.length === EMBEDDING_DIMENSIONS && vector.every((value) => typeof value === "number" && Number.isFinite(value)))) {
    throw new Error("Hugging Face returned unexpected embedding dimensions");
  }
  return vectors as number[][];
}

async function pineconePost(path: string, body: unknown): Promise<unknown> {
  const host = await pineconeHost();
  const response = await fetch(`${host}${path}`, {
    method: "POST",
    headers: {
      "Api-Key": process.env.PINECONE_API_KEY!.trim(),
      "X-Pinecone-Api-Version": PINECONE_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Pinecone ${path} failed: HTTP ${response.status}`);
  return response.json();
}

async function indexRepository(repository: RepositorySnapshot): Promise<boolean> {
  const chunks = chunksForSemanticIndex(repository);
  if (chunks.length === 0) return false;
  await pineconeHost();
  for (let offset = 0; offset < chunks.length; offset += 8) {
    const batch = chunks.slice(offset, offset + 8);
    const vectors = await embed(batch.map(({ path, text }) => `${path}\n${text.slice(0, 1800)}`));
    await pineconePost("/vectors/upsert", {
      namespace: namespace(repository),
      vectors: batch.map((chunk, index) => ({
        id: digest(`${chunk.path}:${chunk.start}`).slice(0, 32),
        values: vectors[index],
        metadata: { path: chunk.path, start: chunk.start, revision: revision(repository) },
      })),
    });
  }
  return true;
}

export async function ensureSemanticIndex(repository: RepositorySnapshot): Promise<boolean> {
  if (!configured()) return false;
  const key = `${repository.url}:${revision(repository)}`;
  let pending = indexed.get(key);
  if (!pending) {
    pending = indexRepository(repository).catch((error) => {
      console.warn("Semantic indexing unavailable; using local search.", error instanceof Error ? error.message : "Unknown error");
      return false;
    });
    indexed.set(key, pending);
    if (indexed.size > 8) indexed.delete(indexed.keys().next().value!);
  }
  return pending;
}

export async function semanticContextForQuestion(repository: RepositorySnapshot, question: string): Promise<string | null> {
  if (!configured()) return null;
  const ready = indexed.get(`${repository.url}:${revision(repository)}`);
  if (!ready || !(await ready)) return null;
  try {
    const [vector] = await embed([question]);
    const result = await pineconePost("/query", {
      namespace: namespace(repository), vector, topK: 6, includeMetadata: true,
      filter: { revision: { $eq: revision(repository) } },
    }) as { matches?: Array<{ metadata?: { path?: unknown; start?: unknown } }> };
    const available = new Map(chunksForSemanticIndex(repository).map((chunk) => [`${chunk.path}:${chunk.start}`, chunk]));
    const contexts: string[] = [];
    for (const match of result.matches || []) {
      const path = match.metadata?.path;
      const start = match.metadata?.start;
      if (typeof path !== "string" || typeof start !== "number") continue;
      const chunk = available.get(`${path}:${start}`);
      if (chunk) contexts.push(`FILE ${chunk.path} (lines ${chunk.start}-${chunk.end})\n${chunk.text}`);
    }
    return contexts.length ? contexts.join("\n\n---\n\n").slice(0, 18_000) : null;
  } catch (error) {
    console.warn("Semantic search unavailable; using local search.", error instanceof Error ? error.message : "Unknown error");
    return null;
  }
}
