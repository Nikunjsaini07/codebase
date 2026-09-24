import { ChatRequestSchema } from "@/lib/schema";
import { guidedAnswer, localAnswer, repositoryQuestionIntent } from "@/lib/server/analysis";
import { errorResponse, readJsonRequest, validationError } from "@/lib/server/errors";
import { getRepository } from "@/lib/server/github";
import { answerDataFlow, streamChatWithGroq } from "@/lib/server/groq";
import { semanticContextForQuestion } from "@/lib/server/semantic";
import { answersStorageQuestion, storageAnswer } from "@/lib/server/storage";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  try {
    const parsed = ChatRequestSchema.safeParse(await readJsonRequest(request));
    if (!parsed.success) return validationError(parsed.error.issues);

    const { repoUrl, message, conversationHistory = [] } = parsed.data;
    const { repository } = await getRepository(repoUrl);
    if (answersStorageQuestion(message)) {
      return new Response(storageAnswer(repository), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const guided = guidedAnswer(repository, message);
    if (guided) {
      return new Response(guided, {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    if (repositoryQuestionIntent(message) === "flow") {
      return new Response(await answerDataFlow(repository, message), {
        headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
      });
    }
    const semanticContext = await semanticContextForQuestion(repository, message);
    const aiResponse = await streamChatWithGroq(repository, message, conversationHistory, semanticContext);
    if (aiResponse) return aiResponse;

    const answer = localAnswer(repository, message);
    const bytes = new TextEncoder().encode(answer);
    return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }), {
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
