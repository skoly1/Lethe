"use client";

import {
  ArrowRight,
  BookOpen,
  Check,
  CircleDot,
  Clock3,
  FileUp,
  History,
  Info,
  LockKeyhole,
  PencilLine,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Unlink,
  Waves,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { demoMemories } from "@/lib/lethe/demo";
import type {
  CrossingResult,
  LetheMemory,
  MemoryStatus,
  Recommendation,
} from "@/lib/lethe/types";
import { ensureAnonymousSession } from "@/lib/supabase/client";

type Services = {
  supabase: boolean;
  openai: boolean;
};

type ProfileMode = "connecting" | "live" | "empty" | "example" | "error";
type Filter = "all" | "review" | "active";

type ImportDraft = {
  title: string;
  memories: LetheMemory[];
};

type CrossingHistoryItem = {
  id: string;
  question: string;
  sensitivityScore: number;
  comparison: CrossingResult["receipt"];
  createdAt: string;
};

type CrossingResponse = CrossingResult & {
  crossingId?: string | null;
  persisted?: boolean;
};

const defaultQuestion =
  "Should I accept a design-lead role that includes managing a small team?";

function formatDate(value: string | null) {
  if (!value) return "Not dated";
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value.length === 10 ? `${value}T00:00:00` : value));
}

