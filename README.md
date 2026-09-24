# Codebase Atlas

Codebase Atlas turns a **public GitHub repository** into a browsable file map and a source-grounded question-answering workspace. Enter a repository URL, inspect its files, read a quick overview, and ask how the code works. Visitors never need to provide a GitHub access token.

This project adapts the idea of [nancy-kataria/codebase-intelligence](https://github.com/nancy-kataria/codebase-intelligence). The current app uses Groq for generated answers, Hugging Face for optional embeddings, and Pinecone for optional semantic search. It does not require an OpenAI account.

For the detailed architecture and a teacher-facing explanation of the RAG pipeline, see [Codebase Atlas Technical Explanation](docs/Codebase_Atlas_Technical_Explanation.docx).

## Run locally

**Requirements:** Node.js 20.9 or newer and npm. The app also needs network access to public GitHub repositories.

```powershell
npm install
Copy-Item .env.example .env.local
npm run dev
```

Open <http://localhost:3000>. Paste a public repository URL such as `https://github.com/nancy-kataria/codebase-intelligence`.

The app works without API keys: it can fetch public code, show the file tree, detect basic project structure, and return local source matches. Add the optional services below for generated answers and semantic retrieval, then restart the server.

To use the same port as the local demo:

```powershell
npm run dev -- -p 3100
```

For a production build:

```powershell
npm run build
npm run start -- -p 3100
```

## Environment variables

Copy `.env.example` to `.env.local` and fill in only the services you want. `.env.local` is ignored by Git. Keep all keys server-side and never prefix them with `NEXT_PUBLIC_`.

| Variable | Purpose | Required? |
| --- | --- | --- |
| `GITHUB_TOKEN` | Raises GitHub API limits for public repository reads. The browser does not ask visitors for a token. | No |
| `GROQ_API_KEY` | Enables AI-written overview and chat answers. | No |
| `GROQ_MODEL` | Groq chat model. The example uses `openai/gpt-oss-20b`; change it to a model available to your Groq account. | No |
| `HF_TOKEN` | Calls the Hugging Face embedding endpoint. | Only for semantic search |
| `HF_EMBEDDING_MODEL` | Defaults to `BAAI/bge-large-en-v1.5`, which produces 1024-dimensional vectors. | Only for semantic search |
| `PINECONE_API_KEY` | Allows vector upsert and query. | Only for semantic search |
| `PINECONE_INDEX_NAME` | Name of an existing **1024-dimensional** Pinecone index. | Only for semantic search |

Set the Hugging Face and Pinecone values together to enable semantic retrieval. If embedding or indexing fails, the app continues with local lexical retrieval. A Groq key alone is enough to generate answers from locally retrieved code excerpts.

## What happens after a URL is entered

1. `POST /api/ingest` validates the URL, checks that the repository is public, reads a bounded sample from its default branch, and returns file paths and previews. It also attempts semantic indexing when configured.
2. `POST /api/summarize` calculates file counts, line counts, languages, stack clues, and a local overview. Groq may replace the overview paragraph with a generated one.
3. The workspace shows the folder tree, file preview, source links, and reading route. These are built directly from the scanned files.
4. `POST /api/chat` routes straightforward questions, such as storage, reading order, and structure, through source-based logic. Open-ended questions retrieve relevant excerpts and send them to Groq when available. A data-flow question gets ordered steps linked to scanned source ranges.

### Where RAG happens

**Retrieval-augmented generation (RAG)** means the app retrieves relevant source text for a question and gives that text to a generation model as context. In this project:

- Source files are split into overlapping chunks of up to 72 lines, starting every 62 lines.
- Local lexical ranking searches the scanned chunks. When configured, Hugging Face embeds up to 48 chunks and Pinecone stores their vectors for semantic search.
- For an open-ended chat question, the app gathers lexical context and available semantic matches, then asks Groq to answer from those excerpts.
- If Groq is unavailable, the app returns source matches directly. That is retrieval, without generation.

The file tree, counts, reading order, and deterministic storage detection are **not** LLM-generated answers. Pinecone is the vector database for optional semantic search; the fetched repository snapshot and index-ready status are also cached in the running server process. There is no application relational database in this codebase.

## Project map

| Path | Responsibility |
| --- | --- |
| `app/page.tsx` | Coordinates ingest, summary, and ready screens. |
| `components/RepositoryExplorer.tsx` | Searchable folder tree and file preview. |
| `components/ChatInterface.tsx` | Question input and rendered answers. |
| `app/api/ingest/route.ts` | Repository loading and optional indexing. |
| `app/api/summarize/route.ts` | Local metrics and optional Groq overview. |
| `app/api/chat/route.ts` | Question routing and answer response. |
| `lib/server/github.ts` | Public GitHub validation, file sampling, and snapshot cache. |
| `lib/server/analysis.ts` | Chunking, lexical ranking, structure analysis, and local answers. |
| `lib/server/semantic.ts` | Hugging Face embeddings and Pinecone indexing/querying. |
| `lib/server/groq.ts` | Generated summaries, chat, and data-flow answers. |
| `lib/server/storage.ts` | Deterministic database and storage detection. |

## Limits and security

- Only public repositories are accepted. The server rechecks visibility before serving cached files.
- A scan selects up to 72 readable text files, with a 45 KB per-file limit and a 1.2 MB total selection limit. Large repositories may be sampled, so answers cannot guarantee full coverage.
- Semantic indexing covers at most 48 chunks. Other scanned chunks remain available to local lexical search.
- GitHub source snippets may be sent to Groq and, when semantic search is enabled, to Hugging Face; vectors are sent to Pinecone. Use only public repositories you are comfortable processing with these services.
- The repository snapshot cache lasts about 10 minutes in a server process. Pinecone holds vectors externally, while the process keeps the current indexing state in memory. Restarting the server may require a fresh ingest before semantic search is available.
- Generated answers can still be wrong. Follow the linked file and line ranges before relying on an answer.

## Checks

```powershell
npm run lint
npm run build
```
