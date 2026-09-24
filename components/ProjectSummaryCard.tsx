import { BookOpen, Compass, FileCode2, FolderTree, GitBranch } from "lucide-react";
import type { RepositoryMap, RepositoryMetadata } from "@/lib/types";

interface Props {
  repoUrl: string;
  metadata: RepositoryMetadata;
  repositoryMap: RepositoryMap;
}

function sourceUrl(repoUrl: string, branch: string, path: string): string {
  return `${repoUrl}/blob/${encodeURIComponent(branch)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export default function ProjectSummaryCard({ repoUrl, metadata, repositoryMap }: Props) {
  const files = repositoryMap.files;
  const folderCounts = new Map<string, number>();
  for (const file of files) {
    const area = file.path.includes("/") ? file.path.split("/")[0] : "root";
    folderCounts.set(area, (folderCounts.get(area) || 0) + 1);
  }
  const topAreas = [...folderCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4);
  const routeCandidates = [
    { file: files.find((item) => /(^|\/)readme(?:\.[a-z]+)?$/i.test(item.path)), reason: "Purpose & setup" },
    { file: files.find((item) => /(^|\/)(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod)$/i.test(item.path)), reason: "Dependencies" },
    { file: files.find((item) => /(^|\/)(app\/page\.[jt]sx?|src\/(?:main|app|index)\.[jt]sx?|main\.(?:py|go|rs))$/i.test(item.path)), reason: "Entry point" },
    { file: files.find((item) => /(^|\/)(app|pages)\/api\/.*\/route\.[jt]s$/i.test(item.path)), reason: "Request flow" },
  ];
  const seen = new Set<string>();
  const readingRoute = routeCandidates.filter((item): item is { file: RepositoryMap["files"][number]; reason: string } => {
    if (!item.file || seen.has(item.file.path)) return false;
    seen.add(item.file.path);
    return true;
  }).slice(0, 4);

  return (
    <section className="overview-card" aria-labelledby="overview-title">
      <div className="panel-heading">
        <div className="panel-icon" aria-hidden="true"><Compass size={22} strokeWidth={1.6} /></div>
        <div><p className="panel-kicker">01 / Overview</p><h2 id="overview-title">About this repository</h2></div>
      </div>

      <p className="overview-summary">{metadata.summary || "A summary was not available for this repository."}</p>

      <div className="overview-stats" aria-label="Repository statistics">
        <div><strong>{metadata.stats?.files ?? "—"}</strong><span>Files indexed</span></div>
        <div><strong>{metadata.stats?.lines ?? "—"}</strong><span>Lines scanned</span></div>
        <div><strong>{metadata.stats?.languages ?? "—"}</strong><span>Languages</span></div>
      </div>

      <div className="overview-details">
        <div className="detail-group">
          <h3><FileCode2 size={16} strokeWidth={1.7} /> Tools & languages</h3>
          {metadata.techStack?.length ? <div className="tag-list">{metadata.techStack.map((item) => <span className="info-tag" key={item}>{item}</span>)}</div> : <p className="detail-empty">None identified from the indexed files.</p>}
        </div>
        <div className="detail-group">
          <h3><FolderTree size={16} strokeWidth={1.7} /> Where the files live</h3>
          <div className="folder-breakdown">
            {topAreas.map(([name, count]) => <div className="folder-breakdown-row" key={name}>
              <span>{name === "root" ? "Root files" : `${name}/`}</span><span className="folder-bar"><i style={{ width: `${Math.max(8, count / files.length * 100)}%` }} /></span><strong>{count}</strong>
            </div>)}
          </div>
        </div>
        <div className="detail-group">
          <h3><BookOpen size={16} strokeWidth={1.7} /> A reading route</h3>
          {readingRoute.length ? <ol className="reading-route">{readingRoute.map(({ file, reason }) =>
            <li key={file.path}><a href={sourceUrl(repoUrl, repositoryMap.branch, file.path)} target="_blank" rel="noopener noreferrer"><span>{file.path}</span><small>{reason}</small></a></li>,
          )}</ol> : <p className="detail-empty">Open a file in the map to choose where to begin.</p>}
        </div>
      </div>
      <div className="overview-coverage"><GitBranch size={14} strokeWidth={1.7} /><span><strong>{repositoryMap.branch}</strong> · {files.length} of {repositoryMap.eligibleFiles} readable files scanned{repositoryMap.treeTruncated ? " · GitHub tree truncated" : ""}</span></div>
    </section>
  );
}
