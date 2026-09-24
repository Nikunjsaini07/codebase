export class PublicError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof PublicError) {
    return Response.json({ error: error.message }, { status: error.status });
  }

  console.error("Repository analysis failed:", error);
  return Response.json(
    { error: "The repository could not be analyzed. Please try again." },
    { status: 500 },
  );
}

export async function readJsonRequest(request: Request): Promise<unknown> {
  const maxBytes = 32_000;
  if (Number(request.headers.get("content-length")) > maxBytes) {
    throw new PublicError("Request is too large.", 413);
  }
  if (!request.body) {
    throw new PublicError("Send a valid JSON request body.", 400);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new PublicError("Request is too large.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new PublicError("Send a valid JSON request body.", 400);
  }
}

export function validationError(issues: { path: PropertyKey[]; message: string }[]): Response {
  return Response.json(
    {
      error: "Invalid request",
      details: issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`),
    },
    { status: 400 },
  );
}
