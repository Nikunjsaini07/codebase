"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ConfigurationDashboard from "@/components/ConfigurationDashboard";
import ProcessingState from "@/components/ProcessingState";
import IntelligenceHub from "@/components/IntelligenceHub";
import type { RepositoryMap, RepositoryMetadata } from "@/lib/types";

type View = "home" | "processing" | "ready";
type Phase = "ingesting" | "summarizing";

async function postJson<T>(path: string, body: object): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success === false) {
    throw new Error(
      payload?.error || payload?.message || `Request failed (${response.status})`,
    );
  }
  return payload as T;
}

export default function Home() {
  const [view, setView] = useState<View>("home");
  const [repoUrl, setRepoUrl] = useState("");
  const [phase, setPhase] = useState<Phase>("ingesting");
  const [error, setError] = useState<string | null>(null);
  const [metadata, setMetadata] = useState<RepositoryMetadata | null>(null);
  const [repositoryMap, setRepositoryMap] = useState<RepositoryMap | null>(null);
  const requestId = useRef(0);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view]);

  const analyze = useCallback(async (url: string) => {
    const currentRequest = ++requestId.current;
    setRepoUrl(url);
    setMetadata(null);
    setRepositoryMap(null);
    setError(null);
    setPhase("ingesting");
    setView("processing");

    try {
      const ingest = await postJson<{ success: boolean; repositoryMap: RepositoryMap }>("/api/ingest", { repoUrl: url });
      if (requestId.current !== currentRequest) return;
      if (!ingest.repositoryMap?.files?.length) throw new Error("The repository file map could not be read. Please try again.");
      setRepositoryMap(ingest.repositoryMap);

      setPhase("summarizing");
      const result = await postJson<RepositoryMetadata>("/api/summarize", {
        repoUrl: url,
      });
      if (requestId.current !== currentRequest) return;
      if (!result || typeof result.summary !== "string" || !result.stats) {
        throw new Error("The repository summary could not be read. Please try again.");
      }
      setMetadata(result);
      setView("ready");
    } catch (cause) {
      if (requestId.current !== currentRequest) return;
      setError(cause instanceof Error ? cause.message : "Something went wrong. Please try again.");
    }
  }, []);

  const reset = () => {
    requestId.current += 1;
    setView("home");
    setError(null);
    setMetadata(null);
    setRepositoryMap(null);
  };

  if (view === "processing") {
    return (
      <ProcessingState
        repoUrl={repoUrl}
        phase={phase}
        error={error}
        onRetry={() => analyze(repoUrl)}
        onReset={reset}
      />
    );
  }

  if (view === "ready" && metadata && repositoryMap) {
    return <IntelligenceHub repoUrl={repoUrl} metadata={metadata} repositoryMap={repositoryMap} onReset={reset} />;
  }

  return <ConfigurationDashboard onSubmit={analyze} />;
}
