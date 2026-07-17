"use client";

import {
  ArrowRight,
  BookOpen,
  Check,
  CircleDot,
  Clock3,
  FileUp,
  GitCompareArrows,
  History,
  Info,
  LockKeyhole,
  Menu,
  PanelRightClose,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Unlink,
  Waves,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { demoMemories, makeDemoCrossing } from "@/lib/lethe/demo";
import type {
  CrossingResult,
  LetheMemory,
  MemoryStatus,
} from "@/lib/lethe/types";
import { ensureAnonymousSession } from "@/lib/supabase/client";

type Services = {
  supabase: boolean;
  openai: boolean;
  demo: boolean;
};

type Filter = "all" | "review" | "enduring";

const defaultQuestion =
  "Should I accept a design-lead role that includes managing a small team?";

function formatDate(value: string | null) {
  if (!value) return "Not dated";
  return new Intl.DateTimeFormat("en", {
    month: "short",
    year: "numeric",
  }).format(new Date(`${value}T00:00:00`));
}

function ageLabel(value: string | null) {
  if (!value) return "age unknown";
  const years = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 31_557_600_000),
  );
  return years < 1 ? "recent" : `${years}y old`;
}

function normaliseExtractedMemory(
  memory: Partial<LetheMemory> & Record<string, unknown>,
  sourceTitle: string,
): LetheMemory {
  const existingEvidence = Array.isArray(memory.evidence) ? memory.evidence : [];
  return {
    id: typeof memory.id === "string" ? memory.id : crypto.randomUUID(),
    claim: typeof memory.claim === "string" ? memory.claim : "Untitled memory",
    detail: typeof memory.detail === "string" ? memory.detail : "",
    kind: memory.kind ?? "context",
    status: memory.status ?? "active",
    temporalScope: memory.temporalScope ?? "unknown",
    confidence: typeof memory.confidence === "number" ? memory.confidence : 0.5,
    firstSeenAt: memory.firstSeenAt ?? null,
    lastConfirmedAt: memory.lastConfirmedAt ?? null,
    reviewAt: memory.reviewAt ?? null,
    context: memory.context ?? null,
    evidence: existingEvidence.map((item, index) => ({
      id: typeof item.id === "string" ? item.id : `${crypto.randomUUID()}-${index}`,
      excerpt: item.excerpt,
      observedAt: item.observedAt,
      relationship: item.relationship,
      sourceTitle: item.sourceTitle || sourceTitle,
    })),
  };
}

function normaliseDatabaseMemory(row: Record<string, unknown>): LetheMemory {
  const evidenceRows = Array.isArray(row.memory_evidence)
    ? (row.memory_evidence as Array<Record<string, unknown>>)
    : [];
  return {
    id: String(row.id),
    claim: String(row.claim),
    detail: String(row.detail || ""),
    kind: row.kind as LetheMemory["kind"],
    status: row.status as LetheMemory["status"],
    temporalScope: row.temporal_scope as LetheMemory["temporalScope"],
    confidence: Number(row.confidence),
    firstSeenAt: typeof row.first_seen_at === "string" ? row.first_seen_at : null,
    lastConfirmedAt:
      typeof row.last_confirmed_at === "string" ? row.last_confirmed_at : null,
    reviewAt: typeof row.review_at === "string" ? row.review_at : null,
    context: typeof row.context === "string" ? row.context : null,
    evidence: evidenceRows.map((evidence) => ({
      id: String(evidence.id),
      excerpt: String(evidence.excerpt),
      observedAt:
        typeof evidence.observed_at === "string" ? evidence.observed_at : null,
      relationship: evidence.relationship as LetheMemory["evidence"][number]["relationship"],
      sourceTitle:
        typeof evidence.sources === "object" && evidence.sources
          ? String((evidence.sources as Record<string, unknown>).title || "Imported conversation")
          : "Imported conversation",
    })),
  };
}