function ageLabel(value: string | null) {
  if (!value) return "Age unknown";
  const years = Math.max(
    0,
    Math.floor((Date.now() - new Date(value).getTime()) / 31_557_600_000),
  );
  return years < 1 ? "Recently confirmed" : `Last confirmed ${years}y ago`;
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

function serialiseMemory(memory: LetheMemory) {
  return {
    claim: memory.claim,
    detail: memory.detail,
    kind: memory.kind,
    temporalScope: memory.temporalScope,
    confidence: memory.confidence,
    firstSeenAt: memory.firstSeenAt,
    lastConfirmedAt: memory.lastConfirmedAt,
    reviewAt: memory.reviewAt,
    context: memory.context,
    evidence: memory.evidence.map((evidence) => ({
      excerpt: evidence.excerpt,
      observedAt: evidence.observedAt,
      relationship: evidence.relationship,
    })),
  };
}

function MemoryChoice({
  memory,
  inspected,
  suspended,
  onInspect,
  onToggle,
}: {
  memory: LetheMemory;
  inspected: boolean;
  suspended: boolean;
  onInspect: () => void;
  onToggle: () => void;
}) {
  const contradiction = memory.evidence.some(
    (evidence) => evidence.relationship === "contradicts",
  );
  const archived = memory.status === "released";

  return (
    <article
      className={`memory-choice ${inspected ? "memory-choice--inspected" : ""} ${suspended ? "memory-choice--suspended" : ""}`}
    >
      <button
        aria-current={inspected ? "true" : undefined}
        className="memory-choice__main"
        onClick={onInspect}
        type="button"
      >
        <span className="memory-choice__meta">
          <span className={`kind kind--${memory.kind}`}>{memory.kind}</span>
          <span>{Math.round(memory.confidence * 100)}% confidence</span>
        </span>
        <strong>{memory.claim}</strong>
        <span className="memory-choice__signal">
          {archived ? (
            <><Unlink size={15} /> Archived from active profile</>
          ) : contradiction ? (
            <><RefreshCw size={15} /> Newer evidence disagrees</>
          ) : (
            <><CircleDot size={15} /> {ageLabel(memory.lastConfirmedAt)}</>
          )}
        </span>
      </button>
      <button
        aria-label={`${suspended ? "Include" : "Suspend"} ${memory.claim} ${suspended ? "again" : "for this test"}`}
        aria-pressed={suspended}
        className="suspend-button"
        disabled={archived}
        onClick={onToggle}
        type="button"
      >
        <span className="suspend-button__icon">{suspended ? <Check size={16} /> : <Waves size={16} />}</span>
        <span>{suspended ? "Suspended" : archived ? "Archived" : "Suspend for this test"}</span>
      </button>
    </article>
  );
}

function BranchCard({
  branch,
  result,
  releasedCount,
  memories,
}: {
  branch: "with" | "without";
  result: Recommendation;
  releasedCount: number;
  memories: LetheMemory[];
}) {
  const isWithout = branch === "without";
  const memoryClaims = new Map(memories.map((memory) => [memory.id, memory.claim]));

  return (
    <article className={`answer-card answer-card--${branch}`}>
      <header>
        <div>
          <span className="answer-card__myth">
            {isWithout ? "Lethe · release" : "Mnemosyne · remember"}
          </span>
          <h3>
            {isWithout
              ? `Without ${releasedCount} selected ${releasedCount === 1 ? "memory" : "memories"}`
              : "With all active memories"}
          </h3>
        </div>
        <span className="answer-card__state">{isWithout ? "Counterfactual" : "Baseline"}</span>
      </header>

      <h4>{result.title}</h4>
      <p className="answer-card__summary">{result.summary}</p>
      <p className="answer-card__recommendation">{result.recommendation}</p>

      <div className="answer-card__section">
        <span>Next moves</span>
        <ol>
          {result.nextSteps.slice(0, 3).map((step) => <li key={step}>{step}</li>)}
        </ol>
      </div>

      {result.influences.length > 0 && (
        <div className="answer-card__section answer-card__influences">
          <span>Memories that steered this answer</span>
          {result.influences.slice(0, 3).map((influence) => (
            <div key={`${influence.memoryId}-${influence.direction}`}>
              <strong>{memoryClaims.get(influence.memoryId) || "A profile memory"}</strong>
              <p>{influence.explanation}</p>
            </div>
          ))}
        </div>
      )}

      {result.uncertainties.length > 0 && (
        <details className="uncertainties">
          <summary>What this answer is uncertain about</summary>
          <ul>{result.uncertainties.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
      )}
    </article>
  );
}

function ImportDialog({
  open,
  busy,
  draft,
  liveExtraction,
  onClose,
  onExtract,
  onSave,
  onBack,
}: {
  open: boolean;
  busy: boolean;
  draft: ImportDraft | null;
  liveExtraction: boolean;
  onClose: () => void;
  onExtract: (title: string, text: string) => Promise<void>;
  onSave: (memories: LetheMemory[]) => Promise<void>;
  onBack: () => void;
}) {
  const [title, setTitle] = useState("Career conversation");
  const [text, setText] = useState("");
  const [approvedIds, setApprovedIds] = useState<string[]>(
    () => draft?.memories.map((memory) => memory.id) ?? [],
  );
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        aria-labelledby="import-title"
        aria-modal="true"
        className="modal-card import-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="modal-card__top">
          <div>
            <span className="eyebrow">BRING YOUR OWN PAST</span>
            <h2 id="import-title">{draft ? "Review before saving" : "Import a conversation"}</h2>
          </div>
          <button aria-label="Close import" className="icon-button" onClick={onClose} type="button">
            <X size={20} />
          </button>
        </div>

        {!draft ? (
          <>
            <p className="modal-card__intro">
              Lethe extracts claims you made about yourself. Your raw conversation is used for this pass and is not saved; nothing enters your memory profile until you approve it.
            </p>
            {!liveExtraction && (
              <div className="notice notice--warning" role="status">
                <Info size={18} />
                <p>Live extraction needs an OpenAI API key. You can still explore the complete product with the example profile.</p>
              </div>
            )}
            <label className="field">
              <span>Source title</span>
              <input autoFocus onChange={(event) => setTitle(event.target.value)} value={title} />
            </label>
            <label className="field">
              <span>Conversation text</span>
              <textarea
                onChange={(event) => setText(event.target.value)}
                placeholder="Paste a conversation, journal entry, or decision log…"
                rows={10}
                value={text}
              />
            </label>
            <input
              accept=".txt,.md,.json"
              aria-hidden="true"
              className="sr-only"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (file) {
                  setTitle(file.name);
                  setText(await file.text());
                }
              }}
              ref={fileRef}
              tabIndex={-1}
              type="file"
            />
            <div className="modal-card__actions">
              <button className="button button--secondary" onClick={() => fileRef.current?.click()} type="button">
                <FileUp size={17} /> Choose file
              </button>
              <button
                className="button button--primary"
                disabled={!liveExtraction || busy || text.trim().length < 30}
                onClick={() => onExtract(title, text)}
                type="button"
              >
                {busy ? <RefreshCw className="spin" size={17} /> : <Sparkles size={17} />}
                {busy ? "Extracting memories…" : "Extract memories"}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="modal-card__intro">
              Select only the memories that feel accurate enough to keep. You can add context or archive them later.
            </p>
            <div className="review-list">
              {draft.memories.map((memory) => {
                const approved = approvedIds.includes(memory.id);
                return (
                  <label className={approved ? "review-memory review-memory--approved" : "review-memory"} key={memory.id}>
                    <input
                      checked={approved}
                      onChange={() => setApprovedIds((current) => current.includes(memory.id)
                        ? current.filter((id) => id !== memory.id)
                        : [...current, memory.id])}
                      type="checkbox"
                    />
                    <span>
                      <span className={`kind kind--${memory.kind}`}>{memory.kind}</span>
                      <strong>{memory.claim}</strong>
                      <small>{memory.detail}</small>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="modal-card__actions">
              <button className="button button--secondary" onClick={onBack} type="button">Back</button>
              <button
                className="button button--primary"
                disabled={busy || approvedIds.length === 0}
                onClick={() => onSave(draft.memories.filter((memory) => approvedIds.includes(memory.id)))}
                type="button"
              >
                {busy ? <RefreshCw className="spin" size={17} /> : <Check size={17} />}
                Save {approvedIds.length} approved {approvedIds.length === 1 ? "memory" : "memories"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function HistoryDialog({
  open,
  items,
  onClose,
}: {
  open: boolean;
  items: CrossingHistoryItem[];
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose, open]);

  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        aria-labelledby="history-title"
        aria-modal="true"
        className="modal-card history-dialog"
        onMouseDown={(event) => event.stopPropagation()}
        role="dialog"
      >
        <div className="modal-card__top">
          <div>
            <span className="eyebrow">RECEIPT ARCHIVE</span>
            <h2 id="history-title">Past crossings</h2>
          </div>
          <button aria-label="Close history" autoFocus className="icon-button" onClick={onClose} type="button">
            <X size={20} />
          </button>
        </div>
        {items.length ? (
          <div className="history-list">
            {items.map((item) => (
              <article key={item.id}>
                <div>
                  <time>{formatDate(item.createdAt)}</time>
                  <span>{item.sensitivityScore}/100 sensitivity</span>
                </div>
                <h3>{item.question}</h3>
                <p>{item.comparison.summary}</p>
              </article>
            ))}
          </div>
        ) : (
          <div className="empty-history">
            <History size={26} />
            <h3>No saved crossings yet</h3>
            <p>Your first saved comparison will appear here with its sensitivity receipt.</p>
          </div>
        )}
      </section>
    </div>
  );
}

export function LetheApp({ services }: { services: Services }) {
  const [memories, setMemories] = useState<LetheMemory[]>(demoMemories);
  const [profileMode, setProfileMode] = useState<ProfileMode>(
    services.supabase ? "connecting" : "example",
  );
  const [selectedId, setSelectedId] = useState(demoMemories[0].id);
  const [suspendedIds, setSuspendedIds] = useState<string[]>([demoMemories[0].id]);
  const [question, setQuestion] = useState(defaultQuestion);
  const [result, setResult] = useState<CrossingResponse | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [crossing, setCrossing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState<ImportDraft | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<CrossingHistoryItem[]>([]);
  const [memorySaving, setMemorySaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [contextDrafts, setContextDrafts] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const refreshHistory = useCallback(async () => {
    if (!services.supabase) return;
    const response = await fetch("/api/crossings");
    const data = await response.json();
    if (response.ok && Array.isArray(data.crossings)) setHistory(data.crossings);
  }, [services.supabase]);

  const refreshProfile = useCallback(async () => {
    if (!services.supabase) {
      setProfileMode("example");
      return false;
    }

    setProfileMode((current) => current === "live" ? current : "connecting");
    try {
      const session = await ensureAnonymousSession();
      if (!session) throw new Error("No Supabase session");
      const response = await fetch("/api/memories");
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.memories)) {
        throw new Error(data.error || "Memory profile could not be loaded");
      }

      if (!data.memories.length) {
        setMemories(demoMemories);
        setSelectedId(demoMemories[0].id);
        setSuspendedIds([demoMemories[0].id]);
        setProfileMode("empty");
      } else {
        const saved = data.memories.map((row: Record<string, unknown>) =>
          normaliseDatabaseMemory(row),
        );
        setMemories(saved);
        setSelectedId((current) => saved.some((memory: LetheMemory) => memory.id === current)
          ? current
          : saved[0].id);
        setSuspendedIds((current) => current.filter((id) => saved.some(
          (memory: LetheMemory) => memory.id === id && memory.status !== "released",
        )));
        setProfileMode("live");
      }
      await refreshHistory();
      return true;
    } catch {
      setMemories(demoMemories);
      setSelectedId(demoMemories[0].id);
      setSuspendedIds([demoMemories[0].id]);
      setProfileMode("error");
      return false;
    }
  }, [refreshHistory, services.supabase]);

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshProfile(), 0);
    return () => window.clearTimeout(timer);
  }, [refreshProfile]);

  const selectedMemory = memories.find((memory) => memory.id === selectedId) ?? memories[0];
  const selectedContextDraft = selectedMemory
    ? (contextDrafts[selectedMemory.id] ?? selectedMemory.context ?? "")
    : "";

  const visibleMemories = useMemo(() => {
    const query = search.trim().toLowerCase();
    return memories.filter((memory) => {
      if (filter === "review" && !memory.reviewAt) return false;
      if (filter === "active" && memory.status !== "active") return false;
      return !query || `${memory.claim} ${memory.kind} ${memory.detail}`.toLowerCase().includes(query);
    });
  }, [filter, memories, search]);

  const activeCount = memories.filter((memory) => memory.status !== "released").length;
  const liveComparisonUnavailable = profileMode === "live" && !services.openai;

  const toggleSuspended = (id: string) => {
    setSuspendedIds((current) => current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id]);
    setResult(null);
  };

  const runCrossing = async () => {
    setCrossing(true);
    try {
      if (profileMode === "live") await ensureAnonymousSession();
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(profileMode === "live"
          ? {
              question,
              memoryIds: memories.map((memory) => memory.id),
              releasedMemoryIds: suspendedIds,
              demo: false,
            }
          : {
              question,
              memories,
              releasedMemoryIds: suspendedIds,
              demo: true,
            }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The comparison could not finish");
      setResult(data);
      if (data.persisted) {
        notify("Comparison complete and saved to your receipt archive");
        await refreshHistory();
      } else {
        notify(data.mode === "demo"
          ? "Example comparison complete — sample results are not saved"
          : "Comparison complete — this result was not saved");
      }
      window.requestAnimationFrame(() => {
        document.getElementById("results")?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } catch (error) {
      notify(error instanceof Error ? error.message : "The comparison could not finish");
    } finally {
      setCrossing(false);
    }
  };

  const persistMemoryChange = async (
    memory: LetheMemory,
    status: MemoryStatus,
    context?: string | null,
  ) => {
    if (profileMode !== "live") {
      notify("Save the example profile first, or import your own memories");
      return;
    }
    setMemorySaving(true);
    try {
      await ensureAnonymousSession();
      const response = await fetch(`/api/memories/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, ...(context !== undefined ? { context } : {}) }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save this change");
      await refreshProfile();
      notify(status === "active" ? "Memory restored to your active profile" : "Memory change saved with an audit receipt");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Could not save this change");
    } finally {
      setMemorySaving(false);
    }
  };

  const extractConversation = async (title: string, text: string) => {
    setImporting(true);
    try {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, text, sourceDate: null }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Import failed");
      const extracted = (data.memories as Array<Partial<LetheMemory> & Record<string, unknown>>).map(
        (memory) => normaliseExtractedMemory(memory, title),
      );
      setImportDraft({ title, memories: extracted });
      notify(`${extracted.length} candidate ${extracted.length === 1 ? "memory is" : "memories are"} ready for review`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "The import could not finish");
    } finally {
      setImporting(false);
    }
  };

  const saveImportedMemories = async (approved: LetheMemory[]) => {
    if (!importDraft) return;
    setImporting(true);
    try {
      await ensureAnonymousSession();
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: { title: importDraft.title, sourceType: "conversation", sourceDate: null },
          memories: approved.map(serialiseMemory),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Approved memories could not be saved");
      await refreshProfile();
      setImportDraft(null);
      setImportOpen(false);
      notify(`${approved.length} approved ${approved.length === 1 ? "memory" : "memories"} saved`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Approved memories could not be saved");
    } finally {
      setImporting(false);
    }
  };

  const saveExampleProfile = async () => {
    setSeeding(true);
    try {
      await ensureAnonymousSession();
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: { title: "Lethe example profile", sourceType: "example", sourceDate: null },
          memories: demoMemories.map(serialiseMemory),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The example profile could not be saved");
      await refreshProfile();
      notify("Example memories saved to your private profile");
    } catch (error) {
      notify(error instanceof Error ? error.message : "The example profile could not be saved");
    } finally {
      setSeeding(false);
    }
  };

  const profileLabel = profileMode === "connecting"
    ? "Connecting…"
    : profileMode === "live"
      ? "Private profile saved"
      : profileMode === "empty"
        ? "Database ready · example shown"
        : "Example mode";

  return (
    <div className="lethe-app">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="Lethe home">
          <span className="brand__mark"><Waves size={19} /></span>
          <span><strong>LETHE</strong><small>The right to outgrow your AI</small></span>
        </a>
        <nav aria-label="Primary navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#workspace">Try it</a>
          <button onClick={() => setHistoryOpen(true)} type="button"><History size={17} /> Receipts</button>
        </nav>
        <button className="button button--header" onClick={() => setImportOpen(true)} type="button">
          <FileUp size={17} /> Import my memories
        </button>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero__copy">
            <span className="eyebrow"><Waves size={15} /> AN IDENTITY COUNTERFACTUAL</span>
            <h1>See when an old belief is steering today’s AI advice.</h1>
            <p>
              Lethe asks the same question twice: once with everything your AI remembers, and once without the memories you choose to suspend.
            </p>
            <div className="hero__actions">
              <button
                className="button button--primary button--large"
                onClick={() => document.getElementById("workspace")?.scrollIntoView({ behavior: "smooth" })}
                type="button"
              >
                Try the example <ArrowRight size={18} />
              </button>
              <button className="button button--secondary button--large" onClick={() => setImportOpen(true)} type="button">
                Import my own memories
              </button>
            </div>
            <p className="hero__privacy"><LockKeyhole size={15} /> Raw conversations are never added to your memory profile.</p>
          </div>

          <div className="hero-demo" aria-label="A simple example of a Lethe comparison">
            <div className="hero-demo__memory">
              <span>One remembered belief</span>
              <strong>“I do not want to manage people.”</strong>
              <small>Learned during one difficult team transition</small>
            </div>
            <div className="hero-demo__river"><span /><Waves size={20} /><span /></div>
            <div className="hero-demo__answers">
              <div><span>With it</span><strong>Negotiate defensively</strong></div>
              <div><span>Without it</span><strong>Design the role deliberately</strong></div>
            </div>
            <p><Sparkles size={16} /> The changed answer reveals how much influence that old belief still has.</p>
          </div>
        </section>

        <section className="how-it-works" id="how-it-works">
          <div className="section-heading">
            <span className="eyebrow">THE PRODUCT IN THREE STEPS</span>
            <h2>A controlled experiment for your remembered self.</h2>
          </div>
          <ol>
            <li><span>1</span><div><strong>Review the memory</strong><p>See the claim, its evidence, age, and context.</p></div></li>
            <li><span>2</span><div><strong>Suspend it for one test</strong><p>The memory stays intact; it simply sits out one branch.</p></div></li>
            <li><span>3</span><div><strong>Compare the answers</strong><p>See what changed, why, and how sensitive the advice was.</p></div></li>
          </ol>
        </section>

        <section className="workspace-section" id="workspace">
          <div className="workspace-heading">
            <div>
              <span className="eyebrow">YOUR MEMORY PROFILE</span>
              <h2>1. Choose a belief to question</h2>
              <p>Suspending a memory here does not delete it. It only removes that claim from one side of the comparison.</p>
            </div>
            <div className="system-status" aria-live="polite">
              <span className={`status-dot status-dot--${profileMode}`} />
              <span><strong>{profileLabel}</strong><small>{services.openai ? "Live AI ready" : "Example AI only · key needed for your data"}</small></span>
            </div>
          </div>

          {profileMode !== "live" && profileMode !== "connecting" && (
            <div className="example-banner">
              <div>
                <strong>You are exploring a clearly labeled example profile.</strong>
                <p>Its four memories are fictional and stay separate from your data until you explicitly save them.</p>
              </div>
              {services.supabase && (
                <button className="button button--secondary" disabled={seeding} onClick={saveExampleProfile} type="button">
                  {seeding ? <RefreshCw className="spin" size={17} /> : <Check size={17} />}
                  {seeding ? "Saving example…" : "Save example to my profile"}
                </button>
              )}
            </div>
          )}

          <div className="memory-toolbar">
            <div>
              <strong>{activeCount}</strong>
              <span>active memories</span>
            </div>
            <label className="search-box">
              <Search size={18} />
              <input aria-label="Search memories" onChange={(event) => setSearch(event.target.value)} placeholder="Search memories" value={search} />
            </label>
            <div className="filters" aria-label="Memory filters">
              {(["all", "review", "active"] as Filter[]).map((item) => (
                <button aria-pressed={filter === item} className={filter === item ? "filter--active" : ""} key={item} onClick={() => setFilter(item)} type="button">
                  {item === "review" ? "Needs review" : item}
                </button>
              ))}
            </div>
          </div>

          <div className="memory-stage">
            <div className="memory-grid" aria-label="Memory profile">
              {visibleMemories.map((memory) => (
                <MemoryChoice
                  inspected={selectedMemory?.id === memory.id}
                  key={memory.id}
                  memory={memory}
                  onInspect={() => setSelectedId(memory.id)}
                  onToggle={() => toggleSuspended(memory.id)}
                  suspended={suspendedIds.includes(memory.id)}
                />
              ))}
              {!visibleMemories.length && <p className="empty-filter">No memories match this filter.</p>}
            </div>

            {selectedMemory && (
              <aside className="memory-detail-card" aria-label="Selected memory details">
                <div className="memory-detail-card__top">
                  <span className={`kind kind--${selectedMemory.kind}`}>{selectedMemory.kind}</span>
                  <span className={`memory-status memory-status--${selectedMemory.status}`}>{selectedMemory.status}</span>
                </div>
                <h3>{selectedMemory.claim}</h3>
                <p>{selectedMemory.detail}</p>

                <div className="confidence" aria-label={`${Math.round(selectedMemory.confidence * 100)} percent model confidence`} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(selectedMemory.confidence * 100)}>
                  <span><span>Model confidence</span><strong>{Math.round(selectedMemory.confidence * 100)}%</strong></span>
                  <div><span style={{ width: `${selectedMemory.confidence * 100}%` }} /></div>
                </div>

                <dl className="memory-facts">
                  <div><dt>First seen</dt><dd>{formatDate(selectedMemory.firstSeenAt)}</dd></div>
                  <div><dt>Last confirmed</dt><dd>{formatDate(selectedMemory.lastConfirmedAt)}</dd></div>
                  <div><dt>Scope</dt><dd>{selectedMemory.temporalScope}</dd></div>
                  <div><dt>Evidence</dt><dd>{selectedMemory.evidence.length} {selectedMemory.evidence.length === 1 ? "source" : "sources"}</dd></div>
                </dl>

                <div className="evidence-list">
                  <span>Evidence trail</span>
                  {selectedMemory.evidence.slice(0, 2).map((evidence) => (
                    <blockquote className={`evidence evidence--${evidence.relationship}`} key={evidence.id}>
                      <span>{evidence.relationship} · {formatDate(evidence.observedAt)}</span>
                      <p>“{evidence.excerpt}”</p>
                      <cite>{evidence.sourceTitle}</cite>
                    </blockquote>
                  ))}
                </div>

                {profileMode === "live" ? (
                  <div className="context-editor">
                    <label className="field">
                      <span>Add the context your AI should remember</span>
                      <textarea
                        onChange={(event) => setContextDrafts((current) => ({ ...current, [selectedMemory.id]: event.target.value }))}
                        placeholder="For example: this described one bad team, not all leadership…"
                        rows={3}
                        value={selectedContextDraft}
                      />
                    </label>
                    <div>
                      <button className="button button--secondary" disabled={memorySaving || !selectedContextDraft.trim()} onClick={() => persistMemoryChange(selectedMemory, "contextualized", selectedContextDraft.trim())} type="button">
                        <PencilLine size={17} /> Save context
                      </button>
                      <button className="button button--quiet" disabled={memorySaving} onClick={() => persistMemoryChange(selectedMemory, selectedMemory.status === "released" ? "active" : "released")} type="button">
                        {selectedMemory.status === "released" ? <RotateCcw size={17} /> : <Unlink size={17} />}
                        {selectedMemory.status === "released" ? "Restore to profile" : "Archive from profile"}
                      </button>
                    </div>
                    <small><Clock3 size={14} /> Every saved change creates an immutable audit receipt.</small>
                  </div>
                ) : (
                  <div className="example-note"><BookOpen size={18} /><p>This is example data. Save the example or import your own profile to edit it.</p></div>
                )}
              </aside>
            )}
          </div>

          <section className="decision-step">
            <div className="step-copy">
              <span className="eyebrow">ONE QUESTION, TWO MEMORY PROFILES</span>
              <h2>2. Ask a real decision</h2>
              <p>Both branches receive the same question. Only the selected memories change.</p>
            </div>
            <div className="decision-composer">
              <label className="field">
                <span>Decision to test</span>
                <textarea
                  aria-label="Decision to test"
                  onChange={(event) => { setQuestion(event.target.value); setResult(null); }}
                  rows={3}
                  value={question}
                />
              </label>
              <div className="suspended-tray">
                <span>{suspendedIds.length ? "Suspended in the counterfactual" : "Choose at least one memory above"}</span>
                <div>
                  {suspendedIds.map((id) => {
                    const memory = memories.find((item) => item.id === id);
                    return memory ? <button aria-label={`Include ${memory.claim} again`} key={id} onClick={() => toggleSuspended(id)} type="button">{memory.claim}<X size={14} /></button> : null;
                  })}
                </div>
              </div>
              {liveComparisonUnavailable && (
                <div className="notice notice--warning"><Info size={18} /><p>Add an OpenAI API key to run comparisons against your saved profile. Example comparisons remain available without one.</p></div>
              )}
              <button
                className="button button--primary button--run"
                disabled={crossing || suspendedIds.length === 0 || question.trim().length < 8 || liveComparisonUnavailable}
                onClick={runCrossing}
                type="button"
              >
                {crossing ? <RefreshCw className="spin" size={19} /> : <Waves size={19} />}
                {crossing ? "Running both branches…" : "Compare both answers"}
              </button>
            </div>
          </section>

          <section className="results-step" id="results">
            <div className="step-copy">
              <span className="eyebrow">THE CROSSING</span>
              <h2>3. See what changed—and why</h2>
            </div>
            {result ? (
              <>
                <article className="change-card">
                  <div className="sensitivity-score">
                    <span>{result.receipt.sensitivityScore}</span>
                    <small>/100<br />sensitivity</small>
                  </div>
                  <div>
                    <span className="eyebrow">WHAT CHANGED</span>
                    <h3>{result.receipt.summary}</h3>
                    <p>{result.receipt.divergence}</p>
                    <div className="dimension-list">{result.receipt.changedDimensions.map((item) => <span key={item}>{item}</span>)}</div>
                  </div>
                </article>

                <div className="answer-grid" aria-live="polite">
                  <BranchCard branch="with" memories={memories} releasedCount={suspendedIds.length} result={result.kept} />
                  <BranchCard branch="without" memories={memories} releasedCount={suspendedIds.length} result={result.released} />
                </div>

                <div className="caveat"><Info size={19} /><p>{result.receipt.caveat}</p></div>
              </>
            ) : (
              <div className="results-empty">
                <span><Waves size={28} /></span>
                <h3>Your comparison will appear here</h3>
                <p>Choose a memory, ask a decision, and Lethe will show the difference before revealing the full answers.</p>
              </div>
            )}
          </section>
        </section>
      </main>

      <footer className="site-footer">
        <div><span className="brand__mark"><Waves size={18} /></span><strong>LETHE / λήθη</strong></div>
        <p>Your past should be evidence, not a prison.</p>
        <button onClick={() => setHistoryOpen(true)} type="button">View receipt archive <ArrowRight size={16} /></button>
      </footer>

      <ImportDialog
        busy={importing}
        draft={importDraft}
        key={importDraft ? `review-${importDraft.memories.map((memory) => memory.id).join("-")}` : "import-input"}
        liveExtraction={services.openai}
        onBack={() => setImportDraft(null)}
        onClose={() => { setImportOpen(false); setImportDraft(null); }}
        onExtract={extractConversation}
        onSave={saveImportedMemories}
        open={importOpen}
      />
      <HistoryDialog items={history} onClose={() => setHistoryOpen(false)} open={historyOpen} />
      {toast && <div className="toast" role="status"><Check size={17} />{toast}</div>}
    </div>
  );
}
