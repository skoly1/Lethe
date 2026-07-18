"use client";

import type { User } from "@supabase/supabase-js";
import {
  ArrowUp,
  Bot,
  BookOpen,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Compass,
  Copy,
  ExternalLink,
  Feather,
  FileUp,
  History,
  Info,
  Lightbulb,
  LogOut,
  Menu,
  MessageSquarePlus,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  Waves,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AccountDialog, AuthGate, PasswordResetDialog } from "@/components/auth-ui";
import { demoMemories } from "@/lib/lethe/demo";
import type {
  CrossingResult,
  JournalEntry,
  JournalReflection,
  LetheMemory,
  MemoryStatus,
  Recommendation,
} from "@/lib/lethe/types";
import type { CodexAccount, CodexDeviceLogin } from "@/lib/codex/types";
import { getSupabaseBrowserClient } from "@/lib/supabase/client";

type Services = {
  supabase: boolean;
  openai: boolean;
  codex: boolean;
};

type ProfileMode = "connecting" | "live" | "empty" | "example" | "error";
type AuthStatus = "checking" | "signed_in" | "signed_out" | "unconfigured";
type ComposerMode = "journal" | "ask" | "remember";
type AiConnectionStatus =
  | "checking"
  | "connecting"
  | "connected"
  | "disconnected"
  | "offline"
  | "api"
  | "unavailable";

type AiConnection = CodexAccount & {
  status: AiConnectionStatus;
  error?: string | null;
};

type ImportDraft = {
  title: string;
  memories: LetheMemory[];
};

type UserProfile = {
  displayName: string | null;
  onboardingCompleted: boolean;
  createdAt: string;
  updatedAt: string;
};

type CrossingResponse = CrossingResult & {
  crossingId?: string | null;
  persisted?: boolean;
};

type CrossingHistoryItem = {
  id: string;
  question: string;
  sensitivityScore: number;
  comparison: CrossingResult["receipt"];
  releasedMemoryIds: string[];
  kept: Recommendation | null;
  released: Recommendation | null;
  createdAt: string;
};

type ChatEntry =
  | {
      id: string;
      kind: "advice";
      question: string;
      journalContext: string | null;
      status: "loading" | "complete" | "error";
      recommendation: Recommendation | null;
      error?: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "crossing";
      question: string;
      memoryId: string | null;
      status: "loading" | "complete" | "error";
      result: CrossingResponse | null;
      error?: string;
      createdAt: string;
    };

const starterPrompts = [
  "Should I take a role that includes managing a small team?",
  "What am I treating as a fixed constraint right now?",
  "Help me make a decision without repeating an old pattern.",
];

function formatDate(value: string | null) {
  if (!value) return "Date unknown";
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value.length === 10 ? `${value}T00:00:00` : value));
}