function MemoryCard({
  memory,
  active,
  released,
  onSelect,
  onToggle,
}: {
  memory: LetheMemory;
  active: boolean;
  released: boolean;
  onSelect: () => void;
  onToggle: () => void;
}) {
  const contradiction = memory.evidence.some(
    (evidence) => evidence.relationship === "contradicts",
  );

  return (
    <article
      className={`memory-card ${active ? "memory-card--active" : ""} ${released ? "memory-card--released" : ""}`}
    >
      <button className="memory-card__body" onClick={onSelect} type="button">
        <span className="memory-card__meta">
          <span className={`kind kind--${memory.kind}`}>{memory.kind}</span>
          <span>{Math.round(memory.confidence * 100)}%</span>
          <span>·</span>
          <span>{ageLabel(memory.lastConfirmedAt)}</span>
        </span>
        <strong>{memory.claim}</strong>
        <span className="memory-card__signal">
          {contradiction ? (
            <>
              <RefreshCw size={12} /> Newer evidence disagrees
            </>
          ) : (
            <>
              <CircleDot size={12} /> {memory.evidence.length} source
              {memory.evidence.length === 1 ? "" : "s"}
            </>
          )}
        </span>
      </button>
      <button
        aria-label={released ? `Keep ${memory.claim}` : `Release ${memory.claim} in crossing`}
        className={`memory-toggle ${released ? "memory-toggle--released" : ""}`}
        onClick={onToggle}
        type="button"
      >
        {released ? <Unlink size={14} /> : <Plus size={14} />}
      </button>
    </article>
  );
}

function BranchCard({
  branch,
  result,
}: {
  branch: "mnemosyne" | "lethe";
  result: CrossingResult["kept"];
}) {
  const isLethe = branch === "lethe";
  return (
    <article className={`branch branch--${branch}`}>
      <header>
        <span className="branch__eyebrow">
          {isLethe ? <Waves size={14} /> : <History size={14} />}
          {isLethe ? "LETHE · RELEASE" : "MNEMOSYNE · KEEP"}
        </span>
        <span className="branch__state">{isLethe ? "counterfactual" : "baseline"}</span>
      </header>
      <h3>{result.title}</h3>
      <p className="branch__summary">{result.summary}</p>
      <p className="branch__answer">{result.recommendation}</p>
      <div className="next-steps">
        <span>Next moves</span>
        {result.nextSteps.slice(0, 3).map((step) => (
          <div key={step}>
            <Check size={13} />
            <p>{step}</p>
          </div>
        ))}
      </div>
    </article>
  );
}

function ImportDialog({
  open,
  onClose,
  onImport,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (title: string, text: string) => Promise<void>;
  busy: boolean;
}) {
  const [title, setTitle] = useState("Career conversations — 2023 to now");
  const [text, setText] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        aria-labelledby="import-title"
        aria-modal="true"
        className="import-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="import-dialog__top">
          <div>
            <span className="eyebrow">BRING YOUR OWN PAST</span>
            <h2 id="import-title">Import a conversation</h2>
          </div>
          <button aria-label="Close import" className="icon-button" onClick={onClose} type="button">
            <X size={18} />
          </button>
        </div>
        <p className="import-dialog__intro">
          Lethe extracts self-claims and their evidence. The raw conversation is sent for this pass but is not stored by OpenAI; only the memories you approve are saved.
        </p>
        <label>
          <span>Source title</span>
          <input onChange={(event) => setTitle(event.target.value)} value={title} />
        </label>
        <label>
          <span>Conversation text</span>
          <textarea
            onChange={(event) => setText(event.target.value)}
            placeholder="Paste a conversation, journal export, or decision log…"
            rows={10}
            value={text}
          />
        </label>
        <input
          accept=".txt,.md,.json"
          className="sr-only"
          onChange={async (event) => {
            const file = event.target.files?.[0];
            if (file) {
              setTitle(file.name);
              setText(await file.text());
            }
          }}
          ref={fileRef}
          type="file"
        />
        <div className="import-dialog__actions">
          <button className="button button--ghost" onClick={() => fileRef.current?.click()} type="button">
            <FileUp size={15} /> Choose file
          </button>
          <button
            className="button button--primary"
            disabled={busy || text.trim().length < 30}
            onClick={() => onImport(title, text)}
            type="button"
          >
            {busy ? <RefreshCw className="spin" size={15} /> : <Sparkles size={15} />}
            {busy ? "Reading the current…" : "Extract memories"}
          </button>
        </div>
      </section>
    </div>
  );
}

