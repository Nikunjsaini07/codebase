import { z } from "zod";

const githubRepositoryUrl = z
  .string()
  .trim()
  .max(250)
  .refine(
    (value) =>
      /^https:\/\/github\.com\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?\/[A-Za-z0-9._-]{1,100}(?:\.git)?$/.test(
        value,
      ) && !/\/\.\.?($|\.git$)/.test(value),
    "Enter a public repository URL in the form https://github.com/owner/repo",
  );

const MessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(4000),
});

export const IngestRequestSchema = z.object({ repoUrl: githubRepositoryUrl }).strict();

export const SummarizeRequestSchema = z.object({ repoUrl: githubRepositoryUrl }).strict();

export const ChatRequestSchema = z
  .object({
    repoUrl: githubRepositoryUrl,
    message: z.string().trim().min(1, "Message is required").max(2000),
    conversationHistory: z.array(MessageSchema).max(12).optional(),
  })
  .strict();
