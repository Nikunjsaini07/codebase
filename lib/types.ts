/** Public repository overview returned by /api/summarize. */
export interface RepositoryMetadata {
  summary: string;
  techStack: string[];
  patterns: string[];
  stats: {
    files: number;
    lines: string;
    languages: number;
  };
}

/** Bounded, public source map returned by /api/ingest. */
export interface RepositoryMap {
  branch: string;
  eligibleFiles: number;
  treeTruncated: boolean;
  files: Array<{
    path: string;
    lines: number;
    preview: string;
  }>;
}