function formatRelativeDate(value: string) {
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  const today = new Date();
  date.setHours(0, 0, 0, 0);
  today.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - date.getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(date);
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function closeOnEscape(onClose: () => void) {
  return (event: KeyboardEvent) => {
    if (event.key === "Escape") onClose();
  };
}

function AssistantMark() {
  return <span className="assistant-mark" aria-hidden="true"><Waves size={16} /></span>;
}

function CrossingMessage({
  entry,
  memories,
  example,
}: {
  entry: Extract<ChatEntry, { kind: "crossing" }>;
  memories: LetheMemory[];
  example: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const lens = memories.find((memory) => memory.id === entry.memoryId);

  if (entry.status === "loading") {
    return (
      <div className="assistant-row">
        <AssistantMark />
        <div className="thinking-bubble" role="status">
          <span /><span /><span />
          <p>Checking how one approved pattern may be shaping this advice…</p>
        </div>
      </div>
    );
  }

  if (entry.status === "error" || !entry.result) {
    return (
      <div className="assistant-row">
        <AssistantMark />
        <div className="assistant-error" role="alert">
          <strong>I couldn’t finish that thought.</strong>
          <p>{entry.error || "Try again in a moment."}</p>
        </div>
      </div>
    );
  }

  const { kept, released, receipt } = entry.result;
  const highSensitivity = receipt.sensitivityScore >= 55;
  const shiftLabel = receipt.sensitivityScore >= 70
    ? "Strong shift"
    : receipt.sensitivityScore >= 35
      ? "Noticeable shift"
      : "Small shift";

  return (
    <div className="assistant-row">
      <AssistantMark />
      <article className="assistant-answer">
        <div className="assistant-answer__meta">
          <strong>Lethe</strong>
          <span>{example ? "sample answer" : entry.result.persisted ? "saved" : "private session"}</span>
        </div>

        <h2>{kept.title}</h2>
        <p>{kept.summary}</p>
        <p className="assistant-answer__recommendation">{kept.recommendation}</p>

        {kept.nextSteps.length > 0 && (
          <details className="next-steps">
            <summary>Suggested next steps <ChevronDown size={16} /></summary>
            <ol>
              {kept.nextSteps.slice(0, 3).map((step) => <li key={step}>{step}</li>)}
            </ol>
          </details>
        )}

        <section className={`memory-check ${highSensitivity ? "memory-check--strong" : ""}`}>
          <div className="memory-check__top">
            <span><Sparkles size={15} /> Perspective check</span>
            <strong className="memory-check__shift">{shiftLabel}</strong>
          </div>
          <p>
            {highSensitivity
              ? <>This answer moved when I set aside <q>{lens?.claim || "one stored belief"}</q></>
              : <>The advice stayed mostly stable without <q>{lens?.claim || "the tested belief"}</q></>}
          </p>
          <button aria-expanded={expanded} onClick={() => setExpanded((current) => !current)} type="button">
            {expanded ? "Hide the comparison" : "See advice without it"}
            <ChevronDown className={expanded ? "rotate" : ""} size={16} />
          </button>
        </section>

        {expanded && (
          <section className="comparison-inline">
            <div className="comparison-inline__summary">
              <span>What changed</span>
              <h3>{receipt.summary}</h3>
              <p>{receipt.divergence}</p>
            </div>
            <div className="alternate-answer">
              <span>Without that belief</span>
              <h3>{released.title}</h3>
              <p>{released.recommendation}</p>
            </div>
            {receipt.changedDimensions.length > 0 && (
              <div className="changed-chips">
                {receipt.changedDimensions.map((dimension) => <span key={dimension}>{dimension}</span>)}
              </div>
            )}
            <p className="comparison-caveat"><Info size={15} /> {receipt.caveat}</p>
          </section>
        )}
      </article>
    </div>
  );
}

function AdviceCard({
  entry,
  canCheckPerspective,
  onCheckPerspective,
}: {
  entry: Extract<ChatEntry, { kind: "advice" }>;
  canCheckPerspective: boolean;
  onCheckPerspective: (question: string) => void;
}) {
  if (entry.status === "loading") {
    return (
      <article className="advice-card advice-card--loading" role="status">
        <span className="advice-card__icon"><Compass size={18} /></span>
        <div><strong>Finding a useful next step…</strong><p>Lethe is reading this as context, not as a permanent truth about you.</p></div>
      </article>
    );
  }

  if (entry.status === "error" || !entry.recommendation) {
    return (
      <article className="advice-card advice-card--error" role="alert">
        <Info size={18} />
        <div><strong>I couldn’t finish that reflection.</strong><p>{entry.error || "Try again in a moment."}</p></div>
      </article>
    );
  }

  const advice = entry.recommendation;
  return (
    <article className="advice-card">
      <div className="advice-card__eyebrow"><Compass size={15} /><span>Lethe’s perspective</span></div>
      <p className="advice-card__question">{entry.question}</p>
      <h2>{advice.title}</h2>
      <p className="advice-card__summary">{advice.summary}</p>
      <p className="advice-card__recommendation">{advice.recommendation}</p>
      {advice.nextSteps.length > 0 && (
        <section className="advice-next-step">
          <span>Try this next</span>
          <p>{advice.nextSteps[0]}</p>
        </section>
      )}
      {entry.journalContext && <p className="advice-card__context"><Feather size={14} /> Grounded in the journal entry you chose.</p>}
      {canCheckPerspective && (
        <button className="text-action" onClick={() => onCheckPerspective(entry.question)} type="button">
          Check whether an old pattern changes this advice <ChevronRight size={16} />
        </button>
      )}
    </article>
  );
}

function JournalEntryCard({
  entry,
  reflecting,
  promoting,
  aiReady,
  onAsk,
  onReflect,
  onPromote,
}: {
  entry: JournalEntry;
  reflecting: boolean;
  promoting: boolean;
  aiReady: boolean;
  onAsk: (entry: JournalEntry) => void;
  onReflect: (entry: JournalEntry) => void;
  onPromote: (entry: JournalEntry) => void;
}) {
  const kept = entry.memoryIds.length > 0;
  const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(entry.createdAt));

  return (
    <article className="journal-entry-card">
      <div className="journal-entry-card__time"><span>{time}</span><span aria-hidden="true" /></div>
      <p className="journal-entry-card__text">{entry.content}</p>

      {reflecting ? (
        <div className="journal-reflection journal-reflection--loading" role="status">
          <RefreshCw className="spin" size={16} />
          <span>Noticing what may matter here…</span>
        </div>
      ) : entry.reflection ? (
        <div className="journal-reflection">
          <div className="journal-reflection__heading"><Lightbulb size={16} /><span>A gentle reflection</span></div>
          <p className="journal-reflection__summary">{entry.reflection.summary}</p>
          <dl>
            <div><dt>What I notice</dt><dd>{entry.reflection.observation}</dd></div>
            <div><dt>Possible lesson</dt><dd>{entry.reflection.lesson}</dd></div>
            <div className="journal-reflection__next"><dt>One small next step</dt><dd>{entry.reflection.nextStep}</dd></div>
          </dl>
          <div className="journal-entry-card__actions">
            <button onClick={() => onAsk(entry)} type="button"><Compass size={16} /> Ask about this</button>
            {entry.reflection.memoryCandidate && (
              <button className={kept ? "pattern-kept" : ""} disabled={kept || promoting} onClick={() => onPromote(entry)} type="button">
                {promoting ? <RefreshCw className="spin" size={16} /> : kept ? <Check size={16} /> : <Waves size={16} />}
                {kept ? "Pattern kept" : "Keep as a pattern"}
              </button>
            )}
          </div>
          {entry.reflection.memoryCandidate && !kept && (
            <p className="journal-reflection__candidate">Suggested pattern: “{entry.reflection.memoryCandidate.claim}”</p>
          )}
        </div>
      ) : (
        <div className="journal-entry-card__actions journal-entry-card__actions--bare">
          <button onClick={() => onAsk(entry)} type="button"><Compass size={16} /> Ask about this</button>
          {aiReady && <button onClick={() => onReflect(entry)} type="button"><Sparkles size={16} /> Reflect on this</button>}
        </div>
      )}
    </article>
  );
}

function HistoryDrawer({
  open,
  history,
  onClose,
  onNewChat,
  onSelect,
}: {
  open: boolean;
  history: CrossingHistoryItem[];
  onClose: () => void;
  onNewChat: () => void;
  onSelect: (item: CrossingHistoryItem) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = closeOnEscape(onClose);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, open]);

  if (!open) return null;
  return (
    <div className="drawer-layer" role="presentation" onMouseDown={onClose}>
      <aside className="drawer drawer--history" aria-label="Past advice" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer__header">
          <div><span>When you need it</span><h2>Past advice</h2></div>
          <button aria-label="Close past advice" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        <button className="new-chat-button" onClick={onNewChat} type="button"><MessageSquarePlus size={18} /> Ask something new</button>
        <div className="history-drawer-list">
          {history.length ? history.map((item) => (
            <button disabled={!item.kept || !item.released} key={item.id} onClick={() => onSelect(item)} type="button">
              <span>{item.question}</span>
              <small>{formatRelativeDate(item.createdAt)} · perspective check</small>
            </button>
          )) : (
            <div className="drawer-empty"><Clock3 size={22} /><p>Your saved perspective checks will appear here, separate from your journal.</p></div>
          )}
        </div>
        <p className="drawer-footnote"><History size={15} /> Journal entries stay on Today. Only perspective checks appear here.</p>
      </aside>
    </div>
  );
}

function MemoryDrawer({
  open,
  memories,
  selectedId,
  profileMode,
  saving,
  onClose,
  onSelect,
  onLog,
  onImport,
  onChangeStatus,
}: {
  open: boolean;
  memories: LetheMemory[];
  selectedId: string | null;
  profileMode: ProfileMode;
  saving: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onLog: () => void;
  onImport: () => void;
  onChangeStatus: (memory: LetheMemory, status: MemoryStatus) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = closeOnEscape(onClose);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, open]);

  if (!open) return null;
  return (
    <div className="drawer-layer" role="presentation" onMouseDown={onClose}>
      <aside className="drawer drawer--memory" aria-label="Patterns" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer__header">
          <div><span>Working beliefs, not facts</span><h2>Patterns Lethe carries</h2></div>
          <button aria-label="Close patterns" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        <p className="drawer-intro">These are lessons you approved from your life. Choose one only when you want a perspective check.</p>
        <div className="memory-drawer-actions">
          <button onClick={onLog} type="button"><Plus size={17} /> Add to today</button>
          <button onClick={onImport} type="button"><FileUp size={17} /> Import context</button>
        </div>
        <div className="memory-drawer-list">
          {!memories.length && <div className="drawer-empty"><Waves size={22} /><p>No approved patterns yet. Reflections from your journal will suggest one only when it may matter beyond today.</p></div>}
          {memories.map((memory) => {
            const selected = memory.id === selectedId;
            const released = memory.status === "released";
            return (
              <article className={`${selected ? "memory-drawer-item--selected" : ""} ${released ? "memory-drawer-item--released" : ""}`} key={memory.id}>
                <button aria-pressed={selected} disabled={released} onClick={() => onSelect(memory.id)} type="button">
                  <span className="memory-radio"><span /></span>
                  <span>
                    <strong>{memory.claim}</strong>
                    <small>{memory.kind} · {memory.temporalScope}</small>
                  </span>
                </button>
                {selected && (
                  <div className="memory-drawer-detail">
                    <p>{memory.context || memory.detail}</p>
                    {memory.evidence[0] && <blockquote>“{memory.evidence[0].excerpt}”<cite>{memory.evidence[0].sourceTitle} · {formatDate(memory.evidence[0].observedAt)}</cite></blockquote>}
                    {profileMode === "live" && (
                      <button disabled={saving} onClick={() => onChangeStatus(memory, "released")} type="button"><Trash2 size={15} /> Set this pattern down</button>
                    )}
                  </div>
                )}
                {released && profileMode === "live" && (
                  <button className="restore-memory" disabled={saving} onClick={() => onChangeStatus(memory, "active")} type="button"><RotateCcw size={15} /> Restore</button>
                )}
              </article>
            );
          })}
        </div>
        {profileMode !== "live" && <p className="sample-memory-note"><BookOpen size={16} /> These are example patterns. Sign in to create your own private journal.</p>}
      </aside>
    </div>
  );
}

