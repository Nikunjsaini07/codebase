"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, ExternalLink, FileCode2, Folder, Search } from "lucide-react";
import type { RepositoryMap } from "@/lib/types";

interface Props {
  repoUrl: string;
  repositoryMap: RepositoryMap;
  onAskFile: (path: string) => void;
}

type FileEntry = RepositoryMap["files"][number];
type TreeNode = { name: string; path: string; children: Map<string, TreeNode>; file?: FileEntry };

function buildTree(files: FileEntry[]): TreeNode {
  const root: TreeNode = { name: "", path: "", children: new Map() };
  for (const file of files) {
    let parent = root;
    for (const name of file.path.split("/")) {
      const path = parent.path ? `${parent.path}/${name}` : name;
      let node = parent.children.get(name);
      if (!node) {
        node = { name, path, children: new Map() };
        parent.children.set(name, node);
      }
      parent = node;
    }
    parent.file = file;
  }
  return root;
}

function sortedChildren(node: TreeNode): TreeNode[] {
  return [...node.children.values()].sort((a, b) =>
    Number(Boolean(a.file)) - Number(Boolean(b.file)) || a.name.localeCompare(b.name),
  );
}

function fileCount(node: TreeNode): number {
  return node.file ? 1 : [...node.children.values()].reduce((count, child) => count + fileCount(child), 0);
}

function sourceUrl(repoUrl: string, branch: string, path: string): string {
  return `${repoUrl}/blob/${encodeURIComponent(branch)}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export default function RepositoryExplorer({ repoUrl, repositoryMap, onAskFile }: Props) {
  const [filter, setFilter] = useState("");
  const [selectedPath, setSelectedPath] = useState(() =>
    repositoryMap.files.find((file) => /(^|\/)readme(?:\.[a-z]+)?$/i.test(file.path))?.path || repositoryMap.files[0]?.path || "",
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(
    repositoryMap.files.map((file) => file.path.split("/")[0]).filter((segment) =>
      repositoryMap.files.some((file) => file.path.startsWith(`${segment}/`))),
  ));

  const matchingFiles = useMemo(() => {
    const query = filter.trim().toLowerCase();
    return query ? repositoryMap.files.filter((file) => file.path.toLowerCase().includes(query)) : repositoryMap.files;
  }, [filter, repositoryMap.files]);
  const tree = useMemo(() => buildTree(matchingFiles), [matchingFiles]);
  const selected = repositoryMap.files.find((file) => file.path === selectedPath) || repositoryMap.files[0];
  const directories = new Set(repositoryMap.files.flatMap((file) => {
    const parts = file.path.split("/");
    return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join("/"));
  })).size;

  const toggle = (path: string) => {
    setExpanded((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const renderNode = (node: TreeNode, depth: number): ReactNode => {
    const isDirectory = !node.file;
    const isOpen = Boolean(filter.trim()) || expanded.has(node.path);
    return (
      <li key={node.path}>
        {isDirectory ? (
          <>
            <button type="button" className="tree-row tree-row--folder" style={{ paddingLeft: `${10 + depth * 17}px` }}
              aria-expanded={isOpen} onClick={() => toggle(node.path)}>
              {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <Folder size={15} strokeWidth={1.8} />
              <span className="tree-name">{node.name}</span>
              <small>{fileCount(node)}</small>
            </button>
            {isOpen && <ul>{sortedChildren(node).map((child) => renderNode(child, depth + 1))}</ul>}
          </>
        ) : (
          <button type="button" className={`tree-row tree-row--file${selected?.path === node.path ? " tree-row--selected" : ""}`}
            style={{ paddingLeft: `${28 + depth * 17}px` }} aria-pressed={selected?.path === node.path}
            onClick={() => setSelectedPath(node.path)}>
            <FileCode2 size={14} strokeWidth={1.7} />
            <span className="tree-name">{node.name}</span>
          </button>
        )}
      </li>
    );
  };

  return (
    <div className="repository-explorer">
      <div className="explorer-topline">
        <div><strong>Indexed file map</strong><span>{repositoryMap.files.length} files · {directories} folders</span></div>
        <span className="branch-label">{repositoryMap.branch}</span>
      </div>
      <div className="explorer-grid">
        <div className="tree-pane">
          <label className="tree-search">
            <Search size={15} strokeWidth={1.8} aria-hidden="true" />
            <span className="sr-only">Filter files and folders</span>
            <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter files..." />
          </label>
          <div className="tree-scroll" aria-label="Indexed source files">
            {matchingFiles.length ? <ul className="file-tree">{sortedChildren(tree).map((node) => renderNode(node, 0))}</ul>
              : <p className="tree-empty">No files match “{filter}”. Try a folder or extension.</p>}
          </div>
        </div>
        {selected && <div className="file-inspector">
          <div className="file-inspector-head">
            <span className="file-eyebrow">Selected file</span>
            <h3>{selected.path.split("/").pop()}</h3>
            <p>{selected.path}</p>
          </div>
          <div className="file-facts"><span>{selected.lines.toLocaleString()} lines</span><span>{selected.path.split(".").pop()?.toUpperCase() || "FILE"}</span></div>
          <div className="file-preview-heading">First lines</div>
          <pre className="file-preview"><code>{selected.preview || "No preview available."}</code></pre>
          <div className="file-actions">
            <button type="button" onClick={() => onAskFile(selected.path)}>Ask about this file <span aria-hidden="true">↗</span></button>
            <a href={sourceUrl(repoUrl, repositoryMap.branch, selected.path)} target="_blank" rel="noopener noreferrer">View on GitHub <ExternalLink size={13} /></a>
          </div>
        </div>}
      </div>
      {(repositoryMap.eligibleFiles > repositoryMap.files.length || repositoryMap.treeTruncated) &&
        <p className="explorer-coverage">Showing {repositoryMap.files.length} scanned files{repositoryMap.eligibleFiles > repositoryMap.files.length ? ` from ${repositoryMap.eligibleFiles} readable files` : ""}{repositoryMap.treeTruncated ? "; GitHub truncated the full tree" : ""}.</p>}
    </div>
  );
}
