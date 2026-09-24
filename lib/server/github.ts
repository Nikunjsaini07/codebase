import { PublicError } from "./errors";

const MAX_FILES = 72;
const MAX_FILE_BYTES = 45_000;
const MAX_TOTAL_BYTES = 1_200_000;
const CACHE_MS = 10 * 60 * 1000;
const MAX_COLD_LOADS_PER_MINUTE = 8;

let loadWindowStarted = Date.now();
let loadsInWindow = 0;

export interface SourceFile {
  path: string;
  content: string;
  lines: string[];
}

export interface RepositorySnapshot {
  owner: string;
  name: string;
  url: string;
  description: string;
  branch: string;
  pushedAt: string;
  files: SourceFile[];
  eligibleCount: number;
  selectedCount: number;
  treeTruncated: boolean;
  loadMs: number;
}

interface GitHubRepository {
  private?: boolean;
  default_branch?: string;
  description?: string | null;
  pushed_at?: string | null;
}

interface VerifiedRepository extends GitHubRepository {
  private: false;
  default_branch: string;
}

interface GitHubTree {
  truncated?: boolean;
  tree?: Array<{ path?: string; type?: string; mode?: string; size?: number }>;
}

const cache = new Map<string, { expiresAt: number; value: Promise<RepositorySnapshot> }>();

function parseRepositoryUrl(repoUrl: string) {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/.exec(repoUrl);
  if (!match) throw new PublicError("Enter a valid GitHub repository URL.", 400);
  const owner = match[1];
  const name = match[2];
  return { owner, name, url: `https://github.com/${owner}/${name}` };
}

async function readLimited(response: Response, maxBytes: number): Promise<Uint8Array> {
  const declaredSize = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
    throw new PublicError("GitHub returned a file larger than the analysis limit.", 413);
  }
  if (!response.body) throw new PublicError("GitHub returned an empty response.", 502);

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new PublicError("GitHub returned a file larger than the analysis limit.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const combined = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return combined;
}

async function githubApi<T>(path: string, maxBytes: number, deadline?: AbortSignal): Promise<T> {
  const token = process.env.GITHUB_TOKEN?.trim();
  const headers: HeadersInit = {
    Accept: "application/vnd.github+json",
    "User-Agent": "codebase-atlas",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  let response: Response;
  try {
    const options: RequestInit = {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: deadline
        ? AbortSignal.any([deadline, AbortSignal.timeout(12_000)])
        : AbortSignal.timeout(12_000),
    };
    response = await fetch(`https://api.github.com${path}`, options);
    if (response.status === 401 && token) {
      console.warn("GitHub rejected the configured token; retrying public access.");
      delete headers.Authorization;
      response = await fetch(`https://api.github.com${path}`, { ...options, headers });
    }
  } catch (error) {
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      throw new PublicError("GitHub took too long to respond. Please try again.", 504);
    }
    throw new PublicError("Could not connect to GitHub. Please try again.", 502);
  }

  if (!response.ok) {
    if (response.status === 401) throw new PublicError("GitHub rejected this public repository request.", 502);
    if (response.status === 404) {
      throw new PublicError("Repository not found or not public. Check the GitHub URL.", 404);
    }
    if (response.status === 403 || response.status === 429) {
      const rateLimited = response.headers.get("x-ratelimit-remaining") === "0" || response.status === 429;
      throw new PublicError(
        rateLimited
          ? "GitHub's API rate limit was reached. The site administrator can set GITHUB_TOKEN and retry."
          : "GitHub denied access to this repository.",
        429,
      );
    }
    throw new PublicError(`GitHub returned HTTP ${response.status}. Please try again.`, 502);
  }

  try {
    return JSON.parse(new TextDecoder().decode(await readLimited(response, maxBytes))) as T;
  } catch (error) {
    if (error instanceof PublicError) throw error;
    throw new PublicError("GitHub returned an unexpected response.", 502);
  }
}

