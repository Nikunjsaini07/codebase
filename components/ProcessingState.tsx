"use client";

import { ArrowLeft, ArrowRight, Check, LoaderCircle, Map } from "lucide-react";
import Image from "next/image";

interface Props {
  repoUrl: string;
  phase: "ingesting" | "summarizing";
  error: string | null;
  onRetry: () => void;
  onReset: () => void;
}

export default function ProcessingState({ repoUrl, phase, error, onRetry, onReset }: Props) {
  const repo = repoUrl.replace("https://github.com/", "");

  return (
    <div className="workspace-shell">
      <header className="site-header wrap">
        <button type="button" className="brand brand-button" onClick={onReset} aria-label="Back to Codebase Atlas home">
          <span className="brand-mark" aria-hidden="true"><Map size={20} strokeWidth={1.8} /></span>
          <span>codebase<span className="brand-light"> atlas</span></span>
        </button>
      </header>

      <main className="processing-main wrap">
        <div className="processing-panel" aria-live="polite">
          <p className="eyebrow">Repository expedition</p>
          <h1>{error ? "We lost the trail." : "Mapping the terrain."}</h1>
          <p className="processing-intro">
            {error ? "The repository could not be analyzed. Check the details below and try again." : "Atlas is reading the source and drawing a useful map of the project."}
          </p>
          <div className="processing-repo"><span>EXPLORING</span><strong>{repo}</strong></div>

          {error ? (
            <div className="process-error" role="alert">
              <p>{error}</p>
              <div className="process-actions">
                <button type="button" className="action-button" onClick={onRetry}>Try again <ArrowRight size={17} /></button>
                <button type="button" className="text-button" onClick={onReset}><ArrowLeft size={16} /> Choose another repo</button>
              </div>
            </div>
          ) : (
            <div className="process-steps" role="status">
              <div className={`process-step ${phase === "ingesting" ? "process-step--current" : "process-step--done"}`}><span className="step-icon">{phase === "ingesting" ? <LoaderCircle size={18} className="spin" /> : <Check size={17} />}</span><div><strong>Connecting and reading the files</strong><small>Checking access and indexing the source</small></div></div>
              <div className={`process-step ${phase === "summarizing" ? "process-step--current" : ""}`}><span className="step-icon">{phase === "summarizing" ? <LoaderCircle size={18} className="spin" /> : "02"}</span><div><strong>Drawing the overview</strong><small>Identifying structure, tools, and patterns</small></div></div>
            </div>
          )}
          {!error && <p className="process-note">Larger repositories can take a few minutes.</p>}
        </div>
        <Image className="processing-art" src="/repository-ridge.svg" width={880} height={720} alt="" aria-hidden="true" />
      </main>
    </div>
  );
}
