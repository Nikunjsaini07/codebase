"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, MessageCircle, RotateCcw } from "lucide-react";
import ReactMarkdown from "react-markdown";
import RepositoryExplorer from "./RepositoryExplorer";
import type { RepositoryMap } from "@/lib/types";

interface Props { repoUrl: string; repositoryMap: RepositoryMap }
type ChatMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  failed?: boolean;
  retryText?: string;
};

const suggestions = [
  "Where should I start reading?",
  "What are the main data flows?",
];

export default function ChatInterface({ repoUrl, repositoryMap }: Props) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nextId = useRef(0);
  const scrollArea = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (scrollArea.current) scrollArea.current.scrollTop = scrollArea.current.scrollHeight;
  }, [messages]);

  const sendMessage = async (question: string) => {
    const text = question.trim();
    if (!text || isLoading) return;

    const history = messages
      .filter((message) => !message.failed && !message.streaming && message.content.trim())
      .map(({ role, content }) => ({ role, content }));
    const userId = ++nextId.current;
    const answerId = ++nextId.current;
    setMessages((previous) => [
      ...previous,
      { id: userId, role: "user", content: text },
      { id: answerId, role: "assistant", content: "", streaming: true },
    ]);
    setInput("");
    setError(null);
    setIsLoading(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoUrl, message: text, conversationHistory: history }),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.error || payload?.message || "The answer could not be generated.");
      }
      if (!response.body) throw new Error("The response stream was empty.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setMessages((previous) => previous.map((item) => item.id === answerId ? { ...item, content: answer } : item));
      }
      answer += decoder.decode();
      if (!answer.trim()) throw new Error("The model returned an empty answer. Please try again.");
      setMessages((previous) => previous.map((item) => item.id === answerId ? { ...item, content: answer, streaming: false } : item));
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Something went wrong.";
      setError(message);
      setMessages((previous) => previous.map((item) => item.id === answerId ? {
        ...item,
        content: "I couldn't answer that question just now.",
        streaming: false,
        failed: true,
        retryText: text,
      } : item));
    } finally {
      setIsLoading(false);
      inputRef.current?.focus();
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    void sendMessage(input);
  };

  const prepareFileQuestion = (path: string) => {
    setInput(`What does ${path} do in this project?`);
    inputRef.current?.focus();
  };

  return (
    <section className="chat-panel" aria-labelledby="chat-title">
      <div className="panel-heading chat-panel-heading">
        <div className="panel-icon" aria-hidden="true"><MessageCircle size={21} strokeWidth={1.7} /></div>
        <div><p className="panel-kicker">02 / Explore</p><h2 id="chat-title">Trace the codebase</h2></div>
      </div>

      <RepositoryExplorer repoUrl={repoUrl} repositoryMap={repositoryMap} onAskFile={prepareFileQuestion} />

      <div className="question-dock">
        <div className="question-heading"><div><p className="panel-kicker">03 / Ask</p><h3>Need the why behind a file?</h3></div><span>Grounded in source</span></div>
        {messages.length === 0 ? <div className="question-empty">
          <p>Explore the map above, or ask Atlas to connect the pieces.</p>
          <div className="suggestion-list" aria-label="Suggested questions">
            {suggestions.map((suggestion) => <button key={suggestion} type="button" onClick={() => void sendMessage(suggestion)}>{suggestion}<span aria-hidden="true">↗</span></button>)}
          </div>
        </div> : <div className="chat-scroll" ref={scrollArea} role="log" aria-label="Conversation" aria-live="polite" aria-relevant="additions text">
            <div className="message-list">
            {messages.map((message) => (
              <div className={`message message--${message.role}`} key={message.id}>
                <span className="message-label">{message.role === "user" ? "You" : "Atlas"}</span>
                <div className="message-content">
                  {message.streaming && !message.content ? <span className="thinking"><span className="thinking-dot" /> Reading the trail...</span> : message.role === "assistant" ? <div className="response-markdown"><ReactMarkdown>{message.content}</ReactMarkdown></div> : message.content}
                  {message.failed && <button type="button" className="retry-chat" onClick={() => void sendMessage(message.retryText || "")} disabled={isLoading}><RotateCcw size={14} /> Retry question</button>}
                  {message.streaming && !!message.content && <span className="stream-cursor" aria-hidden="true" />}
                </div>
              </div>
            ))}
          </div>
        </div>}

      <form className="chat-composer" onSubmit={submit}>
        {error && <p className="chat-error" role="alert">{error}</p>}
        <div className="composer-row">
          <label className="sr-only" htmlFor="chat-question">Ask a question about the repository</label>
          <textarea
            id="chat-question"
            ref={inputRef}
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Ask something about this repository..."
            rows={2}
            disabled={isLoading}
          />
          <button type="submit" disabled={isLoading || !input.trim()} aria-label="Send question"><ArrowUp size={19} strokeWidth={2} /></button>
        </div>
        <p>Enter to send · Shift + Enter for a new line</p>
      </form>
      </div>
    </section>
  );
}