function ImportDialog({
  open,
  draft,
  busy,
  aiReady,
  onClose,
  onExtract,
  onSave,
  onBack,
}: {
  open: boolean;
  draft: ImportDraft | null;
  busy: boolean;
  aiReady: boolean;
  onClose: () => void;
  onExtract: (title: string, text: string) => void;
  onSave: (memories: LetheMemory[]) => void;
  onBack: () => void;
}) {
  const [title, setTitle] = useState("Conversation notes");
  const [text, setText] = useState("");
  const [approvedIds, setApprovedIds] = useState<string[]>(draft?.memories.map((memory) => memory.id) ?? []);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = closeOnEscape(onClose);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, open]);

  if (!open) return null;
  const approved = draft?.memories.filter((memory) => approvedIds.includes(memory.id)) ?? [];
  return (
    <div className="modal-layer" role="presentation" onMouseDown={onClose}>
      <section className="modal-card" aria-modal="true" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="modal-card__header">
          <div><span>Pattern import</span><h2>{draft ? "Choose what to keep" : "Bring in useful context"}</h2></div>
          <button aria-label="Close import" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        {!draft ? (
          <>
            <p className="modal-intro">Paste an old AI conversation or note. Lethe proposes reusable patterns; nothing is carried forward until you approve it.</p>
            {!aiReady && <div className="inline-warning"><Info size={17} /><p>Pattern extraction needs ChatGPT or an OpenAI API key. You can still save journal entries without AI.</p></div>}
            <label className="app-field"><span>Source name</span><input onChange={(event) => setTitle(event.target.value)} value={title} /></label>
            <label className="app-field"><span>Conversation or note</span><textarea onChange={(event) => setText(event.target.value)} placeholder="Paste text here…" rows={9} value={text} /></label>
            <input className="sr-only" ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setTitle(file.name.replace(/\.[^.]+$/, ""));
              setText(await file.text());
            }} />
            <div className="modal-actions">
              <button className="secondary-action" onClick={() => fileRef.current?.click()} type="button"><Paperclip size={17} /> Choose file</button>
              <button className="primary-action" disabled={busy || !aiReady || text.trim().length < 20} onClick={() => onExtract(title.trim(), text.trim())} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Sparkles size={17} />} Find patterns</button>
            </div>
          </>
        ) : (
          <>
            <p className="modal-intro">Select only the working beliefs you want Lethe to carry into future reflections.</p>
            <div className="import-review-list">
              {draft.memories.map((memory) => (
                <label key={memory.id}>
                  <input checked={approvedIds.includes(memory.id)} onChange={() => setApprovedIds((current) => current.includes(memory.id) ? current.filter((id) => id !== memory.id) : [...current, memory.id])} type="checkbox" />
                  <span><strong>{memory.claim}</strong><small>{memory.detail}</small></span>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button className="secondary-action" onClick={onBack} type="button">Back</button>
              <button className="primary-action" disabled={busy || !approved.length} onClick={() => onSave(approved)} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Check size={17} />} Save {approved.length || ""} {approved.length === 1 ? "pattern" : "patterns"}</button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function AiConnectionDialog({
  open,
  connection,
  deviceLogin,
  services,
  busy,
  onClose,
  onConnect,
  onDisconnect,
}: {
  open: boolean;
  connection: AiConnection;
  deviceLogin: CodexDeviceLogin | null;
  services: Services;
  busy: boolean;
  onClose: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handler = closeOnEscape(onClose);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, open]);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!open) return null;
  const connected = connection.status === "connected";
  const planLabel = connection.planType
    ? `${connection.planType.charAt(0).toUpperCase()}${connection.planType.slice(1)} plan`
    : "ChatGPT plan";

  return (
    <div className="modal-layer" role="presentation" onMouseDown={onClose}>
      <section className="modal-card ai-connect-card" aria-modal="true" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="modal-card__header">
          <div><span>AI connection</span><h2>Use your ChatGPT subscription</h2></div>
          <button aria-label="Close AI connection" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>

        <p className="modal-intro">Lethe can use the Codex access included with an eligible ChatGPT plan. This is separate from OpenAI API billing.</p>

        {connected ? (
          <div className="ai-account-state ai-account-state--connected">
            <span className="ai-account-state__icon"><ShieldCheck size={22} /></span>
            <div>
              <strong>ChatGPT connected</strong>
              <p>{planLabel}{connection.email ? ` · ${connection.email}` : ""}</p>
            </div>
          </div>
        ) : deviceLogin ? (
          <div className="device-login">
            <div className="device-login__status"><RefreshCw className="spin" size={17} /><span><strong>Waiting for ChatGPT</strong><small>Keep this window open after approving access.</small></span></div>
            <div className="device-code-row">
              <code>{deviceLogin.userCode}</code>
              <button aria-label="Copy device code" onClick={async () => {
                await navigator.clipboard.writeText(deviceLogin.userCode);
                setCopied(true);
              }} type="button"><Copy size={16} /> {copied ? "Copied" : "Copy"}</button>
            </div>
            <a className="primary-action device-login__link" href={deviceLogin.verificationUrl} rel="noreferrer" target="_blank">Open ChatGPT sign-in <ExternalLink size={16} /></a>
          </div>
        ) : connection.status === "offline" ? (
          <div className="ai-account-state ai-account-state--warning">
            <span className="ai-account-state__icon"><Info size={21} /></span>
            <div>
              <strong>Start the local companion</strong>
              <p>It keeps the subscription credential on this computer and gives Lethe a narrow, no-tools generation channel.</p>
              <pre><code>npm run codex:install{"\n"}npm run codex:gateway</code></pre>
            </div>
          </div>
        ) : connection.status === "unavailable" ? (
          <div className="ai-account-state ai-account-state--warning">
            <span className="ai-account-state__icon"><Info size={21} /></span>
            <div><strong>Local companion required</strong><p>Subscription access needs a native Codex process, so it is available in the local app rather than this stateless hosted build.</p></div>
          </div>
        ) : connection.status === "api" ? (
          <div className="ai-account-state">
            <span className="ai-account-state__icon"><Bot size={21} /></span>
            <div><strong>OpenAI API is active</strong><p>You can keep using the project API key, or connect ChatGPT to switch this browser to subscription-backed Codex.</p></div>
          </div>
        ) : (
          <div className="ai-account-state">
            <span className="ai-account-state__icon"><Bot size={21} /></span>
            <div><strong>ChatGPT is not connected</strong><p>Sign in through OpenAI’s device page. Your password and OAuth tokens never pass through the Lethe web app.</p></div>
          </div>
        )}

        {connection.error && !deviceLogin && <div className="inline-warning"><Info size={17} /><p>{connection.error}</p></div>}

        <div className="ai-privacy-note"><ShieldCheck size={15} /><p>Codex owns sign-in, refresh, and logout. Lethe sends only the prompt and structured output schema to the companion; command and file tools are disabled.</p></div>

        <div className="modal-actions">
          <button className="secondary-action" onClick={onClose} type="button">Close</button>
          {connected ? (
            <button className="secondary-action disconnect-action" disabled={busy} onClick={onDisconnect} type="button"><LogOut size={16} /> Disconnect</button>
          ) : services.codex && connection.status !== "offline" && connection.status !== "connecting" ? (
            <button className="primary-action" disabled={busy} onClick={onConnect} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Bot size={17} />} Connect ChatGPT</button>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function normaliseJournalEntry(row: Record<string, unknown>): JournalEntry {
  const reflection = row.reflection && typeof row.reflection === "object"
    ? row.reflection as JournalReflection
    : null;
  const memoryIds = Array.isArray(row.memoryIds)
    ? row.memoryIds.filter((id): id is string => typeof id === "string")
    : Array.isArray(row.memory_ids)
      ? row.memory_ids.filter((id): id is string => typeof id === "string")
      : [];

  return {
    id: String(row.id),
    title: typeof row.title === "string" ? row.title : "Journal entry",
    content: typeof row.content === "string" ? row.content : typeof row.body === "string" ? row.body : "",
    sourceDate: typeof row.sourceDate === "string" ? row.sourceDate : typeof row.source_date === "string" ? row.source_date : localDateKey(),
    reflection,
    contentRevision: Number(row.contentRevision ?? row.content_revision ?? 1),
    reflectedRevision: row.reflectedRevision == null && row.reflected_revision == null ? null : Number(row.reflectedRevision ?? row.reflected_revision),
    memoryIds,
    createdAt: typeof row.createdAt === "string" ? row.createdAt : typeof row.created_at === "string" ? row.created_at : new Date().toISOString(),
    updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : typeof row.updated_at === "string" ? row.updated_at : new Date().toISOString(),
  };
}

function sampleJournalEntries(): JournalEntry[] {
  const now = new Date();
  now.setHours(18, 40, 0, 0);
  const day = localDateKey(now);
  return [{
    id: "sample-journal-entry",
    title: "A moment from today",
    content: "I was asked to lead the next project. My first instinct was to say no, but I kept thinking about it afterward. I may want the responsibility more than I want to admit.",
    sourceDate: day,
    reflection: {
      summary: "The hesitation and the interest are both useful information.",
      observation: "You reacted to the public commitment before you had time to consider the work itself.",
      lesson: "“I do not want to lead” may be broader than what this moment actually shows.",
      nextStep: "Ask what the role would involve for one month before deciding whether it fits.",
      memoryCandidate: {
        claim: "I may be open to leading when the scope is clear.",
        detail: "Interest can appear after the pressure of an immediate answer passes.",
        kind: "goal",
        temporalScope: "situational",
        confidence: 0.64,
        firstSeenAt: day,
        lastConfirmedAt: day,
        reviewAt: null,
        context: "Project leadership with a defined trial period.",
        evidence: [{ excerpt: "I kept thinking about it afterward.", observedAt: day, relationship: "supports" }],
      },
    },
    contentRevision: 1,
    reflectedRevision: 1,
    memoryIds: [],
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  }];
}

export function LetheApp({ services }: { services: Services }) {
  const [authStatus, setAuthStatus] = useState<AuthStatus>(services.supabase ? "checking" : "unconfigured");
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [memories, setMemories] = useState<LetheMemory[]>([]);
  const [profileMode, setProfileMode] = useState<ProfileMode>(services.supabase ? "connecting" : "example");
  const [lensId, setLensId] = useState<string | null>(null);
  const [adviceEntries, setAdviceEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [composerMode, setComposerMode] = useState<ComposerMode>("journal");
  const [contextEntryId, setContextEntryId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [reflectingIds, setReflectingIds] = useState<string[]>([]);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [history, setHistory] = useState<CrossingHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importDraft, setImportDraft] = useState<ImportDraft | null>(null);
  const [importing, setImporting] = useState(false);
  const [memorySaving, setMemorySaving] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [passwordResetOpen, setPasswordResetOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [deviceLogin, setDeviceLogin] = useState<CodexDeviceLogin | null>(null);
  const [aiConnection, setAiConnection] = useState<AiConnection>(() => ({
    connected: false,
    status: services.codex ? "checking" : services.openai ? "api" : "unavailable",
  }));
  const [toast, setToast] = useState<string | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);
  const authEpoch = useRef(0);
  const authIdentity = useRef<string | null | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const clearPrivateState = useCallback(() => {
    authEpoch.current += 1;
    setUserProfile(null);
    setJournalEntries([]);
    setMemories([]);
    setLensId(null);
    setAdviceEntries([]);
    setHistory([]);
    setDraft("");
    setComposerMode("journal");
    setContextEntryId(null);
    setHistoryOpen(false);
    setMemoryOpen(false);
    setImportOpen(false);
    setImportDraft(null);
    setAccountOpen(false);
    setAiOpen(false);
    setDeviceLogin(null);
    setProfileMode("connecting");
    setAiConnection({
      connected: false,
      status: services.codex ? "disconnected" : services.openai ? "api" : "unavailable",
    });
  }, [services.codex, services.openai]);

  useEffect(() => {
    if (!services.supabase) return;
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      const timer = window.setTimeout(() => setAuthStatus("unconfigured"), 0);
      return () => window.clearTimeout(timer);
    }

    let active = true;
    let authEventSeen = false;
    const applyUser = (nextUser: User | null) => {
      if (!active) return;
      const nextIdentity = nextUser?.id ?? null;
      if (authIdentity.current === nextIdentity) {
        setUser(nextUser);
        setAuthStatus(nextUser ? "signed_in" : "signed_out");
        return;
      }
      authIdentity.current = nextIdentity;
      clearPrivateState();
      setUser(nextUser);
      setPreviewMode(false);
      setAuthStatus(nextUser ? "signed_in" : "signed_out");
    };

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      authEventSeen = true;
      applyUser(session?.user ?? null);
    });
    void supabase.auth.getUser().then(({ data }) => {
      if (!authEventSeen) applyUser(data.user ?? null);
    }).catch(() => {
      if (!authEventSeen) applyUser(null);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [clearPrivateState, services.supabase]);

  useEffect(() => {
    if (authStatus !== "signed_in") return;
    const timer = window.setTimeout(() => {
      const params = new URL(window.location.href).searchParams;
      if (params.get("reset") === "1") setPasswordResetOpen(true);
      if (params.get("verified") === "1") notify("Email confirmed. Your private journal is ready.");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authStatus, notify]);

  const refreshAiConnection = useCallback(async (waitingForLogin = false) => {
    if (authStatus !== "signed_in" || !user) {
      setAiConnection({ connected: false, status: services.codex ? "disconnected" : services.openai ? "api" : "unavailable" });
      return false;
    }
    const requestEpoch = authEpoch.current;
    if (!services.codex) {
      setAiConnection({ connected: false, status: services.openai ? "api" : "unavailable" });
      return false;
    }
    try {
      const response = await fetch("/api/codex/account", { cache: "no-store" });
      const data = await response.json() as CodexAccount & { error?: string; code?: string };
      if (requestEpoch !== authEpoch.current) return false;
      if (response.ok && data.connected) {
        setAiConnection({ ...data, status: "connected", error: null });
        if (waitingForLogin) {
          setDeviceLogin(null);
          notify("ChatGPT subscription connected");
        }
        return true;
      }
      if (response.ok) {
        setAiConnection({ ...data, connected: false, status: waitingForLogin ? "connecting" : services.openai ? "api" : "disconnected", error: data.login?.status === "error" ? data.login.error : null });
        return false;
      }
      setAiConnection({ connected: false, status: services.openai ? "api" : data.code === "codex_gateway_offline" ? "offline" : "unavailable", error: data.error || null });
      return false;
    } catch {
      if (requestEpoch !== authEpoch.current) return false;
      setAiConnection({ connected: false, status: services.openai ? "api" : "offline", error: "The local ChatGPT companion is not running." });
      return false;
    }
  }, [authStatus, notify, services.codex, services.openai, user]);

  useEffect(() => {
    if (authStatus !== "signed_in" || !user) return;
    const timer = window.setTimeout(() => void refreshAiConnection(), 0);
    return () => window.clearTimeout(timer);
  }, [authStatus, refreshAiConnection, user]);

  useEffect(() => {
    if (!aiOpen || authStatus !== "signed_in") return;
    const timer = window.setTimeout(() => void refreshAiConnection(), 0);
    return () => window.clearTimeout(timer);
  }, [aiOpen, authStatus, refreshAiConnection]);

  useEffect(() => {
    if (!deviceLogin || authStatus !== "signed_in") return;
    const timer = window.setInterval(() => void refreshAiConnection(true), 2_000);
    return () => window.clearInterval(timer);
  }, [authStatus, deviceLogin, refreshAiConnection]);

  const startChatGptLogin = async () => {
    if (aiBusy || authStatus !== "signed_in" || !user) return;
    setAiBusy(true);
    setAiConnection((current) => ({ ...current, status: "connecting", error: null }));
    try {
      const response = await fetch("/api/codex/login", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "ChatGPT sign-in could not start.");
      setDeviceLogin(data as CodexDeviceLogin);
    } catch (error) {
      const message = error instanceof Error ? error.message : "ChatGPT sign-in could not start.";
      setAiConnection((current) => ({ ...current, status: services.openai ? "api" : "offline", error: message }));
    } finally {
      setAiBusy(false);
    }
  };

  const disconnectChatGpt = async () => {
    if (aiBusy || authStatus !== "signed_in" || !user) return;
    setAiBusy(true);
    try {
      const response = await fetch("/api/codex/logout", { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "ChatGPT could not be disconnected.");
      setDeviceLogin(null);
      setAiConnection({ connected: false, status: services.openai ? "api" : "disconnected" });
      notify("ChatGPT disconnected");
    } catch (error) {
      notify(error instanceof Error ? error.message : "ChatGPT could not be disconnected.");
    } finally {
      setAiBusy(false);
    }
  };

  const refreshHistory = useCallback(async () => {
    if (!services.supabase || authStatus !== "signed_in" || !user) return;
    const requestEpoch = authEpoch.current;
    try {
      const response = await fetch("/api/crossings", { cache: "no-store" });
      const data = await response.json();
      if (requestEpoch === authEpoch.current && response.ok && Array.isArray(data.crossings)) setHistory(data.crossings);
    } catch {
      // Advice history is supplementary to the journal.
    }
  }, [authStatus, services.supabase, user]);

  const refreshProfile = useCallback(async () => {
    if (!services.supabase || authStatus !== "signed_in" || !user) return false;
    const requestEpoch = authEpoch.current;
    setProfileMode((current) => current === "live" || current === "empty" ? current : "connecting");
    try {
      const [memoryResponse, profileResponse, journalResponse] = await Promise.all([
        fetch("/api/memories", { cache: "no-store" }),
        fetch("/api/profile", { cache: "no-store" }),
        fetch("/api/journal", { cache: "no-store" }),
      ]);
      const [memoryData, profileData, journalData] = await Promise.all([memoryResponse.json(), profileResponse.json(), journalResponse.json()]);
      if (requestEpoch !== authEpoch.current) return false;
      if (!memoryResponse.ok || !Array.isArray(memoryData.memories)) throw new Error(memoryData.error || "Patterns are unavailable");
      if (!profileResponse.ok || !profileData.profile) throw new Error(profileData.error || "Account profile unavailable");
      if (!journalResponse.ok || !Array.isArray(journalData.entries)) throw new Error(journalData.error || "Journal unavailable");

      const savedMemories = memoryData.memories.map((row: Record<string, unknown>) => normaliseDatabaseMemory(row));
      const savedEntries = journalData.entries.map((row: Record<string, unknown>) => normaliseJournalEntry(row));
      setUserProfile(profileData.profile as UserProfile);
      setMemories(savedMemories);
      setJournalEntries(savedEntries);
      setLensId((current) => savedMemories.some((memory: LetheMemory) => memory.id === current && memory.status !== "released")
        ? current
        : (savedMemories.find((memory: LetheMemory) => memory.reviewAt && memory.status !== "released") ?? savedMemories.find((memory: LetheMemory) => memory.status !== "released"))?.id ?? null);
      setProfileMode(savedEntries.length || savedMemories.length ? "live" : "empty");
      await refreshHistory();
      return true;
    } catch {
      if (requestEpoch === authEpoch.current) {
        setJournalEntries([]);
        setMemories([]);
        setLensId(null);
        setProfileMode("error");
      }
      return false;
    }
  }, [authStatus, refreshHistory, services.supabase, user]);

  useEffect(() => {
    if (authStatus !== "signed_in" || !user) return;
    const timer = window.setTimeout(() => void refreshProfile(), 0);
    return () => window.clearTimeout(timer);
  }, [authStatus, refreshProfile, user]);

  useEffect(() => {
    if (composerMode !== "ask" || !adviceEntries.length) return;
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [adviceEntries, composerMode]);

  const activeMemories = useMemo(() => memories.filter((memory) => memory.status !== "released"), [memories]);
  const lensMemory = activeMemories.find((memory) => memory.id === lensId) ?? activeMemories[0] ?? null;
  const contextEntry = journalEntries.find((entry) => entry.id === contextEntryId) ?? null;
  const aiReady = authStatus === "signed_in" && (aiConnection.status === "connected" || aiConnection.status === "api");
  const journalGroups = useMemo(() => {
    const groups = new Map<string, JournalEntry[]>();
    for (const entry of journalEntries) {
      const list = groups.get(entry.sourceDate) ?? [];
      list.push(entry);
      groups.set(entry.sourceDate, list);
    }
    return Array.from(groups.entries());
  }, [journalEntries]);

  const reflectOnEntry = async (entry: JournalEntry, quiet = false) => {
    if (!aiReady || reflectingIds.includes(entry.id)) return;
    setReflectingIds((current) => [...current, entry.id]);
    try {
      const response = await fetch(`/api/journal/${entry.id}/reflect`, { method: "POST" });
      const data = await response.json();
      if (!response.ok || !data.entry) {
        if (data.code === "codex_auth_required" || data.code === "codex_gateway_offline") setAiOpen(true);
        throw new Error(data.error || "Reflection could not finish");
      }
      const reflected = normaliseJournalEntry(data.entry as Record<string, unknown>);
      setJournalEntries((current) => current.map((item) => item.id === reflected.id ? reflected : item));
    } catch (error) {
      if (!quiet) notify(error instanceof Error ? error.message : "Reflection could not finish");
      else notify("Your entry is safe. Reflection can be added later.");
    } finally {
      setReflectingIds((current) => current.filter((id) => id !== entry.id));
    }
  };

  const saveJournalEntry = async () => {
    const content = draft.trim();
    if (!content || sending) return;
    if (authStatus !== "signed_in" || !user) {
      setPreviewMode(false);
      return;
    }
    setSending(true);
    try {
      const today = localDateKey();
      const response = await fetch("/api/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, sourceDate: today }),
      });
      const data = await response.json();
      if (!response.ok || !data.entry) throw new Error(data.error || "This entry could not be saved");
      const saved = normaliseJournalEntry(data.entry as Record<string, unknown>);
      setJournalEntries((current) => [saved, ...current]);
      setDraft("");
      if (!userProfile?.onboardingCompleted) {
        void fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ onboardingCompleted: true }) });
      }
      notify(aiReady ? "Saved to today. Looking for one useful reflection…" : "Saved to today");
      if (aiReady) void reflectOnEntry(saved, true);
    } catch (error) {
      notify(error instanceof Error ? error.message : "This entry could not be saved");
    } finally {
      setSending(false);
    }
  };

  const promotePattern = async (entry: JournalEntry) => {
    const candidate = entry.reflection?.memoryCandidate;
    if (!candidate || promotingId) return;
    if (authStatus !== "signed_in") {
      setPreviewMode(false);
      return;
    }
    setPromotingId(entry.id);
    try {
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: entry.id, sourceRevision: entry.contentRevision, memories: [candidate] }),
      });
      const data = await response.json();
      if (!response.ok || !data.saved) throw new Error(data.error || "This pattern could not be kept");
      await refreshProfile();
      notify("Pattern kept. You can revise or release it anytime.");
    } catch (error) {
      notify(error instanceof Error ? error.message : "This pattern could not be kept");
    } finally {
      setPromotingId(null);
    }
  };

  const askLethe = async (rawQuestion?: string) => {
    const question = (rawQuestion ?? draft).trim();
    if (!question || sending) return;
    if (authStatus !== "signed_in" || !user) {
      setPreviewMode(false);
      return;
    }
    if (!aiReady) {
      setAiOpen(true);
      return;
    }
    const journalContext = contextEntry?.content ?? null;
    const entryId = crypto.randomUUID();
    setAdviceEntries((current) => [...current, { id: entryId, kind: "advice", question, journalContext, status: "loading", recommendation: null, createdAt: new Date().toISOString() }]);
    setDraft("");
    setContextEntryId(null);
    setSending(true);
    try {
      const response = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, memories: activeMemories, journalContext }),
      });
      const data = await response.json();
      if (!response.ok || !data.recommendation) {
        if (data.code === "codex_auth_required" || data.code === "codex_gateway_offline") setAiOpen(true);
        throw new Error(data.error || "The perspective could not finish");
      }
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "complete", recommendation: data.recommendation } as ChatEntry : item));
    } catch (error) {
      const message = error instanceof Error ? error.message : "The perspective could not finish";
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "error", error: message } as ChatEntry : item));
    } finally {
      setSending(false);
    }
  };

  const runCrossing = async (question: string) => {
    if (!question || sending || !lensMemory || authStatus !== "signed_in") return;
    const entryId = crypto.randomUUID();
    setAdviceEntries((current) => [...current, { id: entryId, kind: "crossing", question, memoryId: lensMemory.id, status: "loading", result: null, createdAt: new Date().toISOString() }]);
    setSending(true);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, memoryIds: memories.map((memory) => memory.id), releasedMemoryIds: [lensMemory.id], demo: false }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "The perspective check could not finish");
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "complete", result: data } as ChatEntry : item));
      if (data.persisted) await refreshHistory();
    } catch (error) {
      const message = error instanceof Error ? error.message : "The perspective check could not finish";
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "error", error: message } as ChatEntry : item));
    } finally {
      setSending(false);
    }
  };

  const askAboutEntry = (entry: JournalEntry) => {
    setComposerMode("ask");
    setContextEntryId(entry.id);
    setDraft("What should I pay attention to or try next after this?");
    window.setTimeout(() => composerRef.current?.focus(), 0);
  };

  const persistMemoryChange = async (memory: LetheMemory, status: MemoryStatus) => {
    if (profileMode !== "live" || authStatus !== "signed_in") return;
    setMemorySaving(true);
    try {
      const response = await fetch(`/api/memories/${memory.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pattern could not be updated");
      await refreshProfile();
      notify(status === "active" ? "Pattern restored" : "Pattern set down");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Pattern could not be updated");
    } finally {
      setMemorySaving(false);
    }
  };

  const extractConversation = async (title: string, text: string) => {
    if (authStatus !== "signed_in") return;
    setImporting(true);
    try {
      const response = await fetch("/api/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, text, sourceDate: null }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Import failed");
      const extracted = (data.memories as Array<Partial<LetheMemory> & Record<string, unknown>>).map((memory) => normaliseExtractedMemory(memory, title));
      setImportDraft({ title, memories: extracted });
    } catch (error) {
      notify(error instanceof Error ? error.message : "The import could not finish");
    } finally {
      setImporting(false);
    }
  };

  const saveImportedMemories = async (approved: LetheMemory[]) => {
    if (!importDraft || authStatus !== "signed_in") return;
    setImporting(true);
    try {
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: { title: importDraft.title, sourceType: "conversation", sourceDate: null }, memories: approved.map(serialiseMemory) }),
      });
      const data = await response.json();
      if (!response.ok || !data.saved) throw new Error(data.error || "Approved patterns could not be saved");
      await refreshProfile();
      setImportDraft(null);
      setImportOpen(false);
      notify(`${approved.length} ${approved.length === 1 ? "pattern" : "patterns"} added`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Approved patterns could not be saved");
    } finally {
      setImporting(false);
    }
  };

  const openJournal = useCallback(() => {
    if (authStatus !== "signed_in") {
      setPreviewMode(false);
      return;
    }
    setMemoryOpen(false);
    setComposerMode("journal");
    setContextEntryId(null);
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }, [authStatus]);

  const openImport = useCallback(() => {
    if (authStatus !== "signed_in") {
      setPreviewMode(false);
      return;
    }
    setMemoryOpen(false);
    setImportOpen(true);
  }, [authStatus]);

  const startNewAsk = useCallback(() => {
    setAdviceEntries([]);
    setHistoryOpen(false);
    setDraft("");
    setContextEntryId(null);
    setComposerMode("ask");
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }, []);

  const openHistoryItem = (item: CrossingHistoryItem) => {
    if (!item.kept || !item.released) return;
    setAdviceEntries([{ id: item.id, kind: "crossing", question: item.question, memoryId: item.releasedMemoryIds[0] ?? null, status: "complete", result: { kept: item.kept, released: item.released, receipt: item.comparison, mode: "live", crossingId: item.id, persisted: true }, createdAt: item.createdAt }]);
    setComposerMode("ask");
    setHistoryOpen(false);
  };

  const enterPreview = () => {
    setPreviewMode(true);
    setJournalEntries(sampleJournalEntries());
    setMemories(demoMemories);
    setLensId(demoMemories[0].id);
    setProfileMode("example");
    setHistory([]);
    setAdviceEntries([]);
    setComposerMode("journal");
    setAiConnection({ connected: false, status: "unavailable" });
  };

  const signOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || accountBusy) return;
    setAccountBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "local" });
    setAccountBusy(false);
    if (error) notify(error.message);
  };

  const saveDisplayName = async (displayName: string) => {
    const response = await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName }) });
    const data = await response.json();
    if (!response.ok || !data.profile) throw new Error(data.error || "Name could not be saved.");
    setUserProfile(data.profile as UserProfile);
    notify("Display name updated");
  };

  const finishPasswordReset = () => {
    setPasswordResetOpen(false);
    const url = new URL(window.location.href);
    url.searchParams.delete("reset");
    url.searchParams.delete("verified");
    url.searchParams.delete("authError");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    notify("Password updated");
  };

  const switchMode = (mode: ComposerMode) => {
    if (mode === "remember") return;
    setComposerMode(mode);
    if (mode === "journal") setContextEntryId(null);
    window.setTimeout(() => composerRef.current?.focus(), 0);
  };

  const submitComposer = () => {
    if (composerMode === "journal") void saveJournalEntry();
    else if (composerMode === "ask") void askLethe();
  };

  const aiLabel = aiConnection.status === "connected"
    ? aiConnection.planType ? `ChatGPT ${aiConnection.planType}` : "ChatGPT connected"
    : aiConnection.status === "api" ? "OpenAI API" : aiConnection.status === "checking" || aiConnection.status === "connecting" ? "Checking AI" : aiConnection.status === "offline" ? "Start companion" : "Connect ChatGPT";
  const displayName = userProfile?.displayName
    || (typeof user?.user_metadata?.display_name === "string" ? user.user_metadata.display_name : null)
    || (typeof user?.user_metadata?.name === "string" ? user.user_metadata.name : null)
    || user?.email?.split("@")[0]
    || "friend";
  const accountInitial = displayName.trim().charAt(0).toUpperCase() || "L";
  const dateLabel = new Intl.DateTimeFormat("en", { weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const firstName = displayName.trim().split(/\s+/)[0];
  const profileError = authStatus === "signed_in" && profileMode === "error";

  if (authStatus === "checking") {
    return <main className="auth-shell auth-shell--loading"><div className="auth-loading"><span><Waves size={22} /></span><RefreshCw className="spin" size={18} /><p>Opening your private Lethe journal…</p></div></main>;
  }

  if (!user && !previewMode) return <AuthGate configured={authStatus !== "unconfigured"} onPreview={enterPreview} />;

  return (
    <div className="journal-app">
      <header className="journal-header">
        <div className="journal-header__left">
          <button aria-label="Open past advice" className="icon-button" onClick={() => setHistoryOpen(true)} type="button"><Menu size={21} /></button>
          <button className="journal-brand" onClick={openJournal} type="button"><AssistantMark /><span><strong>Lethe</strong><small>A private journal for noticing what shapes you</small></span></button>
        </div>
        <div className="journal-header__right">
          <button className="patterns-button" onClick={() => setMemoryOpen(true)} type="button"><Waves size={16} /><span>Patterns</span><small>{activeMemories.length}</small></button>
          <button aria-label={user ? "Open your account" : "Sign in"} className="account-button" onClick={() => user ? setAccountOpen(true) : setPreviewMode(false)} type="button">{user ? accountInitial : <UserRound size={17} />}</button>
        </div>
      </header>

      <main className="journal-main">
        <div className="journal-scroll">
          <div className="journal-page">
            <section className="journal-welcome">
              <p><CalendarDays size={15} /> {dateLabel}</p>
              <h1>{profileError ? "Your journal didn’t load." : `What stayed with you today${user ? `, ${firstName}` : ""}?`}</h1>
              <span>{profileError ? "Your account is safe. Try loading your private entries again." : "Write the moment as it happened. You do not need to turn it into a lesson yet."}</span>
              {profileError && <button className="text-action" onClick={() => void refreshProfile()} type="button"><RefreshCw size={15} /> Try loading again</button>}
            </section>

            <section className="journal-capture" aria-label={composerMode === "journal" ? "Add to today" : "Ask Lethe"}>
              <div className="capture-tabs" role="tablist" aria-label="Choose what to do">
                <button aria-selected={composerMode === "journal"} onClick={() => switchMode("journal")} role="tab" type="button"><Feather size={16} /> Add to today</button>
                <button aria-selected={composerMode === "ask"} onClick={() => switchMode("ask")} role="tab" type="button"><Compass size={16} /> Ask Lethe</button>
              </div>

              <div className="capture-heading">
                <strong>{composerMode === "journal" ? "What happened?" : "What would you like perspective on?"}</strong>
                <span>{composerMode === "journal" ? "A few honest lines are enough." : "You’ll get a clear suggestion, not a conversation to manage."}</span>
              </div>

              {composerMode === "ask" && contextEntry && (
                <div className="journal-context-chip"><Feather size={14} /><span>Using your entry from {formatRelativeDate(contextEntry.createdAt)}</span><button aria-label="Remove journal context" onClick={() => setContextEntryId(null)} type="button"><X size={15} /></button></div>
              )}

              <textarea
                aria-label={composerMode === "journal" ? "What happened today" : "Question for Lethe"}
                disabled={sending || profileMode === "connecting"}
                maxLength={composerMode === "journal" ? 10_000 : 1_000}
                onChange={(event) => {
                  setDraft(event.target.value);
                  event.target.style.height = "auto";
                  event.target.style.height = `${Math.min(event.target.scrollHeight, 220)}px`;
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    submitComposer();
                  }
                }}
                placeholder={composerMode === "journal" ? "Write the moment as it happened…" : "What are you deciding, avoiding, or trying to understand?"}
                ref={composerRef}
                rows={3}
                value={draft}
              />

              <div className="capture-footer">
                <div>
                  {composerMode === "journal" ? (
                    <button className="capture-secondary" onClick={openImport} type="button"><FileUp size={15} /> Import an old note</button>
                  ) : activeMemories.length > 0 ? (
                    <button className="capture-secondary" onClick={() => setMemoryOpen(true)} type="button"><Waves size={15} /> {activeMemories.length} approved {activeMemories.length === 1 ? "pattern" : "patterns"}</button>
                  ) : <span className="capture-footnote">No pattern is required to ask.</span>}
                </div>
                <button className="capture-submit" disabled={!draft.trim() || sending || profileMode === "connecting"} onClick={submitComposer} type="button">
                  {sending ? <RefreshCw className="spin" size={17} /> : composerMode === "journal" ? <Feather size={17} /> : <ArrowUp size={17} />}
                  {!user ? "Sign in to continue" : composerMode === "journal" ? aiReady ? "Save & reflect" : "Save entry" : "Get perspective"}
                </button>
              </div>
              <p className="capture-privacy"><ShieldCheck size={14} /> {composerMode === "journal" ? "Your entry stays private. It becomes a pattern only if you approve it." : "Lethe treats your journal and patterns as context, not unquestionable truth."}</p>
            </section>

            {previewMode && <div className="preview-banner"><BookOpen size={16} /><span>This is a sample journal. Sign in when you’re ready to make it yours.</span><button onClick={() => setPreviewMode(false)} type="button">Sign in</button></div>}
            {authStatus === "signed_in" && composerMode === "ask" && !aiReady && <div className="connection-banner"><Bot size={17} /><span>Connect ChatGPT to get a private reflection. Journal entries can still be saved without AI.</span><button onClick={() => setAiOpen(true)} type="button">Connect</button></div>}

            {composerMode === "journal" ? (
              <section className="journal-timeline" aria-label="Journal entries">
                {profileMode === "connecting" ? (
                  <div className="journal-loading"><RefreshCw className="spin" size={18} /><span>Opening your recent entries…</span></div>
                ) : journalGroups.length ? journalGroups.map(([day, dayEntries]) => (
                  <section className="journal-day" key={day}>
                    <div className="journal-day__heading"><span>{formatRelativeDate(`${day}T12:00:00`)}</span><small>{formatDate(day)}</small></div>
                    <div className="journal-day__entries">
                      {dayEntries.map((entry) => <JournalEntryCard aiReady={aiReady} entry={entry} key={entry.id} onAsk={askAboutEntry} onPromote={promotePattern} onReflect={(item) => void reflectOnEntry(item)} promoting={promotingId === entry.id} reflecting={reflectingIds.includes(entry.id)} />)}
                    </div>
                  </section>
                )) : !profileError ? (
                  <div className="journal-empty-state"><span><Feather size={21} /></span><h2>Your day is still unwritten.</h2><p>Start with one moment you keep replaying, however small.</p></div>
                ) : null}
              </section>
            ) : (
              <section className="advice-workspace" aria-label="Lethe advice">
                {!adviceEntries.length ? (
                  <div className="ask-starters">
                    <div><Compass size={19} /><span><strong>A good question is specific.</strong><small>Lethe can help with a decision, a recurring reaction, or one next step.</small></span></div>
                    <div className="ask-starter-list">
                      {starterPrompts.map((prompt) => <button disabled={sending} key={prompt} onClick={() => void askLethe(prompt)} type="button">{prompt}<ChevronRight size={15} /></button>)}
                    </div>
                  </div>
                ) : (
                  <div className="advice-list">
                    {adviceEntries.map((entry) => entry.kind === "advice"
                      ? <AdviceCard canCheckPerspective={Boolean(lensMemory) && entry.status === "complete"} entry={entry} key={entry.id} onCheckPerspective={(question) => void runCrossing(question)} />
                      : entry.kind === "crossing"
                        ? <div className="perspective-result" key={entry.id}><CrossingMessage entry={entry} example={false} memories={memories} /></div>
                        : null)}
                    <div ref={endRef} />
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </main>

      <HistoryDrawer history={history} onClose={() => setHistoryOpen(false)} onNewChat={startNewAsk} onSelect={openHistoryItem} open={historyOpen} />
      <MemoryDrawer memories={memories} onChangeStatus={persistMemoryChange} onClose={() => setMemoryOpen(false)} onImport={openImport} onLog={openJournal} onSelect={setLensId} open={memoryOpen} profileMode={profileMode} saving={memorySaving} selectedId={lensMemory?.id ?? null} />
      <ImportDialog aiReady={aiReady} busy={importing} draft={importDraft} key={importDraft ? "review" : "paste"} onBack={() => setImportDraft(null)} onClose={() => { setImportOpen(false); setImportDraft(null); }} onExtract={extractConversation} onSave={saveImportedMemories} open={importOpen} />
      <AiConnectionDialog busy={aiBusy} connection={aiConnection} deviceLogin={deviceLogin} onClose={() => setAiOpen(false)} onConnect={() => void startChatGptLogin()} onDisconnect={() => void disconnectChatGpt()} open={aiOpen} services={services} />
      {user && <AccountDialog aiConnected={aiConnection.status === "connected"} aiLabel={aiLabel} busy={accountBusy} displayName={displayName} memoryCount={activeMemories.length} onClose={() => setAccountOpen(false)} onOpenAi={() => { setAccountOpen(false); setAiOpen(true); }} onSaveName={saveDisplayName} onSignOut={signOut} open={accountOpen} user={user} />}
      <PasswordResetDialog onComplete={finishPasswordReset} open={passwordResetOpen && Boolean(user)} />
      {toast && <div className="app-toast" role="status"><Check size={16} /> {toast}</div>}
    </div>
  );
}