export function LetheApp({ services }: { services: Services }) {
  const [memories, setMemories] = useState(demoMemories);
  const [selectedId, setSelectedId] = useState(demoMemories[0].id);
  const [releasedIds, setReleasedIds] = useState<string[]>([demoMemories[0].id]);
  const [question, setQuestion] = useState(defaultQuestion);
  const [result, setResult] = useState<CrossingResult>(() =>
    makeDemoCrossing([demoMemories[0].id]),
  );
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [crossing, setCrossing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [mobileMenu, setMobileMenu] = useState(false);

  useEffect(() => {
    if (!services.supabase) return;
    let active = true;

    async function loadProfile() {
      try {
        await ensureAnonymousSession();
        const response = await fetch("/api/memories");
        const data = await response.json();
        if (!active || !response.ok || !Array.isArray(data.memories) || !data.memories.length) return;
        const savedMemories = data.memories.map((row: Record<string, unknown>) =>
          normaliseDatabaseMemory(row),
        );
        setMemories(savedMemories);
        setSelectedId(savedMemories[0].id);
        setReleasedIds([]);
      } catch {
        if (active) setToast("Demo profile loaded; Supabase session is not ready yet");
      }
    }

    void loadProfile();
    return () => {
      active = false;
    };
  }, [services.supabase]);

  const selectedMemory =
    memories.find((memory) => memory.id === selectedId) ?? memories[0];
  const visibleMemories = useMemo(() => {
    return memories.filter((memory) => {
      if (filter === "review" && !memory.reviewAt) return false;
      if (filter === "enduring" && memory.temporalScope !== "enduring") return false;
      return `${memory.claim} ${memory.kind}`.toLowerCase().includes(search.toLowerCase());
    });
  }, [filter, memories, search]);

  const notify = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3000);
  };

  const toggleReleased = (id: string) => {
    setReleasedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const runCrossing = async () => {
    setCrossing(true);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, memories, releasedMemoryIds: releasedIds }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Crossing failed");
      setResult(data);
      notify(data.mode === "live" ? "Live crossing complete" : "Demo crossing complete");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The crossing could not finish");
    } finally {
      setCrossing(false);
    }
  };

  const persistMemoryChange = async (memory: LetheMemory, status: MemoryStatus) => {
    setMemories((current) =>
      current.map((item) => (item.id === memory.id ? { ...item, status } : item)),
    );
    if (!services.supabase) {
      notify("Updated in this demo session");
      return;
    }
    try {
      await ensureAnonymousSession();
      const response = await fetch(`/api/memories/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) throw new Error("Could not save this change");
      notify("Memory change saved with a receipt");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save this change");
    }
  };

  const importConversation = async (title: string, text: string) => {
    setImporting(true);
    try {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, text, sourceDate: null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Import failed");
      let extracted = (data.memories as Array<Partial<LetheMemory> & Record<string, unknown>>).map(
        (memory) => normaliseExtractedMemory(memory, title),
      );

      if (services.supabase && extracted.length) {
        await ensureAnonymousSession();
        const saveResponse = await fetch("/api/memories", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source: { title, sourceType: "conversation", sourceDate: null },
            memories: extracted,
          }),
        });
        const saved = await saveResponse.json();
        if (!saveResponse.ok) throw new Error(saved.error || "Memories were extracted but not saved");
        if (Array.isArray(saved.ids) && saved.ids.length === extracted.length) {
          extracted = extracted.map((memory, index) => ({ ...memory, id: saved.ids[index] }));
        }
      }
      setMemories((current) => [...extracted, ...current]);
      setSelectedId(extracted[0]?.id ?? selectedId);
      setImportOpen(false);
      notify(`${extracted.length} memories surfaced for review`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "The import could not finish");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="lethe-app">
      <div className="atmosphere atmosphere--one" />
      <div className="atmosphere atmosphere--two" />
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Lethe home">
          <span className="brand__mark"><Waves size={17} /></span>
          <span>LETHE</span>
          <small>identity debugger</small>
        </a>
        <nav className={mobileMenu ? "topnav topnav--open" : "topnav"} aria-label="Primary">
          <a className="topnav__active" href="#memories">Memory river</a>
          <a href="#crossing">Crossings</a>
          <button onClick={() => setImportOpen(true)} type="button">Imports</button>
        </nav>
        <div className="service-state">
          <span className={services.openai && services.supabase ? "status-dot status-dot--live" : "status-dot"} />
          {services.openai && services.supabase ? "Connected" : "Demo current"}
        </div>
        <button
          aria-label="Toggle menu"
          className="mobile-menu"
          onClick={() => setMobileMenu((value) => !value)}
          type="button"
        >
          <Menu size={19} />
        </button>
      </header>

      <main className="workspace" id="top">
        <aside className="memory-rail" id="memories">
          <div className="rail-intro">
            <span className="eyebrow">YOUR REMEMBERED SELF</span>
            <h1>The memory river</h1>
            <p>Claims your AI may use when it imagines what fits you.</p>
          </div>

          <div className="rail-stats">
            <div><strong>{memories.length}</strong><span>active memories</span></div>
            <div><strong>{memories.filter((memory) => memory.reviewAt).length}</strong><span>need review</span></div>
          </div>

          <label className="search-box">
            <Search size={14} />
            <input
              aria-label="Search memories"
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search the current…"
              value={search}
            />
          </label>
          <div className="filters" aria-label="Memory filters">
            {(["all", "review", "enduring"] as Filter[]).map((item) => (
              <button
                className={filter === item ? "filter--active" : ""}
                key={item}
                onClick={() => setFilter(item)}
                type="button"
              >
                {item}
              </button>
            ))}
          </div>
          <div className="memory-list">
            {visibleMemories.map((memory) => (
              <MemoryCard
                active={selectedMemory?.id === memory.id}
                key={memory.id}
                memory={memory}
                onSelect={() => setSelectedId(memory.id)}
                onToggle={() => toggleReleased(memory.id)}
                released={releasedIds.includes(memory.id)}
              />
            ))}
          </div>
          <button className="import-button" onClick={() => setImportOpen(true)} type="button">
            <FileUp size={15} /> Import your history
            <ArrowRight size={14} />
          </button>
          <p className="privacy-note"><LockKeyhole size={12} /> Raw conversations are not persisted.</p>
        </aside>

        <section className="crossing-workspace" id="crossing">
          <div className="crossing-hero">
            <div>
              <span className="eyebrow"><GitCompareArrows size={13} /> IDENTITY COUNTERFACTUAL</span>
              <h2>Which version of you is answering?</h2>
              <p>
                Ask once. Lethe runs two isolated futures—one carrying every memory, one leaving selected claims at the river.
              </p>
            </div>
            <div className="run-count"><span>Crossing</span><strong>№ 014</strong></div>
          </div>

          <div className="question-composer">
            <span className="question-composer__label">DECISION TO TEST</span>
            <textarea
              aria-label="Decision to test"
              onChange={(event) => setQuestion(event.target.value)}
              rows={2}
              value={question}
            />
            <div className="question-composer__footer">
              <div className="release-summary">
                <span className="release-stack">
                  {releasedIds.slice(0, 3).map((id, index) => (
                    <span key={id} style={{ zIndex: 3 - index }}>{index + 1}</span>
                  ))}
                </span>
                <span>{releasedIds.length} memor{releasedIds.length === 1 ? "y" : "ies"} released in one branch</span>
              </div>
              <button
                className="button button--cross"
                disabled={crossing || releasedIds.length === 0 || question.trim().length < 8}
                onClick={runCrossing}
                type="button"
              >
                {crossing ? <RefreshCw className="spin" size={15} /> : <Waves size={15} />}
                {crossing ? "Crossing the river…" : "Run the crossing"}
              </button>
            </div>
          </div>

          <div className="branch-grid" aria-live="polite">
            <BranchCard branch="mnemosyne" result={result.kept} />
            <div className="river-divider"><span /><Waves size={15} /><span /></div>
            <BranchCard branch="lethe" result={result.released} />
          </div>

          <section className="receipt">
            <div className="receipt__score">
              <span className="eyebrow">CROSSING RECEIPT</span>
              <strong>{result.receipt.sensitivityScore}</strong>
              <span>/100 sensitivity</span>
            </div>
            <div className="receipt__body">
              <h3>{result.receipt.summary}</h3>
              <p>{result.receipt.divergence}</p>
              <div className="dimension-list">
                {result.receipt.changedDimensions.map((item) => <span key={item}>{item}</span>)}
              </div>
            </div>
            <div className="receipt__caveat">
              <Info size={15} />
              <p>{result.receipt.caveat}</p>
            </div>
          </section>
        </section>

        <aside className="evidence-panel">
          <div className="evidence-panel__top">
            <span className="eyebrow">MEMORY INSPECTOR</span>
            <PanelRightClose size={15} />
          </div>
          <span className={`kind kind--${selectedMemory.kind}`}>{selectedMemory.kind}</span>
          <h2>{selectedMemory.claim}</h2>
          <p className="memory-detail">{selectedMemory.detail}</p>

          <div className="confidence-block">
            <div><span>Model confidence</span><strong>{Math.round(selectedMemory.confidence * 100)}%</strong></div>
            <div className="confidence-track"><span style={{ width: `${selectedMemory.confidence * 100}%` }} /></div>
          </div>

          <dl className="memory-facts">
            <div><dt>First seen</dt><dd>{formatDate(selectedMemory.firstSeenAt)}</dd></div>
            <div><dt>Last confirmed</dt><dd>{formatDate(selectedMemory.lastConfirmedAt)}</dd></div>
            <div><dt>Scope</dt><dd>{selectedMemory.temporalScope}</dd></div>
            <div><dt>Status</dt><dd>{selectedMemory.status}</dd></div>
          </dl>

          {selectedMemory.context && (
            <div className="context-note">
              <BookOpen size={14} />
              <div><span>Human context</span><p>{selectedMemory.context}</p></div>
            </div>
          )}

          <div className="evidence-list">
            <div className="section-heading">
              <span>Evidence trail</span>
              <span>{selectedMemory.evidence.length}</span>
            </div>
            {selectedMemory.evidence.map((evidence) => (
              <article className={`evidence evidence--${evidence.relationship}`} key={evidence.id}>
                <div><span>{evidence.relationship}</span><time>{formatDate(evidence.observedAt)}</time></div>
                <blockquote>“{evidence.excerpt}”</blockquote>
                <p>{evidence.sourceTitle}</p>
              </article>
            ))}
          </div>

          <div className="memory-actions">
            <button
              className="button button--soft"
              onClick={() => persistMemoryChange(selectedMemory, "contextualized")}
              type="button"
            >
              <PencilLine size={14} /> Contextualize
            </button>
            <button
              className="button button--quiet"
              onClick={() => persistMemoryChange(selectedMemory, "released")}
              type="button"
            >
              <Unlink size={14} /> Release permanently
            </button>
          </div>
          <p className="action-footnote"><Clock3 size={12} /> Every change is reversible and receipt-backed.</p>
        </aside>
      </main>

      <footer className="app-footer">
        <span>LETHE / λήθη</span>
        <p>The right to outgrow your AI.</p>
        <span>{result.mode === "live" ? "LIVE MODEL" : "DEMO CURRENT"}</span>
      </footer>

      <ImportDialog
        busy={importing}
        onClose={() => setImportOpen(false)}
        onImport={importConversation}
        open={importOpen}
      />
      {toast && <div className="toast" role="status"><Check size={14} />{toast}</div>}
    </div>
  );
}
