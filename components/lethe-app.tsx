"use client";

import type { User } from "@supabase/supabase-js";
import {
  ArrowUp,
  Bot,
  BookOpen,
  Check,
  ChevronDown,
  Clock3,
  Copy,
  ExternalLink,
  FileText,
  FileUp,
  History,
  Info,
  LogOut,
  Menu,
  MessageSquarePlus,
  Paperclip,
  PencilLine,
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
type ComposerMode = "ask" | "remember";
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
      kind: "crossing";
      question: string;
      memoryId: string | null;
      status: "loading" | "complete" | "error";
      result: CrossingResponse | null;
      error?: string;
      createdAt: string;
    }
  | {
      id: string;
      kind: "memory";
      text: string;
      status: "loading" | "complete" | "error";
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
  const date = new Date(value);
  const today = new Date();
  const days = Math.floor((today.getTime() - date.getTime()) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return new Intl.DateTimeFormat("en", { day: "numeric", month: "short" }).format(date);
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
          <p>Looking at the decision and the memory behind it…</p>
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
            <span><Sparkles size={15} /> Memory check</span>
            <strong>{receipt.sensitivityScore}<small>/100</small></strong>
          </div>
          <p>
            {highSensitivity
              ? <>This answer moved when I set aside <q>{lens?.claim || "one stored belief"}</q></>
              : <>The advice stayed mostly stable without <q>{lens?.claim || "the tested belief"}</q></>}
          </p>
          <button aria-expanded={expanded} onClick={() => setExpanded((current) => !current)} type="button">
            {expanded ? "Hide the comparison" : "See what changed"}
            <ChevronDown className={expanded ? "rotate" : ""} size={16} />
          </button>
        </section>

        {expanded && (
          <section className="comparison-inline">
            <div className="comparison-inline__summary">
              <span>Lethe test</span>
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

function MemoryLogMessage({ entry }: { entry: Extract<ChatEntry, { kind: "memory" }> }) {
  return (
    <div className="assistant-row">
      <AssistantMark />
      <div className={`memory-log-result memory-log-result--${entry.status}`}>
        {entry.status === "loading" ? <RefreshCw className="spin" size={17} /> : entry.status === "complete" ? <Check size={17} /> : <Info size={17} />}
        <div>
          <strong>{entry.status === "loading" ? "Saving this memory…" : entry.status === "complete" ? "Added to your memory" : "I couldn’t save that"}</strong>
          <p>{entry.status === "error" ? entry.error : entry.status === "complete" ? "I’ll use it in future answers, and you can revise it from the memory drawer." : "Only this note—not the whole chat—will be saved as a memory."}</p>
        </div>
      </div>
    </div>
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
      <aside className="drawer drawer--history" aria-label="Recent chats" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer__header">
          <div><span>Lethe</span><h2>Recent chats</h2></div>
          <button aria-label="Close recent chats" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        <button className="new-chat-button" onClick={onNewChat} type="button"><MessageSquarePlus size={18} /> New chat</button>
        <div className="history-drawer-list">
          {history.length ? history.map((item) => (
            <button disabled={!item.kept || !item.released} key={item.id} onClick={() => onSelect(item)} type="button">
              <span>{item.question}</span>
              <small>{formatRelativeDate(item.createdAt)} · memory shift {item.sensitivityScore}</small>
            </button>
          )) : (
            <div className="drawer-empty"><Clock3 size={22} /><p>Your saved decisions will appear here. The list stays out of sight until you need it.</p></div>
          )}
        </div>
        <p className="drawer-footnote"><History size={15} /> Only saved comparisons appear here.</p>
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
      <aside className="drawer drawer--memory" aria-label="Memory" onMouseDown={(event) => event.stopPropagation()}>
        <div className="drawer__header">
          <div><span>Your context</span><h2>Memory</h2></div>
          <button aria-label="Close memory" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        <p className="drawer-intro">Pick one belief for Lethe to quietly test when you ask for advice.</p>
        <div className="memory-drawer-actions">
          <button onClick={onLog} type="button"><Plus size={17} /> Add a note</button>
          <button onClick={onImport} type="button"><FileUp size={17} /> Import</button>
        </div>
        <div className="memory-drawer-list">
          {memories.map((memory) => {
            const selected = memory.id === selectedId;
            const released = memory.status === "released";
            return (
              <article className={`${selected ? "memory-drawer-item--selected" : ""} ${released ? "memory-drawer-item--released" : ""}`} key={memory.id}>
                <button aria-pressed={selected} disabled={released} onClick={() => onSelect(memory.id)} type="button">
                  <span className="memory-radio"><span /></span>
                  <span>
                    <strong>{memory.claim}</strong>
                    <small>{memory.kind} · {Math.round(memory.confidence * 100)}% confidence</small>
                  </span>
                </button>
                {selected && (
                  <div className="memory-drawer-detail">
                    <p>{memory.context || memory.detail}</p>
                    {memory.evidence[0] && <blockquote>“{memory.evidence[0].excerpt}”<cite>{memory.evidence[0].sourceTitle} · {formatDate(memory.evidence[0].observedAt)}</cite></blockquote>}
                    {profileMode === "live" && (
                      <button disabled={saving} onClick={() => onChangeStatus(memory, "released")} type="button"><Trash2 size={15} /> Stop using this memory</button>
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
        {profileMode !== "live" && <p className="sample-memory-note"><BookOpen size={16} /> These are example memories. Add a note after your private profile connects.</p>}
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
          <div><span>Memory import</span><h2>{draft ? "Choose what to keep" : "Bring in useful context"}</h2></div>
          <button aria-label="Close import" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        {!draft ? (
          <>
            <p className="modal-intro">Paste an old AI conversation or note. Lethe proposes memories; nothing is saved until you approve it.</p>
            {!aiReady && <div className="inline-warning"><Info size={17} /><p>Conversation extraction needs ChatGPT or an OpenAI API key. You can still add a memory directly from the chat composer.</p></div>}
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
              <button className="primary-action" disabled={busy || !aiReady || text.trim().length < 20} onClick={() => onExtract(title.trim(), text.trim())} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Sparkles size={17} />} Find memories</button>
            </div>
          </>
        ) : (
          <>
            <p className="modal-intro">Select only the claims you want Lethe to carry into future conversations.</p>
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
              <button className="primary-action" disabled={busy || !approved.length} onClick={() => onSave(approved)} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Check size={17} />} Save {approved.length || ""} {approved.length === 1 ? "memory" : "memories"}</button>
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

export function LetheApp({ services }: { services: Services }) {
  const [authStatus, setAuthStatus] = useState<AuthStatus>(services.supabase ? "checking" : "unconfigured");
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [previewMode, setPreviewMode] = useState(false);
  const [memories, setMemories] = useState<LetheMemory[]>([]);
  const [profileMode, setProfileMode] = useState<ProfileMode>(services.supabase ? "connecting" : "example");
  const [lensId, setLensId] = useState<string | null>(null);
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [draft, setDraft] = useState("");
  const [composerMode, setComposerMode] = useState<ComposerMode>("ask");
  const [sending, setSending] = useState(false);
  const [history, setHistory] = useState<CrossingHistoryItem[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [composerMenuOpen, setComposerMenuOpen] = useState(false);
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
    setMemories([]);
    setLensId(null);
    setHistory([]);
    setEntries([]);
    setDraft("");
    setComposerMode("ask");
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
      if (params.get("verified") === "1") notify("Email confirmed. Your Lethe account is ready.");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authStatus, notify]);

  const refreshAiConnection = useCallback(async (waitingForLogin = false) => {
    if (authStatus !== "signed_in" || !user) {
      setAiConnection({
        connected: false,
        status: services.codex ? "disconnected" : services.openai ? "api" : "unavailable",
      });
      return false;
    }

    const requestEpoch = authEpoch.current;
    if (!services.codex) {
      setAiConnection({
        connected: false,
        status: services.openai ? "api" : "unavailable",
      });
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
        setAiConnection({
          ...data,
          connected: false,
          status: waitingForLogin ? "connecting" : services.openai ? "api" : "disconnected",
          error: data.login?.status === "error" ? data.login.error : null,
        });
        return false;
      }
      setAiConnection({
        connected: false,
        status: services.openai ? "api" : data.code === "codex_gateway_offline" ? "offline" : "unavailable",
        error: data.error || null,
      });
      return false;
    } catch {
      if (requestEpoch !== authEpoch.current) return false;
      setAiConnection({
        connected: false,
        status: services.openai ? "api" : "offline",
        error: "The local ChatGPT companion is not running.",
      });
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
      const response = await fetch("/api/crossings");
      const data = await response.json();
      if (requestEpoch === authEpoch.current && response.ok && Array.isArray(data.crossings)) {
        setHistory(data.crossings);
      }
    } catch {
      // History is supplementary; the active conversation remains usable.
    }
  }, [authStatus, services.supabase, user]);

  const refreshProfile = useCallback(async () => {
    if (!services.supabase || authStatus !== "signed_in" || !user) {
      return false;
    }
    const requestEpoch = authEpoch.current;
    setProfileMode((current) => current === "live" ? current : "connecting");
    try {
      const [memoryResponse, profileResponse] = await Promise.all([
        fetch("/api/memories", { cache: "no-store" }),
        fetch("/api/profile", { cache: "no-store" }),
      ]);
      const [memoryData, profileData] = await Promise.all([
        memoryResponse.json(),
        profileResponse.json(),
      ]);
      if (requestEpoch !== authEpoch.current) return false;
      if (!memoryResponse.ok || !Array.isArray(memoryData.memories)) {
        throw new Error(memoryData.error || "Memory profile unavailable");
      }
      if (!profileResponse.ok || !profileData.profile) {
        throw new Error(profileData.error || "Account profile unavailable");
      }

      setUserProfile(profileData.profile as UserProfile);
      if (!memoryData.memories.length) {
        setMemories([]);
        setLensId(null);
        setProfileMode("empty");
      } else {
        const saved = memoryData.memories.map((row: Record<string, unknown>) => normaliseDatabaseMemory(row));
        setMemories(saved);
        setLensId((current) => saved.some((memory: LetheMemory) => memory.id === current && memory.status !== "released")
          ? current
          : (saved.find((memory: LetheMemory) => memory.reviewAt && memory.status !== "released") ?? saved.find((memory: LetheMemory) => memory.status !== "released"))?.id ?? null);
        setProfileMode("live");
      }
      await refreshHistory();
      return true;
    } catch {
      if (requestEpoch === authEpoch.current) {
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
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [entries]);

  const activeMemories = useMemo(() => memories.filter((memory) => memory.status !== "released"), [memories]);
  const lensMemory = activeMemories.find((memory) => memory.id === lensId) ?? activeMemories[0] ?? null;
  const exampleMode = previewMode;
  const aiReady = authStatus === "signed_in" && (aiConnection.status === "connected" || aiConnection.status === "api");
  const liveQuestionUnavailable = authStatus === "signed_in" && profileMode === "live" && !aiReady;
  const memoryRequired = authStatus === "signed_in" && !lensMemory;

  const runCrossing = async (rawQuestion?: string) => {
    const question = (rawQuestion ?? draft).trim();
    if (!question || sending || !lensMemory) return;
    const entryId = crypto.randomUUID();
    const createdAt = new Date().toISOString();
    setEntries((current) => [...current, {
      id: entryId,
      kind: "crossing",
      question,
      memoryId: lensMemory.id,
      status: "loading",
      result: null,
      createdAt,
    }]);
    setDraft("");
    setSending(true);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(authStatus === "signed_in"
          ? {
              question,
              memoryIds: memories.map((memory) => memory.id),
              releasedMemoryIds: [lensMemory.id],
              demo: false,
            }
          : {
              question,
              memories,
              releasedMemoryIds: [lensMemory.id],
              demo: true,
              useAi: false,
            }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.code === "codex_auth_required" || data.code === "codex_gateway_offline") setAiOpen(true);
        throw new Error(data.error || "The answer could not finish");
      }
      setEntries((current) => current.map((entry) => entry.id === entryId ? { ...entry, status: "complete", result: data } as ChatEntry : entry));
      if (data.persisted) await refreshHistory();
    } catch (error) {
      const message = error instanceof Error ? error.message : "The answer could not finish";
      setEntries((current) => current.map((entry) => entry.id === entryId ? { ...entry, status: "error", error: message } as ChatEntry : entry));
    } finally {
      setSending(false);
    }
  };

  const saveQuickMemory = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    const entryId = crypto.randomUUID();
    setEntries((current) => [...current, { id: entryId, kind: "memory", text, status: "loading", createdAt: new Date().toISOString() }]);
    setDraft("");
    setSending(true);
    try {
      if (authStatus !== "signed_in" || !user) throw new Error("Sign in to save a private memory.");
      const today = new Date().toISOString().slice(0, 10);
      const memory: LetheMemory = {
        id: crypto.randomUUID(),
        claim: text,
        detail: "Added directly in a Lethe chat.",
        kind: "context",
        status: "active",
        temporalScope: "unknown",
        confidence: 1,
        firstSeenAt: today,
        lastConfirmedAt: today,
        reviewAt: null,
        context: null,
        evidence: [{ id: crypto.randomUUID(), excerpt: text, observedAt: today, relationship: "supports", sourceTitle: "Quick memory" }],
      };
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: { title: "Quick memory", sourceType: "manual", sourceDate: today },
          memories: [serialiseMemory(memory)],
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.saved) throw new Error(data.error || "This memory could not be saved");
      setEntries((current) => current.map((entry) => entry.id === entryId ? { ...entry, status: "complete" } as ChatEntry : entry));
      setComposerMode("ask");
      if (!userProfile?.onboardingCompleted) {
        void fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingCompleted: true }),
        });
      }
      await refreshProfile();
    } catch (error) {
      const message = error instanceof Error ? error.message : "This memory could not be saved";
      setEntries((current) => current.map((entry) => entry.id === entryId ? { ...entry, status: "error", error: message } as ChatEntry : entry));
    } finally {
      setSending(false);
    }
  };

  const persistMemoryChange = async (memory: LetheMemory, status: MemoryStatus) => {
    if (profileMode !== "live" || authStatus !== "signed_in") return;
    setMemorySaving(true);
    try {
      const response = await fetch(`/api/memories/${memory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Memory could not be updated");
      await refreshProfile();
      notify(status === "active" ? "Memory restored" : "Memory removed from future answers");
    } catch (error) {
      notify(error instanceof Error ? error.message : "Memory could not be updated");
    } finally {
      setMemorySaving(false);
    }
  };

  const extractConversation = async (title: string, text: string) => {
    if (authStatus !== "signed_in") return;
    setImporting(true);
    try {
      const response = await fetch("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, text, sourceDate: null }),
      });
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
        body: JSON.stringify({
          source: { title: importDraft.title, sourceType: "conversation", sourceDate: null },
          memories: approved.map(serialiseMemory),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.saved) throw new Error(data.error || "Approved memories could not be saved");
      if (!userProfile?.onboardingCompleted) {
        void fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ onboardingCompleted: true }),
        });
      }
      await refreshProfile();
      setImportDraft(null);
      setImportOpen(false);
      notify(`${approved.length} ${approved.length === 1 ? "memory" : "memories"} added`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "Approved memories could not be saved");
    } finally {
      setImporting(false);
    }
  };

  const openMemoryLog = useCallback(() => {
    if (authStatus !== "signed_in") {
      setPreviewMode(false);
      return;
    }
    setMemoryOpen(false);
    setComposerMenuOpen(false);
    setComposerMode("remember");
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }, [authStatus]);

  const openImport = useCallback(() => {
    if (authStatus !== "signed_in") {
      setPreviewMode(false);
      return;
    }
    setMemoryOpen(false);
    setComposerMenuOpen(false);
    setImportOpen(true);
  }, [authStatus]);

  const startNewChat = useCallback(() => {
    setEntries([]);
    setHistoryOpen(false);
    setDraft("");
    setComposerMode("ask");
    window.setTimeout(() => composerRef.current?.focus(), 0);
  }, []);

  const openHistoryItem = (item: CrossingHistoryItem) => {
    if (!item.kept || !item.released) return;
    setEntries([{
      id: item.id,
      kind: "crossing",
      question: item.question,
      memoryId: item.releasedMemoryIds[0] ?? null,
      status: "complete",
      result: {
        kept: item.kept,
        released: item.released,
        receipt: item.comparison,
        mode: "live",
        crossingId: item.id,
        persisted: true,
      },
      createdAt: item.createdAt,
    }]);
    setHistoryOpen(false);
  };

  const submitComposer = () => {
    if (composerMode === "remember") void saveQuickMemory();
    else void runCrossing();
  };

  const enterPreview = () => {
    setPreviewMode(true);
    setMemories(demoMemories);
    setLensId(demoMemories[0].id);
    setProfileMode("example");
    setHistory([]);
    setEntries([]);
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
    const response = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ displayName }),
    });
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

  const aiLabel = aiConnection.status === "connected"
    ? aiConnection.planType ? `ChatGPT ${aiConnection.planType}` : "ChatGPT connected"
    : aiConnection.status === "api"
      ? "OpenAI API"
      : aiConnection.status === "checking" || aiConnection.status === "connecting"
        ? "Checking AI"
        : aiConnection.status === "offline"
          ? "Start companion"
          : "Connect ChatGPT";

  const displayName = userProfile?.displayName
    || (typeof user?.user_metadata?.display_name === "string" ? user.user_metadata.display_name : null)
    || (typeof user?.user_metadata?.name === "string" ? user.user_metadata.name : null)
    || user?.email?.split("@")[0]
    || "Lethe explorer";
  const accountInitial = displayName.trim().charAt(0).toUpperCase() || "L";
  const emptyAccount = authStatus === "signed_in" && profileMode === "empty";
  const profileError = authStatus === "signed_in" && profileMode === "error";

  if (authStatus === "checking") {
    return (
      <main className="auth-shell auth-shell--loading">
        <div className="auth-loading"><span><Waves size={22} /></span><RefreshCw className="spin" size={18} /><p>Opening your private Lethe space…</p></div>
      </main>
    );
  }

  if (!user && !previewMode) {
    return <AuthGate configured={authStatus !== "unconfigured"} onPreview={enterPreview} />;
  }

  return (
    <div className="chat-app">
      <header className="chat-header">
        <div className="chat-header__left">
          <button aria-label="Open recent chats" className="icon-button" onClick={() => setHistoryOpen(true)} type="button"><Menu size={21} /></button>
          <button className="chat-brand" onClick={startNewChat} type="button"><AssistantMark /><span><strong>Lethe</strong><small>The advice that can question its memory</small></span></button>
        </div>
        <div className="chat-header__right">
          <button className={`ai-pill ai-pill--${aiConnection.status}`} onClick={() => user ? setAiOpen(true) : setPreviewMode(false)} type="button"><Bot size={15} /><span>{user ? aiLabel : "Sign in for AI"}</span></button>
          <button className="memory-pill" onClick={() => setMemoryOpen(true)} type="button"><Waves size={16} /> {activeMemories.length} memories</button>
          <button aria-label={user ? "Open your account" : "Sign in"} className="account-button" onClick={() => user ? setAccountOpen(true) : setPreviewMode(false)} type="button">{user ? accountInitial : <UserRound size={17} />}</button>
        </div>
      </header>

      <main className="chat-main">
        <div className="conversation" aria-live="polite">
          {!entries.length ? (
            <section className="chat-empty">
              <div className="chat-empty__mark"><Waves size={25} /></div>
              <h1>{profileMode === "connecting" ? "Opening your memory…" : emptyAccount ? `Hello, ${displayName}.` : profileError ? "Your memory didn’t load." : "What are you trying to figure out?"}</h1>
              <p>{profileMode === "connecting"
                ? "Keeping this account separate from every other Lethe user."
                : emptyAccount
                  ? "Start with one thing you have learned about yourself. Lethe needs a memory before it can test how that belief shapes advice."
                  : profileError
                    ? "Your account is signed in, but the saved profile is temporarily unavailable. Nothing has been replaced with sample data."
                    : "Ask normally. I’ll answer first, then quietly check whether an old belief changed the advice."}</p>
              {emptyAccount ? (
                <div className="starter-list starter-list--onboarding">
                  <button className="starter-list__memory" onClick={openMemoryLog} type="button"><PencilLine size={16} /> Tell Lethe one thing to remember <ArrowUp size={16} /></button>
                  <button onClick={openImport} type="button"><FileUp size={16} /> Import an old conversation <ArrowUp size={16} /></button>
                </div>
              ) : profileError ? (
                <div className="starter-list"><button onClick={() => void refreshProfile()} type="button"><RefreshCw size={16} /> Try loading again <ArrowUp size={16} /></button></div>
              ) : profileMode !== "connecting" ? (
                <div className="starter-list">
                  {starterPrompts.map((prompt) => <button disabled={sending || liveQuestionUnavailable || memoryRequired} key={prompt} onClick={() => void runCrossing(prompt)} type="button">{prompt}<ArrowUp size={16} /></button>)}
                  <button className="starter-list__memory" onClick={openMemoryLog} type="button"><PencilLine size={16} /> Log something I learned</button>
                </div>
              ) : null}
              {exampleMode && <p className="example-note"><BookOpen size={15} /> You’re seeing a sample memory profile. Sample comparisons are never saved.</p>}
            </section>
          ) : (
            <div className="chat-thread">
              {entries.map((entry) => (
                <section className="chat-turn" key={entry.id}>
                  <div className="user-message"><p>{entry.kind === "memory" ? `Remember this: ${entry.text}` : entry.question}</p></div>
                  {entry.kind === "crossing" ? <CrossingMessage entry={entry} example={exampleMode} memories={memories} /> : <MemoryLogMessage entry={entry} />}
                </section>
              ))}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="composer-wrap">
          {liveQuestionUnavailable && composerMode === "ask" && <div className="composer-warning"><Info size={15} /><span>Connect ChatGPT to ask with your private profile. You can still log memories.</span><button onClick={() => setAiOpen(true)} type="button">Connect</button></div>}
          {memoryRequired && composerMode === "ask" && <div className="composer-warning"><Info size={15} /><span>Add one memory before asking for a counterfactual.</span><button onClick={openMemoryLog} type="button">Add memory</button></div>}
          <div className={`composer ${composerMode === "remember" ? "composer--remember" : ""}`}>
            {composerMode === "remember" && (
              <div className="composer-mode"><PencilLine size={15} /><span><strong>Save a memory</strong> · only this note will be stored</span><button aria-label="Cancel memory mode" onClick={() => setComposerMode("ask")} type="button"><X size={16} /></button></div>
            )}
            {composerMode === "ask" && lensMemory && (
              <button className="lens-chip" onClick={() => setMemoryOpen(true)} type="button"><Sparkles size={14} /> Testing: {lensMemory.claim}<ChevronDown size={14} /></button>
            )}
            <textarea
              aria-label={composerMode === "remember" ? "Memory to save" : "Message Lethe"}
              disabled={sending || (composerMode === "ask" && memoryRequired)}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  submitComposer();
                }
              }}
              placeholder={composerMode === "remember" ? "What should I remember about you?" : memoryRequired ? "Add a memory first…" : "Ask for advice…"}
              ref={composerRef}
              rows={1}
              value={draft}
            />
            <div className="composer-actions">
              <div className="composer-plus-wrap">
                <button aria-expanded={composerMenuOpen} aria-label="Add context" className="composer-icon" onClick={() => setComposerMenuOpen((current) => !current)} type="button"><Plus size={21} /></button>
                {composerMenuOpen && (
                  <div className="composer-menu">
                    <button onClick={openMemoryLog} type="button"><PencilLine size={17} /><span><strong>Log a memory</strong><small>Save one thing you learned</small></span></button>
                    <button onClick={openImport} type="button"><FileText size={17} /><span><strong>Import a conversation</strong><small>Review memories before saving</small></span></button>
                    <button onClick={() => { setMemoryOpen(true); setComposerMenuOpen(false); }} type="button"><Waves size={17} /><span><strong>Browse memory</strong><small>Choose what shapes the next answer</small></span></button>
                  </div>
                )}
              </div>
              <span className="composer-hint">Enter to send</span>
              <button aria-label="Send" className="send-button" disabled={!draft.trim() || sending || (composerMode === "ask" && (liveQuestionUnavailable || memoryRequired))} onClick={submitComposer} type="button">{sending ? <RefreshCw className="spin" size={19} /> : <ArrowUp size={19} />}</button>
            </div>
          </div>
          <p className="privacy-line">Chat history stays separate from memory. Only notes you explicitly save enter your profile.</p>
        </div>
      </main>

      <HistoryDrawer history={history} onClose={() => setHistoryOpen(false)} onNewChat={startNewChat} onSelect={openHistoryItem} open={historyOpen} />
      <MemoryDrawer memories={memories} onChangeStatus={persistMemoryChange} onClose={() => setMemoryOpen(false)} onImport={openImport} onLog={openMemoryLog} onSelect={setLensId} open={memoryOpen} profileMode={profileMode} saving={memorySaving} selectedId={lensMemory?.id ?? null} />
      <ImportDialog aiReady={aiReady} busy={importing} draft={importDraft} key={importDraft ? "review" : "paste"} onBack={() => setImportDraft(null)} onClose={() => { setImportOpen(false); setImportDraft(null); }} onExtract={extractConversation} onSave={saveImportedMemories} open={importOpen} />
      <AiConnectionDialog busy={aiBusy} connection={aiConnection} deviceLogin={deviceLogin} onClose={() => setAiOpen(false)} onConnect={() => void startChatGptLogin()} onDisconnect={() => void disconnectChatGpt()} open={aiOpen} services={services} />
      {user && <AccountDialog aiConnected={aiConnection.status === "connected"} aiLabel={aiLabel} busy={accountBusy} displayName={displayName} memoryCount={activeMemories.length} onClose={() => setAccountOpen(false)} onOpenAi={() => { setAccountOpen(false); setAiOpen(true); }} onSaveName={saveDisplayName} onSignOut={signOut} open={accountOpen} user={user} />}
      <PasswordResetDialog onComplete={finishPasswordReset} open={passwordResetOpen && Boolean(user)} />

      {toast && <div className="app-toast" role="status"><Check size={16} /> {toast}</div>}
    </div>
  );
}
