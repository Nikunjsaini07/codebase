import { IngestRequestSchema } from "@/lib/schema";
import { errorResponse, readJsonRequest, validationError } from "@/lib/server/errors";
import { getRepository } from "@/lib/server/github";
import { ensureSemanticIndex } from "@/lib/server/semantic";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const parsed = IngestRequestSchema.safeParse(await readJsonRequest(request));
    if (!parsed.success) return validationError(parsed.error.issues);

    const started = performance.now();
    const { repository, cached } = await getRepository(parsed.data.repoUrl);
    const indexStarted = performance.now();
    const semanticReady = await ensureSemanticIndex(repository);
    const sampled = repository.treeTruncated || repository.eligibleCount > repository.files.length;
    const chunks = repository.files.reduce((count, file) => count + Math.ceil(file.lines.length / 62), 0);

    return Response.json({
      success: true,
      message: sampled
        ? `Ready to explore ${repository.files.length} sampled files from this public repository.`
        : `Ready to explore ${repository.files.length} files from this public repository.`,
      searchMode: semanticReady ? "semantic" : "local",
      timings: {
        loadMs: cached ? 0 : repository.loadMs,
        chunkMs: 0,
        embedStoreMs: Math.round(performance.now() - indexStarted),
        totalMs: Math.round(performance.now() - started),
        documents: repository.files.length,
        chunks,
        skipped: cached,
      },
      coverage: {
        indexedFiles: repository.files.length,
        eligibleFiles: repository.eligibleCount,
        treeTruncated: repository.treeTruncated,
      },
      repositoryMap: {
        branch: repository.branch,
        eligibleFiles: repository.eligibleCount,
        treeTruncated: repository.treeTruncated,
        files: repository.files.map((file) => ({
          path: file.path,
          lines: file.lines.length,
          preview: file.lines.slice(0, 18).join("\n").slice(0, 1500),
        })),
      },
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