const SOURCE_EXTENSIONS = new Set([
  "ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "kt", "swift",
  "c", "cc", "cpp", "h", "hpp", "cs", "rb", "php", "vue", "svelte", "astro", "html",
  "css", "scss", "sass", "less", "sql", "graphql", "gql", "sh", "bash", "ps1", "md",
  "mdx", "txt", "json", "jsonc", "yaml", "yml", "toml", "xml", "ini", "conf",
]);

function shouldInclude(path: string, size: number): boolean {
  if (size <= 0 || size > MAX_FILE_BYTES) return false;
  const lower = path.toLowerCase();
  if (/(^|\/)(node_modules|vendor|dist|build|coverage|\.next|\.git|\.turbo|\.cache|__pycache__|target|bin|obj)(\/|$)/.test(lower)) return false;
  const file = lower.split("/").pop() || "";
  if (/^\.env(?:\.|$)/.test(file) || /(?:^|[._-])(secret|credential|privatekey|id_rsa)(?:[._-]|$)/.test(file)) return false;
  if (/(?:^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|poetry\.lock|uv\.lock|cargo\.lock|gemfile\.lock|composer\.lock)$/.test(lower)) return false;
  if (/\.(?:pem|key|p12|pfx|crt|cer|der|png|jpe?g|gif|webp|avif|ico|svg|pdf|zip|gz|tar|mp[34]|wav|woff2?|ttf|eot|otf|wasm|exe|dll|so|dylib|class|jar|map|min\.js)$/.test(lower)) return false;
  if (/^(dockerfile|makefile|gemfile|procfile|readme(?:\.[a-z]+)?|\.gitignore)$/.test(file)) return true;
  const ext = file.split(".").pop() || "";
  return SOURCE_EXTENSIONS.has(ext);
}

function filePriority(path: string): number {
  const lower = path.toLowerCase();
  const name = lower.split("/").pop() || "";
  let score = 0;
  if (/^readme(?:\.[a-z]+)?$/.test(name)) score += 100;
  if (/^(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|pom\.xml|build\.gradle|composer\.json|gemfile)$/.test(name)) score += 90;
  if (/^(next\.config\.|vite\.config\.|dockerfile|tsconfig\.json|app\.py|main\.py|main\.go|index\.[jt]sx?|page\.[jt]sx?)$/.test(name)) score += 45;
  if (/(^|\/)(src|app|pages|lib|server|components|api)(\/|$)/.test(lower)) score += 25;
  if (/(^|\/)(test|tests|__tests__|docs)(\/|$)/.test(lower)) score -= 20;
  score -= path.split("/").length;
  return score;
}

async function fetchSourceFile(
  owner: string,
  name: string,
  branch: string,
  path: string,
  deadline: AbortSignal,
): Promise<SourceFile | null> {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/${encodeURIComponent(branch)}/${encodedPath}`;
  try {
    const response = await fetch(url, {
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([deadline, AbortSignal.timeout(12_000)]),
    });
    if (!response.ok) return null;
    const bytes = await readLimited(response, MAX_FILE_BYTES);
    if (bytes.includes(0)) return null;
    const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (!content.trim()) return null;
    const lines = content.split(/\r?\n/);
    return { path, content, lines };
  } catch {
    return null;
  }
}

async function publicMetadata(owner: string, name: string, deadline?: AbortSignal): Promise<VerifiedRepository> {
  const repository = await githubApi<GitHubRepository>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`,
    256_000,
    deadline,
  );
  if (repository.private !== false) {
    throw new PublicError("Only public GitHub repositories can be analyzed.", 403);
  }
  if (!repository.default_branch) {
    throw new PublicError("The repository has no default branch to analyze.", 422);
  }
  return repository as VerifiedRepository;
}

