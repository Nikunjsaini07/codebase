"use client";

import { ArrowLeft, ExternalLink, Map } from "lucide-react";
import ProjectSummaryCard from "./ProjectSummaryCard";
import ChatInterface from "./ChatInterface";
import type { RepositoryMap, RepositoryMetadata } from "@/lib/types";

interface Props {
  repoUrl: string;
  metadata: RepositoryMetadata;
  repositoryMap: RepositoryMap;
  onReset: () => void;
}

export default function IntelligenceHub({ repoUrl, metadata, repositoryMap, onReset }: Props) {
  const repoName = repoUrl.replace("https://github.com/", "");

  return (
    <div className="workspace-shell">
      <header className="site-header wrap">
        <button type="button" className="brand brand-button" onClick={onReset} aria-label="Back to Codebase Atlas home">
          <span className="brand-mark" aria-hidden="true"><Map size={20} strokeWidth={1.8} /></span>
          <span>codebase<span className="brand-light"> atlas</span></span>
        </button>
        <button type="button" className="header-link header-link--button" onClick={onReset}><ArrowLeft size={15} /> New repository</button>
      </header>

      <main className="workspace-main wrap">
        <div className="workspace-intro">
          <div>
            <p className="eyebrow"><span className="eyebrow-rule" /> Repository field notes</p>
            <h1>The lay of the land.</h1>
            <p>Start with the big picture, then follow your questions deeper.</p>
          </div>
          <a className="repo-external" href={repoUrl} target="_blank" rel="noopener noreferrer" aria-label={`Open ${repoName} on GitHub`}>
            <span>{repoName}</span><ExternalLink size={15} />
          </a>
        </div>

        <div className="workspace-grid">
          <ProjectSummaryCard repoUrl={repoUrl} metadata={metadata} repositoryMap={repositoryMap} />
          <ChatInterface repoUrl={repoUrl} repositoryMap={repositoryMap} />
        </div>

        <p className="workspace-caveat">Answers use selected source files. Confirm important details in the repository.</p>
      </main>
    </div>
  );
}
