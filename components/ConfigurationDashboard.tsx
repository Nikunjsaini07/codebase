"use client";

import { useState } from "react";
import { ArrowRight, Github, Map, Search, MessageCircle, ExternalLink } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

interface Props {
  onSubmit: (repoUrl: string) => void;
}

function normalizeGitHubUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    const parts = url.pathname.replace(/\/$/, "").split("/").filter(Boolean);
    if (
      url.protocol !== "https:" ||
      url.hostname.toLowerCase() !== "github.com" ||
      parts.length !== 2 ||
      !/^[\w-]+$/.test(parts[0]) ||
      !/^[\w.-]+$/.test(parts[1])
    ) return null;
    return `https://github.com/${parts[0]}/${parts[1].replace(/\.git$/i, "")}`;
  } catch {
    return null;
  }
}

export default function ConfigurationDashboard({ onSubmit }: Props) {
  const [value, setValue] = useState("");
  const [touched, setTouched] = useState(false);
  const normalized = normalizeGitHubUrl(value);
  const invalid = touched && !!value.trim() && !normalized;

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (normalized) onSubmit(normalized);
  };

  return (
    <div className="site-shell">
      <header className="site-header wrap">
        <Link className="brand" href="/" aria-label="Codebase Atlas home">
          <span className="brand-mark" aria-hidden="true"><Map size={20} strokeWidth={1.8} /></span>
          <span>codebase<span className="brand-light"> atlas</span></span>
        </Link>
        <a className="header-link" href="#how-it-works">How it works <ArrowRight size={15} /></a>
      </header>

      <main>
        <section className="hero wrap" aria-labelledby="hero-title">
          <div className="hero-copy">
            <p className="eyebrow"><span className="eyebrow-rule" /> A clearer view of your code</p>
            <h1 id="hero-title">Find your way through <em>any codebase.</em></h1>
            <p className="hero-description">
              Turn a public GitHub repository into a map you can actually use. Get the lay of the land, then ask questions in plain English.
            </p>

            <form className="repo-form" onSubmit={submit} noValidate>
              <label htmlFor="repo-url">Public GitHub repository</label>
              <div className={`repo-input-row${invalid ? " repo-input-row--invalid" : ""}`}>
                <Github size={20} aria-hidden="true" />
                <input
                  id="repo-url"
                  type="url"
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  onBlur={() => setTouched(true)}
                  placeholder="https://github.com/owner/repository"
                  autoComplete="url"
                  autoCapitalize="off"
                  spellCheck={false}
                  aria-invalid={invalid}
                  aria-describedby={invalid ? "repo-error" : "repo-hint"}
                />
                <button type="submit" disabled={!normalized} aria-label="Explore repository">
                  <span>Explore repo</span><ArrowRight size={18} aria-hidden="true" />
                </button>
              </div>
              {invalid ? (
                <p id="repo-error" className="form-message form-message--error" role="alert">
                  Enter a public repository URL, such as github.com/owner/repository.
                </p>
              ) : (
                <p id="repo-hint" className="form-message">Public repos only. No sign in or personal access token needed.</p>
              )}
            </form>

            <button
              type="button"
              className="example-link"
              onClick={() => { setValue("https://github.com/octocat/Hello-World"); setTouched(false); }}
            >
              Try a small example <span>octocat / Hello-World</span> <ExternalLink size={13} aria-hidden="true" />
            </button>
          </div>

          <div className="hero-visual" aria-hidden="true">
            <div className="visual-label visual-label--top">01 / REPOSITORY TERRAIN</div>
            <Image src="/repository-ridge.svg" width={880} height={720} alt="" priority />
            <div className="visual-label visual-label--bottom">FOLLOW THE THREAD · FIND THE ANSWER</div>
          </div>
        </section>

        <section id="how-it-works" className="method-section">
          <div className="wrap method-wrap">
            <div className="method-heading">
              <p className="eyebrow eyebrow--light">The route</p>
              <h2>From unfamiliar<br />to understood.</h2>
            </div>
            <div className="method-steps">
              <div className="method-step"><span>01</span><Search size={23} strokeWidth={1.5} /><h3>Point to a repo</h3><p>Paste a public GitHub URL. Atlas reads the source and prepares it for exploration.</p></div>
              <div className="method-step"><span>02</span><Map size={23} strokeWidth={1.5} /><h3>See the landscape</h3><p>Browse a file map, trace a reading route, and see where the code lives.</p></div>
              <div className="method-step"><span>03</span><MessageCircle size={23} strokeWidth={1.5} /><h3>Ask your way around</h3><p>Explore architecture, trace a feature, or find the right file to read first.</p></div>
            </div>
          </div>
        </section>
      </main>

      <footer className="site-footer wrap"><span>Codebase Atlas</span><span>Make sense of the source.</span></footer>
    </div>
  );
}
