import { SummarizeRequestSchema } from "@/lib/schema";
import { summarizeLocal } from "@/lib/server/analysis";
import { errorResponse, readJsonRequest, validationError } from "@/lib/server/errors";
import { getRepository } from "@/lib/server/github";
import { summarizeWithGroq } from "@/lib/server/groq";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const parsed = SummarizeRequestSchema.safeParse(await readJsonRequest(request));
    if (!parsed.success) return validationError(parsed.error.issues);

    const { repository } = await getRepository(parsed.data.repoUrl);
    const local = summarizeLocal(repository);
    const summary = await summarizeWithGroq(repository, local);
    return Response.json(summary, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return errorResponse(error);
  }
}