async function loadRepository(repoUrl: string, knownMetadata?: VerifiedRepository): Promise<RepositorySnapshot> {
  const start = performance.now();
  const deadline = AbortSignal.timeout(45_000);
  const { owner, name, url } = parseRepositoryUrl(repoUrl);
  const repository = knownMetadata || await publicMetadata(owner, name, deadline);

  const branch = repository.default_branch;
  const tree = await githubApi<GitHubTree>(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
    8_000_000,
    deadline,
  );
  if (!Array.isArray(tree.tree)) {
    throw new PublicError("GitHub did not return a repository file tree.", 502);
  }

  const candidates = tree.tree
    .filter((entry) =>
      entry.type === "blob" &&
      (entry.mode === "100644" || entry.mode === "100755") &&
      typeof entry.path === "string" &&
      typeof entry.size === "number" &&
      shouldInclude(entry.path, entry.size),
    )
    .map((entry) => ({ path: entry.path as string, size: entry.size as number }))
    .sort((a, b) => filePriority(b.path) - filePriority(a.path) || a.path.localeCompare(b.path));

  const selected: typeof candidates = [];
  let estimatedBytes = 0;
  for (const candidate of candidates) {
    if (selected.length >= MAX_FILES) break;
    if (estimatedBytes + candidate.size > MAX_TOTAL_BYTES) continue;
    selected.push(candidate);
    estimatedBytes += candidate.size;
  }
  if (selected.length === 0) {
    throw new PublicError("No supported text files were found in this repository.", 422);
  }

  const fetched: Array<SourceFile | null> = new Array(selected.length).fill(null);
  let nextIndex = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, selected.length) }, async () => {
      while (nextIndex < selected.length) {
        const index = nextIndex++;
        fetched[index] = await fetchSourceFile(owner, name, branch, selected[index].path, deadline);
      }
    }),
  );
  const files = fetched.filter((file): file is SourceFile => file !== null);
  if (files.length === 0) {
    throw new PublicError("GitHub returned no readable source files. Please try again.", 502);
  }
  // Visibility can change during a long fetch. Check again before caching or serving files.
  await publicMetadata(owner, name, deadline);

  return {
    owner,
    name,
    url,
    description: typeof repository.description === "string" ? repository.description : "",
    branch,
    pushedAt: typeof repository.pushed_at === "string" ? repository.pushed_at : "",
    files,
    eligibleCount: candidates.length,
    selectedCount: selected.length,
    treeTruncated: tree.truncated === true,
    loadMs: Math.round(performance.now() - start),
  };
}

export async function getRepository(repoUrl: string): Promise<{ repository: RepositorySnapshot; cached: boolean }> {
  const parsed = parseRepositoryUrl(repoUrl);
  const key = `${parsed.owner}/${parsed.name}`.toLowerCase();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    try {
      const metadata = await publicMetadata(parsed.owner, parsed.name);
      const repository = await hit.value;
      if (metadata.pushed_at && metadata.pushed_at === repository.pushedAt && metadata.default_branch === repository.branch) {
        return { repository, cached: true };
      }
      cache.delete(key);
      checkLoadBudget();
      const value = loadRepository(repoUrl, metadata);
      cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
      return { repository: await value, cached: false };
    } catch (error) {
      cache.delete(key);
      throw error;
    }
  }
  checkLoadBudget();
  const value = loadRepository(repoUrl);
  cache.set(key, { value, expiresAt: Date.now() + CACHE_MS });
  if (cache.size > 8) cache.delete(cache.keys().next().value!);
  try {
    return { repository: await value, cached: false };
  } catch (error) {
    cache.delete(key);
    throw error;
  }
}

function checkLoadBudget(): void {
  if (Date.now() - loadWindowStarted >= 60_000) {
    loadWindowStarted = Date.now();
    loadsInWindow = 0;
  }
  if (loadsInWindow >= MAX_COLD_LOADS_PER_MINUTE) {
    throw new PublicError("The analysis queue is busy. Please wait a minute and try again.", 429);
  }
  loadsInWindow++;
}
