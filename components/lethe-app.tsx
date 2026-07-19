"use client";

import type { User } from "@supabase/supabase-js";
import {
  ArrowDown,
  ArrowUp,
  Robot as Bot,
  BookOpen,
  CalendarBlank as CalendarDays,
  Check,
  CaretDown as ChevronDown,
  CaretRight as ChevronRight,
  Clock as Clock3,
  Compass,
  Copy,
  ArrowSquareOut as ExternalLink,
  Feather,
  FileArrowUp as FileUp,
  ClockCounterClockwise as History,
  Info,
  Lightbulb,
  SignOut as LogOut,
  ChatCenteredDots as MessageSquarePlus,
  Paperclip,
  Plus,
  ArrowClockwise as RefreshCw,
  ArrowCounterClockwise as RotateCcw,
  ShieldCheck,
  Sparkle as Sparkles,
  UserCircle as UserRound,
  Waves,
  X,
} from "@phosphor-icons/react";
import Image from "next/image";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AccountDialog, AuthGate, PasswordResetDialog } from "@/components/auth-ui";
import { LetheMark } from "@/components/lethe-mark";
import { demoMemories } from "@/lib/lethe/demo";
import {
  LETHE_IMPORT_MIN_LENGTH,
  LETHE_QUESTION_MIN_LENGTH,
} from "@/lib/lethe/limits.mjs";
import type {
  BrainContextReceipt,
  BrainRecommendation,
  CrossingResult,
  JournalCarry,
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
type LethePresenceState = "withdrawn" | "listening" | "pondering" | "settling";
type ToastTone = "success" | "error" | "neutral";
type AppToast = { message: string; tone: ToastTone };
const LETHE_TURN_DURATION = 1_080;
const JOURNAL_DRAFT_STORAGE_PREFIX = "lethe:journal-draft:";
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

type AdviceHistoryItem = {
  id: string;
  question: string;
  recommendation: BrainRecommendation;
  receipt: BrainContextReceipt;
  generation?: GenerationMetadata | null;
  createdAt: string;
  persisted: true;
};

type GenerationMetadata = {
  provider: string | null;
  model: string | null;
  personaVersion: string | null;
};

type BrainStats = {
  version: 1;
  journalMoments: number;
  approvedPatterns: number;
  pastAdvice: number;
  retrieval: "full_text_and_recency";
};

type ChatEntry =
  | {
      id: string;
      kind: "advice";
      question: string;
      pinnedSourceId: string | null;
      brainEnabled: boolean;
      status: "loading" | "complete" | "error";
      recommendation: BrainRecommendation | null;
      receipt: BrainContextReceipt | null;
      recommendationId?: string | null;
      persisted?: boolean;
      error?: string;
      requestId: string;
      generation?: GenerationMetadata | null;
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

type JournalOperation = {
  requestId: string;
  content: string;
  sourceDate: string;
};

type StoredJournalDraft = {
  content: string;
  operation: JournalOperation | null;
};

type CarryResolutionAction = "answered" | "not_tried" | "released";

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

function formatPatternKind(value: LetheMemory["kind"]) {
  const labels: Record<LetheMemory["kind"], string> = {
    preference: "Preference",
    aversion: "Something you avoid",
    identity: "Sense of self",
    constraint: "Perceived constraint",
    habit: "Habit",
    goal: "Goal",
    relationship: "Relationship",
    context: "Life context",
  };
  return labels[value];
}

function formatPatternTiming(value: LetheMemory["temporalScope"]) {
  const labels: Record<LetheMemory["temporalScope"], string> = {
    enduring: "Long-term",
    seasonal: "For this season",
    situational: "Situation-specific",
    unknown: "Timing not set",
  };
  return labels[value];
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function tomorrowDateKey(date = new Date()) {
  const tomorrow = new Date(date);
  tomorrow.setDate(tomorrow.getDate() + 1);
  return localDateKey(tomorrow);
}

function journalDraftStorageKey(userId: string) {
  return `${JOURNAL_DRAFT_STORAGE_PREFIX}${userId}`;
}

function removeStoredJournalDraft(userId: string) {
  try {
    window.sessionStorage.removeItem(journalDraftStorageKey(userId));
  } catch {
    // Draft recovery is best-effort when storage is restricted.
  }
}

function writeStoredJournalDraft(userId: string, draft: StoredJournalDraft) {
  try {
    window.sessionStorage.setItem(journalDraftStorageKey(userId), JSON.stringify(draft));
  } catch {
    // The live textarea remains the source of truth when storage is restricted.
  }
}

function readStoredJournalDraft(userId: string): StoredJournalDraft {
  try {
    const raw = window.sessionStorage.getItem(journalDraftStorageKey(userId));
    if (!raw) return { content: "", operation: null };
    const parsed = JSON.parse(raw) as Partial<StoredJournalDraft>;
    const content = typeof parsed.content === "string" ? parsed.content : "";
    const operation = parsed.operation
      && typeof parsed.operation.requestId === "string"
      && typeof parsed.operation.content === "string"
      && typeof parsed.operation.sourceDate === "string"
      && parsed.operation.content === content
      ? parsed.operation as JournalOperation
      : null;
    return { content, operation };
  } catch {
    return { content: "", operation: null };
  }
}

function normaliseGeneration(value: unknown): GenerationMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const generation = value as Record<string, unknown>;
  const provider = typeof generation.provider === "string" ? generation.provider : null;
  const model = typeof generation.model === "string" ? generation.model : null;
  const personaVersion = typeof generation.personaVersion === "string"
    ? generation.personaVersion
    : typeof generation.persona_version === "string"
      ? generation.persona_version
      : null;
  return provider || model || personaVersion ? { provider, model, personaVersion } : null;
}

function normaliseJournalCarry(row: Record<string, unknown>): JournalCarry {
  return {
    id: String(row.id),
    sourceId: String(row.sourceId ?? row.source_id),
    sourceRevision: Number(row.sourceRevision ?? row.source_revision),
    stepText: String(row.stepText ?? row.step_text ?? ""),
    personaVersion: String(row.personaVersion ?? row.persona_version ?? "unknown"),
    dueOn: String(row.dueOn ?? row.due_on),
    status: (row.status ?? "open") as JournalCarry["status"],
    responseSourceId: typeof (row.responseSourceId ?? row.response_source_id) === "string"
      ? String(row.responseSourceId ?? row.response_source_id)
      : null,
    createdAt: String(row.createdAt ?? row.created_at),
    updatedAt: String(row.updatedAt ?? row.updated_at),
    resolvedAt: typeof (row.resolvedAt ?? row.resolved_at) === "string"
      ? String(row.resolvedAt ?? row.resolved_at)
      : null,
  };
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
  return <LetheMark className="assistant-mark" />;
}

function GenerationNote({
  generation,
  personaVersion,
}: {
  generation?: GenerationMetadata | null;
  personaVersion?: string | null;
}) {
  const details = [
    generation?.provider,
    generation?.model,
    generation?.personaVersion || personaVersion,
  ].filter((value): value is string => Boolean(value));
  if (!details.length) return null;
  return <p className="generation-note"><Info size={13} /> Generation: {details.join(" · ")}</p>;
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
  onRetry,
}: {
  entry: Extract<ChatEntry, { kind: "advice" }>;
  canCheckPerspective: boolean;
  onCheckPerspective: (question: string) => void;
  onRetry: (entry: Extract<ChatEntry, { kind: "advice" }>) => void;
}) {
  if (entry.status === "loading") {
    return (
      <article className="advice-card advice-card--loading" role="status">
        <span className="advice-card__icon">{entry.brainEnabled ? <Waves size={18} /> : <Compass size={18} />}</span>
        <div>
          <strong>Separating the pattern from the next step…</strong>
          <p>{entry.brainEnabled
            ? "Looking across only the moments relevant to this question."
            : "Answering from the question alone, without journal context."}</p>
        </div>
      </article>
    );
  }

  if (entry.status === "error" || !entry.recommendation) {
    return (
      <article className="advice-card advice-card--error" role="alert">
        <Info size={18} />
        <div>
          <strong>I couldn’t finish that reflection.</strong>
          <p>{entry.error || "Try again in a moment."}</p>
          <button className="advice-retry" onClick={() => onRetry(entry)} type="button"><RefreshCw size={15} /> Try this question again</button>
        </div>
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
          <span>Try these next</span>
          <ol>
            {advice.nextSteps.map((step, index) => <li key={`${index}-${step}`}>{step}</li>)}
          </ol>
        </section>
      )}
      {entry.receipt?.items.some((item) => item.selectionReason === "pinned") && (
        <p className="advice-card__context"><Feather size={14} /> The journal moment you chose was pinned for this answer.</p>
      )}
      {entry.receipt && (
        <details className="brain-receipt">
          <summary>
            <span><Waves size={16} /><strong>What Lethe recalled</strong></span>
            <span>{entry.receipt.enabled
              ? `${entry.receipt.items.length} ${entry.receipt.items.length === 1 ? "moment" : "moments"}`
              : entry.receipt.items.length ? "Pinned only" : "Recall off"}<ChevronDown size={16} /></span>
          </summary>
          {entry.receipt.items.length ? (
            <div className="brain-receipt__items">
              {entry.receipt.items.map((item) => {
                const wasUsed = item.used || Boolean(item.effect && item.explanation);
                return (
                  <article className={`brain-receipt__item brain-receipt__item--${item.kind}`} key={item.contextId}>
                    <div className="brain-receipt__item-heading">
                      <span>
                        {item.kind === "journal" ? <Feather size={14} /> : item.kind === "pattern" ? <Waves size={14} /> : <History size={14} />}
                        <strong>{item.kind === "journal" ? "Journal moment" : item.kind === "pattern" ? "Approved pattern" : "Earlier perspective"}</strong>
                      </span>
                      <span className="brain-receipt__item-status">
                        <small>{item.kind === "prior_advice" ? "past reflection" : item.occurredAt ? formatDate(item.occurredAt) : item.selectionReason}</small>
                        <em
                          aria-label={wasUsed ? "This context shaped the answer" : "Considered, but did not shape the answer"}
                          className={wasUsed ? "brain-receipt__used" : "brain-receipt__unused"}
                          title={wasUsed ? "This context shaped the answer" : "Considered, but did not shape the answer"}
                        >{wasUsed ? "Used" : "Considered only"}</em>
                      </span>
                    </div>
                    <p>{item.excerpt}</p>
                    {wasUsed && item.explanation && (
                      <div className="brain-receipt__influence">
                        <span>{item.effect === "cautions" ? "Added caution" : item.effect === "supports" ? "Shaped the answer" : "Background"}</span>
                        <p>{item.explanation}</p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          ) : entry.receipt.enabled ? (
            <p className="brain-receipt__empty">No personal moment was relevant enough to include, so this answer used general reasoning.</p>
          ) : (
            <p className="brain-receipt__empty">Recall was off. No journal context was included.</p>
          )}
          <p className="brain-receipt__note"><ShieldCheck size={14} /> {entry.receipt.enabled
            ? "Only the moments listed here were included with your question."
            : entry.receipt.items.length
              ? "Only the journal moment you pinned was included."
              : "No journal context was included."}</p>
          <GenerationNote generation={entry.generation} personaVersion={entry.receipt.personaVersion} />
        </details>
      )}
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
  carry,
  carryBusy,
  hasDifferentOpenCarry,
  reflecting,
  promoting,
  aiReady,
  onAsk,
  onCarry,
  onReflect,
  onPromote,
}: {
  entry: JournalEntry;
  carry: JournalCarry | null;
  carryBusy: boolean;
  hasDifferentOpenCarry: boolean;
  reflecting: boolean;
  promoting: boolean;
  aiReady: boolean;
  onAsk: (entry: JournalEntry) => void;
  onCarry: (entry: JournalEntry) => void;
  onReflect: (entry: JournalEntry) => void;
  onPromote: (entry: JournalEntry) => void;
}) {
  const kept = entry.memoryIds.length > 0;
  const time = new Intl.DateTimeFormat("en", { hour: "numeric", minute: "2-digit" }).format(new Date(entry.createdAt));
  const carryIsDue = carry?.status === "open" && carry.dueOn <= localDateKey();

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
          <div className="journal-reflection__heading"><Lightbulb size={16} /><span>What may matter here</span></div>
          <p className="journal-reflection__summary">{entry.reflection.summary}</p>
          <dl>
            <div><dt>What I notice</dt><dd>{entry.reflection.observation}</dd></div>
            <div><dt>What may be worth keeping</dt><dd>{entry.reflection.lesson}</dd></div>
            <div className="journal-reflection__next"><dt>One thing to try</dt><dd>{entry.reflection.nextStep}</dd></div>
          </dl>
          <div className="journal-carry-choice" aria-live="polite">
            {carry?.status === "open" ? (
              <p><Check size={15} /> {carryIsDue ? "This is waiting for your return." : "This will return tomorrow."}</p>
            ) : carry?.status === "answered" ? (
              <p><Check size={15} /> You returned to this.</p>
            ) : carry?.status === "not_tried" ? (
              <p><Waves size={15} /> You checked in honestly and set this down.</p>
            ) : carry?.status === "released" ? (
              <p><Waves size={15} /> Thread set down.</p>
            ) : (
              <>
                <button disabled={carryBusy} onClick={() => onCarry(entry)} type="button">
                  {carryBusy ? <RefreshCw className="spin" size={15} /> : <Clock3 size={15} />}
                  {hasDifferentOpenCarry ? "Carry this instead" : "Bring this back tomorrow"}
                </button>
                {hasDifferentOpenCarry && <small>Choosing this gently sets down the other thing you were carrying.</small>}
              </>
            )}
          </div>
          {entry.reflectionReceipt && entry.reflectionReceipt.items.length > 0 && (
            <details className="brain-receipt brain-receipt--reflection">
              <summary>
                <span><Waves size={15} /><strong>Context behind this reflection</strong></span>
                <span>{entry.reflectionReceipt.items.length} recalled<ChevronDown size={15} /></span>
              </summary>
              <div className="brain-receipt__items">
                {entry.reflectionReceipt.items.map((item) => {
                  const wasUsed = item.used || Boolean(item.effect && item.explanation);
                  return (
                    <article className={`brain-receipt__item brain-receipt__item--${item.kind}`} key={item.contextId}>
                      <div className="brain-receipt__item-heading">
                        <span>
                          {item.kind === "journal" ? <Feather size={14} /> : item.kind === "pattern" ? <Waves size={14} /> : <History size={14} />}
                          <strong>{item.kind === "journal" ? "Earlier journal moment" : item.kind === "pattern" ? "Approved pattern" : "Earlier perspective"}</strong>
                        </span>
                        <span className="brain-receipt__item-status">
                          <small>{item.kind === "prior_advice" ? "past reflection" : item.occurredAt ? formatDate(item.occurredAt) : item.selectionReason}</small>
                          <em
                            aria-label={wasUsed ? "This context shaped the reflection" : "Considered, but did not shape the reflection"}
                            className={wasUsed ? "brain-receipt__used" : "brain-receipt__unused"}
                            title={wasUsed ? "This context shaped the reflection" : "Considered, but did not shape the reflection"}
                          >{wasUsed ? "Used" : "Considered only"}</em>
                        </span>
                      </div>
                      <p>{item.excerpt}</p>
                      {wasUsed && item.explanation && (
                        <div className="brain-receipt__influence">
                          <span>{item.effect === "cautions" ? "Added caution" : item.effect === "supports" ? "Shaped the reflection" : "Background"}</span>
                          <p>{item.explanation}</p>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
              <p className="brain-receipt__note"><ShieldCheck size={14} /> These are the earlier parts of your story Lethe considered alongside this entry.</p>
              <GenerationNote personaVersion={entry.reflectionReceipt.personaVersion} />
            </details>
          )}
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
            <p className="journal-reflection__candidate">A pattern you may want to keep: “{entry.reflection.memoryCandidate.claim}”</p>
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

function DueCarryCard({
  carry,
  busyAction,
  response,
  onResponseChange,
  onResolve,
}: {
  carry: JournalCarry;
  busyAction: CarryResolutionAction | null;
  response: string;
  onResponseChange: (value: string) => void;
  onResolve: (action: CarryResolutionAction) => void;
}) {
  const busy = busyAction !== null;
  return (
    <article aria-labelledby="due-carry-title" aria-busy={busy} className="due-carry-card">
      <div className="due-carry-card__eyebrow"><Waves size={15} /><span>Carried from yesterday</span></div>
      <h2 id="due-carry-title">What happened when you tried this?</h2>
      <span className="due-carry-card__source">Suggested by Lethe</span>
      <blockquote>{carry.stepText}</blockquote>
      <p>What happened matters more than whether you completed it.</p>
      <label htmlFor="carry-response">Write what you noticed</label>
      <textarea
        disabled={busy}
        id="carry-response"
        maxLength={10_000}
        onChange={(event) => onResponseChange(event.target.value)}
        placeholder="Write what you noticed…"
        rows={2}
        value={response}
      />
      <div className="due-carry-card__actions">
        <button className="due-carry-card__primary" disabled={busy || !response.trim()} onClick={() => onResolve("answered")} type="button">
          {busyAction === "answered" ? <RefreshCw className="spin" size={16} /> : <Feather size={16} />}
          Add what happened
        </button>
        <button disabled={busy} onClick={() => onResolve("not_tried")} type="button">
          {busyAction === "not_tried" ? <RefreshCw className="spin" size={15} /> : null}
          I didn’t try it
        </button>
        <button disabled={busy} onClick={() => onResolve("released")} type="button">
          {busyAction === "released" ? <RefreshCw className="spin" size={15} /> : null}
          Set it down
        </button>
      </div>
    </article>
  );
}

function HistoryDrawer({
  open,
  advice,
  history,
  onClose,
  onNewChat,
  onSelectAdvice,
  onSelect,
}: {
  open: boolean;
  advice: AdviceHistoryItem[];
  history: CrossingHistoryItem[];
  onClose: () => void;
  onNewChat: () => void;
  onSelectAdvice: (item: AdviceHistoryItem) => void;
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
      <aside aria-labelledby="past-perspectives-title" aria-modal="true" className="drawer drawer--history" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="drawer__header">
          <div><span>Saved answers</span><h2 id="past-perspectives-title">Past perspectives</h2></div>
          <button aria-label="Close past perspectives" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        <button className="new-chat-button" onClick={onNewChat} type="button"><MessageSquarePlus size={18} /> Ask a new question</button>
        <div className="history-drawer-list">
          {advice.map((item) => (
            <button key={item.id} onClick={() => onSelectAdvice(item)} type="button">
              <span>{item.question}</span>
              <small>{formatRelativeDate(item.createdAt)} / Lethe’s perspective</small>
            </button>
          ))}
          {history.map((item) => (
            <button disabled={!item.kept || !item.released} key={item.id} onClick={() => onSelect(item)} type="button">
              <span>{item.question}</span>
              <small>{formatRelativeDate(item.createdAt)} / perspective check</small>
            </button>
          ))}
          {!advice.length && !history.length && (
            <div className="drawer-empty"><Clock3 size={22} /><p>Your saved perspectives will appear here. Your journal remains separate.</p></div>
          )}
        </div>
        <p className="drawer-footnote"><History size={15} /> Earlier perspectives support continuity; they are never treated as facts about you.</p>
      </aside>
    </div>
  );
}

function BrainDrawer({
  open,
  memories,
  journalCount,
  adviceCount,
  brainEnabled,
  selectedId,
  profileMode,
  saving,
  onClose,
  onSelect,
  onLog,
  onImport,
  onToggleBrain,
  onChangeStatus,
}: {
  open: boolean;
  memories: LetheMemory[];
  journalCount: number;
  adviceCount: number;
  brainEnabled: boolean;
  selectedId: string | null;
  profileMode: ProfileMode;
  saving: boolean;
  onClose: () => void;
  onSelect: (id: string) => void;
  onLog: () => void;
  onImport: () => void;
  onToggleBrain: () => void;
  onChangeStatus: (memory: LetheMemory, status: MemoryStatus) => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handler = closeOnEscape(onClose);
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, open]);

  if (!open) return null;
  const activePatternCount = memories.filter(
    (memory) => memory.status === "active" || memory.status === "contextualized",
  ).length;
  return (
    <div className="drawer-layer" role="presentation" onMouseDown={onClose}>
      <aside aria-labelledby="recall-title" aria-modal="true" className="drawer drawer--memory" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="drawer__header">
          <div><span>Recall</span><h2 id="recall-title">What Lethe can recall</h2></div>
          <button aria-label="Close recall" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        <p className="drawer-intro">When recall is on, Lethe selects a few relevant moments. Every answer shows exactly what was included.</p>

        <button aria-checked={brainEnabled} className="brain-recall-toggle" onClick={onToggleBrain} role="switch" type="button">
          <span className="brain-recall-toggle__icon"><Waves size={17} /></span>
          <span><strong>Recall relevant moments</strong><small>{brainEnabled ? "On for this session" : "Off for this session"}</small></span>
          <span aria-hidden="true" className="brain-recall-toggle__switch"><span /></span>
        </button>

        <p className="brain-count-summary" aria-label="Recall contents">
          <span><strong>{journalCount}</strong> journal {journalCount === 1 ? "moment" : "moments"}</span>
          <span><strong>{activePatternCount}</strong> chosen {activePatternCount === 1 ? "pattern" : "patterns"}</span>
          <span><strong>{adviceCount}</strong> past {adviceCount === 1 ? "reflection" : "reflections"}</span>
        </p>

        <details className="brain-layers">
          <summary>What recall can include <ChevronDown size={15} /></summary>
          <div><Feather size={14} /><span><strong>Journal moments</strong><small>Your original words and experiences</small></span></div>
          <div><Waves size={14} /><span><strong>Chosen patterns</strong><small>Working lessons you approved</small></span></div>
          <div><History size={14} /><span><strong>Past reflections</strong><small>Used for continuity, never as a fact</small></span></div>
        </details>

        <div className="brain-pattern-heading">
          <span>Chosen patterns</span>
          <small>Choose one only for a perspective check.</small>
        </div>
        <div className="memory-drawer-actions">
          <button onClick={onLog} type="button"><Plus size={17} /> Add to today</button>
          <button onClick={onImport} type="button"><FileUp size={17} /> Import an old note</button>
        </div>
        <div className="memory-drawer-list">
          {!memories.length && <div className="drawer-empty"><Waves size={22} /><p>No chosen patterns yet. Lethe will suggest one only when a reflection may matter beyond today.</p></div>}
          {memories.map((memory) => {
            const selected = memory.id === selectedId;
            const released = memory.status === "released";
            const rewritten = memory.status === "rewritten";
            const inactive = released || rewritten;
            return (
              <article className={`${selected ? "memory-drawer-item--selected" : ""} ${inactive ? "memory-drawer-item--released" : ""}`} key={memory.id}>
                <button aria-pressed={selected} disabled={inactive} onClick={() => onSelect(memory.id)} type="button">
                  <span className="memory-radio"><span /></span>
                  <span>
                    <strong>{memory.claim}</strong>
                    <small>{formatPatternKind(memory.kind)} / {formatPatternTiming(memory.temporalScope)}{released ? " / set down" : rewritten ? " / superseded" : ""}</small>
                  </span>
                </button>
                {selected && (
                  <div className="memory-drawer-detail">
                    <p>{memory.context || memory.detail}</p>
                    {memory.evidence[0] && <blockquote>“{memory.evidence[0].excerpt}”<cite>{memory.evidence[0].sourceTitle} / {formatDate(memory.evidence[0].observedAt)}</cite></blockquote>}
                    {profileMode === "live" && (
                      <button disabled={saving} onClick={() => onChangeStatus(memory, "released")} type="button"><ArrowDown size={15} /> Set this pattern down</button>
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
  const importTooShort = !draft
    && text.trim().length > 0
    && text.trim().length < LETHE_IMPORT_MIN_LENGTH;
  return (
    <div className="modal-layer" role="presentation" onMouseDown={onClose}>
      <section aria-labelledby="import-dialog-title" className="modal-card" aria-modal="true" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="modal-card__header">
          <div><span>Pattern import</span><h2 id="import-dialog-title">{draft ? "Choose what to keep" : "Bring in useful context"}</h2></div>
          <button aria-label="Close import" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>
        {!draft ? (
          <>
            <p className="modal-intro">Paste an old AI conversation or note. Lethe proposes reusable patterns; nothing is carried forward until you approve it.</p>
            {!aiReady && <div className="inline-warning"><Info size={17} /><p>Pattern extraction needs ChatGPT or an OpenAI API key. You can still save journal entries without AI.</p></div>}
            <label className="app-field"><span>Source name</span><input onChange={(event) => setTitle(event.target.value)} value={title} /></label>
            <label className="app-field"><span>Conversation or note</span><textarea aria-describedby={importTooShort ? "import-length-help" : undefined} aria-invalid={importTooShort || undefined} onChange={(event) => setText(event.target.value)} placeholder="Paste text here…" rows={9} value={text} /></label>
            {importTooShort && <p className="field-validation" id="import-length-help">Add at least {LETHE_IMPORT_MIN_LENGTH} characters so Lethe has enough context.</p>}
            <input className="sr-only" ref={fileRef} type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async (event) => {
              const file = event.target.files?.[0];
              if (!file) return;
              setTitle(file.name.replace(/\.[^.]+$/, ""));
              setText(await file.text());
            }} />
            <div className="modal-actions">
              <button className="secondary-action" onClick={() => fileRef.current?.click()} type="button"><Paperclip size={17} /> Choose file</button>
              <button className="primary-action" disabled={busy || !aiReady || text.trim().length < LETHE_IMPORT_MIN_LENGTH} onClick={() => onExtract(title.trim(), text.trim())} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Sparkles size={17} />} {busy ? "Reading for durable patterns…" : "Find durable patterns"}</button>
            </div>
          </>
        ) : (
          <>
            {draft.memories.length ? <p className="modal-intro">Select only the patterns you want Lethe to carry into future reflections.</p> : (
              <div className="import-empty-state"><LetheMark /><strong>Nothing durable stood out.</strong><p>That does not make the note unimportant. It means Lethe found no pattern worth carrying into future answers.</p></div>
            )}
            {draft.memories.length > 0 && <div className="import-review-list">
              {draft.memories.map((memory) => (
                <label key={memory.id}>
                  <input checked={approvedIds.includes(memory.id)} onChange={() => setApprovedIds((current) => current.includes(memory.id) ? current.filter((id) => id !== memory.id) : [...current, memory.id])} type="checkbox" />
                  <span><strong>{memory.claim}</strong><small>{memory.detail}</small></span>
                </label>
              ))}
            </div>}
            <div className="modal-actions">
              <button className="secondary-action" onClick={onBack} type="button">{draft.memories.length ? "Back" : "Try another note"}</button>
              {draft.memories.length > 0 && <button className="primary-action" disabled={busy || !approved.length} onClick={() => onSave(approved)} type="button">{busy ? <RefreshCw className="spin" size={17} /> : <Check size={17} />} Save {approved.length || ""} {approved.length === 1 ? "pattern" : "patterns"}</button>}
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
      <section aria-labelledby="ai-connection-title" className="modal-card ai-connect-card" aria-modal="true" onMouseDown={(event) => event.stopPropagation()} role="dialog">
        <div className="modal-card__header">
          <div><span>AI connection</span><h2 id="ai-connection-title">Use your ChatGPT subscription</h2></div>
          <button aria-label="Close AI connection" className="icon-button" onClick={onClose} type="button"><X size={20} /></button>
        </div>

        <p className="modal-intro">This local Lethe installation can use the Codex access included with an eligible ChatGPT plan. The connection stays on this computer and is separate from OpenAI API billing.</p>

        {connected ? (
          <div className="ai-account-state ai-account-state--connected">
            <span className="ai-account-state__icon"><ShieldCheck size={22} /></span>
            <div>
              <strong>ChatGPT connected</strong>
              <p>{planLabel}{connection.email ? ` / ${connection.email}` : ""}</p>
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
              <strong>The Codex companion is stopped</strong>
              <p>Restart the complete local app, or start only the companion in another terminal. It keeps the subscription credential on this computer and gives Lethe a narrow, no-tools generation channel.</p>
              <pre><code>npm run dev{"\n"}# or: npm run codex:gateway</code></pre>
            </div>
          </div>
        ) : connection.status === "unavailable" ? (
          <div className="ai-account-state ai-account-state--warning">
            <span className="ai-account-state__icon"><Info size={21} /></span>
            <div><strong>Run this project locally</strong><p>ChatGPT subscription access needs the native Codex companion. Clone Lethe and run <code>npm run setup</code>, then <code>npm run dev</code>.</p></div>
          </div>
        ) : connection.status === "api" ? (
          <div className="ai-account-state">
            <span className="ai-account-state__icon"><Bot size={21} /></span>
            <div><strong>OpenAI API fallback is active</strong><p>You can keep using your local API key, or connect ChatGPT to switch this installation to subscription-backed Codex.</p></div>
          </div>
        ) : (
          <div className="ai-account-state">
            <span className="ai-account-state__icon"><Bot size={21} /></span>
            <div><strong>ChatGPT is not connected</strong><p>Sign in through OpenAI’s device page. Your password and OAuth tokens never pass through the Lethe web app.</p></div>
          </div>
        )}

        {connection.error && !deviceLogin && <div className="inline-warning"><Info size={17} /><p>{connection.error}</p></div>}

        <div className="ai-privacy-note"><ShieldCheck size={15} /><p>Codex owns sign-in, refresh, and logout. Credentials remain in this installation; Lethe sends only the prompt and structured output schema to the loopback companion. Command and file tools are disabled.</p></div>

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
  const reflectionReceipt = row.reflectionReceipt && typeof row.reflectionReceipt === "object"
    ? row.reflectionReceipt as BrainContextReceipt
    : null;
  const memoryIds = Array.isArray(row.memoryIds)
    ? row.memoryIds.filter((id): id is string => typeof id === "string")
    : Array.isArray(row.memory_ids)
      ? row.memory_ids.filter((id): id is string => typeof id === "string")
      : [];
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {};

  return {
    id: String(row.id),
    title: typeof row.title === "string" ? row.title : "Journal entry",
    content: typeof row.content === "string" ? row.content : typeof row.body === "string" ? row.body : "",
    sourceDate: typeof row.sourceDate === "string" ? row.sourceDate : typeof row.source_date === "string" ? row.source_date : localDateKey(),
    reflection,
    reflectionReceipt,
    contentRevision: Number(row.contentRevision ?? row.content_revision ?? 1),
    reflectedRevision: row.reflectedRevision == null && row.reflected_revision == null ? null : Number(row.reflectedRevision ?? row.reflected_revision),
    memoryIds,
    carryId: typeof row.carryId === "string" ? row.carryId : typeof metadata.carryId === "string" ? metadata.carryId : null,
    originSourceId: typeof row.originSourceId === "string" ? row.originSourceId : typeof metadata.originSourceId === "string" ? metadata.originSourceId : null,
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
      observation: "Your first answer was no, yet the thought kept returning after the pressure of the moment passed.",
      lesson: "One possibility is that the public commitment feels heavier than the work itself. Keep the hesitation as information, not a permanent verdict about leadership.",
      nextStep: "Ask what a one-month trial would involve before deciding whether the role fits.",
      contextInfluences: [],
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
    reflectionReceipt: null,
    contentRevision: 1,
    reflectedRevision: 1,
    memoryIds: [],
    carryId: null,
    originSourceId: null,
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
  const [carries, setCarries] = useState<JournalCarry[]>([]);
  const [carrySavingSourceId, setCarrySavingSourceId] = useState<string | null>(null);
  const [carryResponse, setCarryResponse] = useState("");
  const [carryResolutionAction, setCarryResolutionAction] = useState<CarryResolutionAction | null>(null);
  const [partialLoadMessage, setPartialLoadMessage] = useState<string | null>(null);
  const [memories, setMemories] = useState<LetheMemory[]>([]);
  const [profileMode, setProfileMode] = useState<ProfileMode>(services.supabase ? "connecting" : "example");
  const [lensId, setLensId] = useState<string | null>(null);
  const [adviceEntries, setAdviceEntries] = useState<ChatEntry[]>([]);
  const [journalDraft, setJournalDraft] = useState("");
  const [draftHydratedFor, setDraftHydratedFor] = useState<string | null>(null);
  const [askDraft, setAskDraft] = useState("");
  const [composerMode, setComposerMode] = useState<ComposerMode>("journal");
  const [contextEntryId, setContextEntryId] = useState<string | null>(null);
  const [brainEnabled, setBrainEnabled] = useState(true);
  const [sending, setSending] = useState(false);
  const [reflectingIds, setReflectingIds] = useState<string[]>([]);
  const [promotingId, setPromotingId] = useState<string | null>(null);
  const [history, setHistory] = useState<CrossingHistoryItem[]>([]);
  const [adviceHistory, setAdviceHistory] = useState<AdviceHistoryItem[]>([]);
  const [brainStats, setBrainStats] = useState<BrainStats | null>(null);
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
  const [toast, setToast] = useState<AppToast | null>(null);
  const [presenceSettling, setPresenceSettling] = useState(false);
  const lethePresenceState: LethePresenceState = presenceSettling
    ? "settling"
    : sending || reflectingIds.length > 0
      ? "pondering"
      : composerMode === "ask"
        ? "listening"
        : "withdrawn";
  const isLetheFacing = lethePresenceState !== "withdrawn";
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);
  const presenceTimer = useRef<number | null>(null);
  const authEpoch = useRef(0);
  const authIdentity = useRef<string | null | undefined>(undefined);
  const journalOperationRef = useRef<JournalOperation | null>(null);
  const reflectionRequestIds = useRef(new Map<string, { revision: number; requestId: string }>());
  const carryResolutionRequest = useRef<{ signature: string; requestId: string } | null>(null);
  const turnFrameRefs = useRef<Array<HTMLImageElement | null>>([]);
  const turnAnimations = useRef<Animation[]>([]);
  const initialFacing = useRef(isLetheFacing);
  const facingRef = useRef(isLetheFacing);

  useEffect(() => {
    facingRef.current = isLetheFacing;
  }, [isLetheFacing]);

  useLayoutEffect(() => {
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const frames = turnFrameRefs.current;
    if (frames.length !== 3 || frames.some((frame) => !frame || typeof frame.animate !== "function")) return;

    const timelines: Keyframe[][] = [
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.02, easing: "cubic-bezier(.42, 0, .22, 1)" },
        { opacity: 1, offset: 0.34 },
        { opacity: 1, offset: 1 },
      ],
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.24 },
        { opacity: 0, offset: 0.25, easing: "cubic-bezier(.38, 0, .2, 1)" },
        { opacity: 1, offset: 0.66 },
        { opacity: 1, offset: 1 },
      ],
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.53 },
        { opacity: 0, offset: 0.54, easing: "cubic-bezier(.34, 0, .16, 1)" },
        { opacity: 1, offset: 1 },
      ],
    ];

    turnAnimations.current = frames.map((frame, index) => {
      const animation = frame!.animate(timelines[index], {
        duration: LETHE_TURN_DURATION,
        easing: "linear",
        fill: "both",
      });

      animation.pause();
      animation.currentTime = initialFacing.current ? LETHE_TURN_DURATION : 0;
      return animation;
    });

    const snapToPreference = () => {
      if (!motionQuery.matches) return;
      for (const animation of turnAnimations.current) {
        animation.pause();
        animation.currentTime = facingRef.current ? LETHE_TURN_DURATION : 0;
      }
    };
    motionQuery.addEventListener("change", snapToPreference);
    snapToPreference();

    return () => {
      motionQuery.removeEventListener("change", snapToPreference);
      turnAnimations.current.forEach((animation) => animation.cancel());
      turnAnimations.current = [];
    };
  }, [authStatus, previewMode]);

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    for (const animation of turnAnimations.current) {
      if (reduceMotion) {
        animation.pause();
        animation.updatePlaybackRate(isLetheFacing ? 1 : -1);
        animation.finish();
        continue;
      }
      const currentTime = Number(animation.currentTime ?? 0);
      const alreadyAtTarget = isLetheFacing
        ? currentTime >= LETHE_TURN_DURATION
        : currentTime <= 0;

      if (alreadyAtTarget) {
        animation.pause();
        continue;
      }

      animation.updatePlaybackRate(isLetheFacing ? 1 : -1);
      animation.play();
    }
  }, [isLetheFacing]);

  const notify = useCallback((message: string, tone: ToastTone = "success") => {
    setToast({ message, tone });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3800);
  }, []);

  const settlePresence = useCallback(() => {
    setPresenceSettling(true);
    if (presenceTimer.current) window.clearTimeout(presenceTimer.current);
    presenceTimer.current = window.setTimeout(() => setPresenceSettling(false), 960);
  }, []);

  useEffect(() => () => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    if (presenceTimer.current) window.clearTimeout(presenceTimer.current);
  }, []);

  const clearPrivateState = useCallback(() => {
    authEpoch.current += 1;
    setUserProfile(null);
    setJournalEntries([]);
    setCarries([]);
    setCarrySavingSourceId(null);
    setCarryResponse("");
    setCarryResolutionAction(null);
    setPartialLoadMessage(null);
    setMemories([]);
    setLensId(null);
    setAdviceEntries([]);
    setHistory([]);
    setAdviceHistory([]);
    setBrainStats(null);
    setJournalDraft("");
    setDraftHydratedFor(null);
    setAskDraft("");
    setComposerMode("journal");
    setContextEntryId(null);
    setBrainEnabled(true);
    setHistoryOpen(false);
    setMemoryOpen(false);
    setImportOpen(false);
    setImportDraft(null);
    setAccountOpen(false);
    setAiOpen(false);
    setDeviceLogin(null);
    setSending(false);
    setReflectingIds([]);
    setPromotingId(null);
    setImporting(false);
    setMemorySaving(false);
    setAccountBusy(false);
    setAiBusy(false);
    journalOperationRef.current = null;
    reflectionRequestIds.current.clear();
    carryResolutionRequest.current = null;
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
      const previousIdentity = authIdentity.current;
      if (typeof previousIdentity === "string") {
        removeStoredJournalDraft(previousIdentity);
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
    if (authStatus !== "signed_in" || !user) return;
    const timer = window.setTimeout(() => {
      const stored = readStoredJournalDraft(user.id);
      journalOperationRef.current = stored.operation;
      setJournalDraft(stored.content);
      setDraftHydratedFor(user.id);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [authStatus, user]);

  useEffect(() => {
    if (authStatus !== "signed_in" || !user || draftHydratedFor !== user.id) return;
    if (journalOperationRef.current?.content !== journalDraft) journalOperationRef.current = null;
    if (!journalDraft) {
      removeStoredJournalDraft(user.id);
      return;
    }
    const stored: StoredJournalDraft = {
      content: journalDraft,
      operation: journalOperationRef.current,
    };
    writeStoredJournalDraft(user.id, stored);
  }, [authStatus, draftHydratedFor, journalDraft, user]);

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
      const data = await response.json().catch(() => ({})) as CodexAccount & { error?: string; code?: string };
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
    const requestEpoch = authEpoch.current;
    setAiBusy(true);
    setAiConnection((current) => ({ ...current, status: "connecting", error: null }));
    try {
      const response = await fetch("/api/codex/login", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok) throw new Error(data.error || "ChatGPT sign-in could not start.");
      setDeviceLogin(data as CodexDeviceLogin);
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      const message = error instanceof Error ? error.message : "ChatGPT sign-in could not start.";
      setAiConnection((current) => ({ ...current, status: services.openai ? "api" : "offline", error: message }));
    } finally {
      if (requestEpoch === authEpoch.current) setAiBusy(false);
    }
  };

  const disconnectChatGpt = async () => {
    if (aiBusy || authStatus !== "signed_in" || !user) return;
    const requestEpoch = authEpoch.current;
    setAiBusy(true);
    try {
      const response = await fetch("/api/codex/logout", { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok) throw new Error(data.error || "ChatGPT could not be disconnected.");
      setDeviceLogin(null);
      setAiConnection({ connected: false, status: services.openai ? "api" : "disconnected" });
      notify("ChatGPT disconnected");
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "ChatGPT could not be disconnected.", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setAiBusy(false);
    }
  };

  const refreshHistory = useCallback(async () => {
    if (!services.supabase || authStatus !== "signed_in" || !user) return;
    const requestEpoch = authEpoch.current;
    try {
      const [crossingResponse, adviceResponse, brainResponse] = await Promise.all([
        fetch("/api/crossings", { cache: "no-store" }),
        fetch("/api/advice", { cache: "no-store" }),
        fetch("/api/brain", { cache: "no-store" }),
      ]);
      const [crossingData, adviceData, brainData] = await Promise.all([
        crossingResponse.json(),
        adviceResponse.json(),
        brainResponse.json(),
      ]);
      if (requestEpoch !== authEpoch.current) return;
      if (crossingResponse.ok && Array.isArray(crossingData.crossings)) setHistory(crossingData.crossings);
      if (adviceResponse.ok && Array.isArray(adviceData.advice)) setAdviceHistory(adviceData.advice);
      if (brainResponse.ok && brainData.brain) setBrainStats(brainData.brain as BrainStats);
    } catch {
      // Advice history is supplementary to the journal.
    }
  }, [authStatus, services.supabase, user]);

  const refreshProfile = useCallback(async () => {
    if (!services.supabase || authStatus !== "signed_in" || !user) return false;
    const requestEpoch = authEpoch.current;
    setProfileMode((current) => current === "live" || current === "empty" ? current : "connecting");
    const load = async (url: string) => {
      const response = await fetch(url, { cache: "no-store" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : `${url} is unavailable`);
      return data as Record<string, unknown>;
    };
    const [memoryResult, profileResult, journalResult, carryResult] = await Promise.allSettled([
      load("/api/memories"),
      load("/api/profile"),
      load("/api/journal"),
      load("/api/journal/carries"),
    ]);
    if (requestEpoch !== authEpoch.current) return false;

    const partialFailure = !(memoryResult.status === "fulfilled" && Array.isArray(memoryResult.value.memories))
      || !(profileResult.status === "fulfilled" && profileResult.value.profile)
      || !(journalResult.status === "fulfilled" && Array.isArray(journalResult.value.entries))
      || !(carryResult.status === "fulfilled" && Array.isArray(carryResult.value.carries));
    setPartialLoadMessage(partialFailure
      ? "Some saved details couldn’t refresh. What is already here has not been replaced."
      : null);

    let nextMemoryCount: number | null = null;
    let nextJournalCount: number | null = null;
    if (memoryResult.status === "fulfilled" && Array.isArray(memoryResult.value.memories)) {
      const savedMemories = (memoryResult.value.memories as Record<string, unknown>[]).map(normaliseDatabaseMemory);
      nextMemoryCount = savedMemories.length;
      setMemories(savedMemories);
      setLensId((current) => savedMemories.some((memory) => memory.id === current && (memory.status === "active" || memory.status === "contextualized"))
        ? current
        : (savedMemories.find((memory) => memory.reviewAt && (memory.status === "active" || memory.status === "contextualized")) ?? savedMemories.find((memory) => memory.status === "active" || memory.status === "contextualized"))?.id ?? null);
    }
    if (profileResult.status === "fulfilled" && profileResult.value.profile) {
      setUserProfile(profileResult.value.profile as UserProfile);
    }
    if (journalResult.status === "fulfilled" && Array.isArray(journalResult.value.entries)) {
      const savedEntries = (journalResult.value.entries as Record<string, unknown>[]).map(normaliseJournalEntry);
      nextJournalCount = savedEntries.length;
      setJournalEntries(savedEntries);
    }
    if (carryResult.status === "fulfilled" && Array.isArray(carryResult.value.carries)) {
      setCarries((carryResult.value.carries as Record<string, unknown>[]).map(normaliseJournalCarry));
    }

    const loadedPersonalData = nextJournalCount !== null || nextMemoryCount !== null;
    setProfileMode((current) => {
      if (!loadedPersonalData) return current === "connecting" ? "error" : current;
      if ((nextJournalCount ?? 0) > 0 || (nextMemoryCount ?? 0) > 0) return "live";
      if ((nextJournalCount === null || nextMemoryCount === null) && current === "live") return "live";
      return "empty";
    });
    void refreshHistory();
    return journalResult.status === "fulfilled";
  }, [authStatus, refreshHistory, services.supabase, user]);

  useEffect(() => {
    if (authStatus !== "signed_in" || !user) return;
    const timer = window.setTimeout(() => void refreshProfile(), 0);
    return () => window.clearTimeout(timer);
  }, [authStatus, refreshProfile, user]);

  useEffect(() => {
    if (composerMode !== "ask" || !adviceEntries.length) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    endRef.current?.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "end" });
  }, [adviceEntries, composerMode]);

  const activeMemories = useMemo(
    () => memories.filter((memory) => memory.status === "active" || memory.status === "contextualized"),
    [memories],
  );
  const lensMemory = activeMemories.find((memory) => memory.id === lensId) ?? activeMemories[0] ?? null;
  const contextEntry = journalEntries.find((entry) => entry.id === contextEntryId) ?? null;
  const openCarry = carries.find((carry) => carry.status === "open") ?? null;
  const dueCarry = openCarry && openCarry.dueOn <= localDateKey() ? openCarry : null;
  const brainJournalCount = brainStats?.journalMoments ?? journalEntries.length;
  const brainPatternCount = brainStats?.approvedPatterns ?? activeMemories.length;
  const brainAdviceCount = brainStats?.pastAdvice ?? adviceHistory.length;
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
    const requestEpoch = authEpoch.current;
    const existingOperation = reflectionRequestIds.current.get(entry.id);
    const requestId = existingOperation?.revision === entry.contentRevision
      ? existingOperation.requestId
      : crypto.randomUUID();
    reflectionRequestIds.current.set(entry.id, { revision: entry.contentRevision, requestId });
    setReflectingIds((current) => [...current, entry.id]);
    try {
      const response = await fetch(`/api/journal/${entry.id}/reflect`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId, useBrain: brainEnabled }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.entry) {
        if (data.code === "codex_auth_required" || data.code === "codex_gateway_offline") setAiOpen(true);
        if (data.code === "reflection_in_progress") {
          notify("Another reflection is already settling. Your journal entry is safe.", "neutral");
          return;
        }
        throw new Error(data.error || "Reflection could not finish");
      }
      const reflected = normaliseJournalEntry(data.entry as Record<string, unknown>);
      setJournalEntries((current) => current.map((item) => item.id === reflected.id ? reflected : item));
      reflectionRequestIds.current.delete(entry.id);
      settlePresence();
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      if (!quiet) notify(error instanceof Error ? error.message : "Reflection could not finish", "error");
      else notify("Your entry was saved. The reflection can be added later.", "neutral");
    } finally {
      if (requestEpoch === authEpoch.current) {
        setReflectingIds((current) => current.filter((id) => id !== entry.id));
      }
    }
  };

  const saveJournalEntry = async () => {
    const content = journalDraft.trim();
    if (!content || sending) return;
    if (authStatus !== "signed_in" || !user) {
      setPreviewMode(false);
      return;
    }
    const requestEpoch = authEpoch.current;
    const operation = journalOperationRef.current?.content === content
      ? journalOperationRef.current
      : { requestId: crypto.randomUUID(), content, sourceDate: localDateKey() };
    journalOperationRef.current = operation;
    writeStoredJournalDraft(user.id, { content, operation });
    setSending(true);
    try {
      const response = await fetch("/api/journal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ requestId: operation.requestId, content, sourceDate: operation.sourceDate }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.entry) throw new Error(data.error || "This entry could not be saved");
      const saved = normaliseJournalEntry(data.entry as Record<string, unknown>);
      const alreadyPresent = journalEntries.some((entry) => entry.id === saved.id);
      setJournalEntries((current) => current.some((entry) => entry.id === saved.id)
        ? current.map((entry) => entry.id === saved.id ? saved : entry)
        : [saved, ...current]);
      if (!alreadyPresent) {
        setBrainStats((current) => current
          ? { ...current, journalMoments: current.journalMoments + 1 }
          : current);
      }
      journalOperationRef.current = null;
      removeStoredJournalDraft(user.id);
      setJournalDraft("");
      if (!userProfile?.onboardingCompleted) {
        void fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ onboardingCompleted: true }) });
      }
      notify(aiReady ? "Saved to today. Looking for one useful reflection…" : "Saved to today");
      if (aiReady) void reflectOnEntry(saved, true);
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      const message = error instanceof Error ? error.message : "This entry could not be saved.";
      notify(`${message.replace(/\.$/, "")} Your draft is still here.`, "error");
    } finally {
      if (requestEpoch === authEpoch.current) setSending(false);
    }
  };

  const carryEntryForward = async (entry: JournalEntry) => {
    if (!entry.reflection || carrySavingSourceId) return;
    if (authStatus !== "signed_in" || !user) {
      setPreviewMode(false);
      return;
    }
    const requestEpoch = authEpoch.current;
    setCarrySavingSourceId(entry.id);
    try {
      const response = await fetch("/api/journal/carries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: entry.id,
          sourceRevision: entry.contentRevision,
          dueOn: tomorrowDateKey(),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.carry) throw new Error(data.error || "This could not be carried forward.");
      const savedCarry = normaliseJournalCarry(data.carry as Record<string, unknown>);
      setCarries((current) => {
        const withoutSaved = current
          .filter((carry) => carry.id !== savedCarry.id)
          .map((carry) => carry.status === "open" ? { ...carry, status: "released" as const, resolvedAt: new Date().toISOString() } : carry);
        return [savedCarry, ...withoutSaved];
      });
      setCarryResponse("");
      carryResolutionRequest.current = null;
      notify("This will return tomorrow.");
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "This could not be carried forward.", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setCarrySavingSourceId(null);
    }
  };

  const resolveDueCarry = async (action: CarryResolutionAction) => {
    if (!dueCarry || carryResolutionAction) return;
    const writtenResponse = carryResponse.trim();
    if (action === "answered" && !writtenResponse) return;
    if (authStatus !== "signed_in" || !user) return;
    const requestEpoch = authEpoch.current;
    const signature = `${dueCarry.id}:${action}:${action === "answered" ? writtenResponse : ""}`;
    const requestId = carryResolutionRequest.current?.signature === signature
      ? carryResolutionRequest.current.requestId
      : crypto.randomUUID();
    carryResolutionRequest.current = { signature, requestId };
    setCarryResolutionAction(action);
    try {
      const response = await fetch(`/api/journal/carries/${dueCarry.id}/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId,
          action,
          ...(action === "answered" ? { response: writtenResponse, sourceDate: localDateKey() } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.carry) throw new Error(data.error || "This return could not be saved.");

      const resolvedCarry = normaliseJournalCarry(data.carry as Record<string, unknown>);
      setCarries((current) => current.some((carry) => carry.id === resolvedCarry.id)
        ? current.map((carry) => carry.id === resolvedCarry.id ? resolvedCarry : carry)
        : [resolvedCarry, ...current]);
      setCarryResponse("");
      carryResolutionRequest.current = null;

      if (data.entry) {
        const returnedEntry = normaliseJournalEntry(data.entry as Record<string, unknown>);
        const alreadyPresent = journalEntries.some((entry) => entry.id === returnedEntry.id);
        setJournalEntries((current) => current.some((entry) => entry.id === returnedEntry.id)
          ? current.map((entry) => entry.id === returnedEntry.id ? returnedEntry : entry)
          : [returnedEntry, ...current]);
        if (!alreadyPresent) {
          setBrainStats((current) => current ? { ...current, journalMoments: current.journalMoments + 1 } : current);
        }
        notify("What happened is now part of today.");
        if (aiReady) void reflectOnEntry(returnedEntry, true);
      } else if (action === "not_tried") {
        notify("Not trying it is an honest answer. Nothing else was added.", "neutral");
      } else {
        notify("Set down. It will not keep waiting for you.", "neutral");
      }
      settlePresence();
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "This return could not be saved.", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setCarryResolutionAction(null);
    }
  };

  const promotePattern = async (entry: JournalEntry) => {
    const candidate = entry.reflection?.memoryCandidate;
    if (!candidate || promotingId) return;
    if (authStatus !== "signed_in") {
      setPreviewMode(false);
      return;
    }
    const requestEpoch = authEpoch.current;
    setPromotingId(entry.id);
    try {
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId: entry.id, sourceRevision: entry.contentRevision, memories: [candidate] }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.saved) throw new Error(data.error || "This pattern could not be kept");
      await refreshProfile();
      if (requestEpoch !== authEpoch.current) return;
      notify("Pattern kept. You can set it down or restore it anytime.");
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "This pattern could not be kept", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setPromotingId(null);
    }
  };

  const askLethe = async (
    rawQuestion?: string,
    retryEntry?: Extract<ChatEntry, { kind: "advice" }>,
  ) => {
    const question = (retryEntry?.question ?? rawQuestion ?? askDraft).trim();
    if (question.length < LETHE_QUESTION_MIN_LENGTH || sending) return;
    if (authStatus !== "signed_in" || !user) {
      setPreviewMode(false);
      return;
    }
    if (!aiReady) {
      setAiOpen(true);
      return;
    }
    const requestEpoch = authEpoch.current;
    const pinnedSourceId = retryEntry?.pinnedSourceId ?? contextEntry?.id ?? null;
    const useBrain = retryEntry?.brainEnabled ?? brainEnabled;
    const entryId = retryEntry?.id ?? crypto.randomUUID();
    const requestId = retryEntry?.requestId ?? crypto.randomUUID();
    if (retryEntry) {
      setAdviceEntries((current) => current.map((entry) => entry.id === entryId
        ? { ...entry, status: "loading", error: undefined }
        : entry));
    } else {
      setAdviceEntries((current) => [...current, {
        id: entryId,
        kind: "advice",
        question,
        pinnedSourceId,
        brainEnabled: useBrain,
        status: "loading",
        recommendation: null,
        receipt: null,
        requestId,
        generation: null,
        createdAt: new Date().toISOString(),
      }]);
      setAskDraft("");
      setContextEntryId(null);
    }
    setSending(true);
    try {
      const response = await fetch("/api/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId,
          question,
          pinnedSourceIds: pinnedSourceId ? [pinnedSourceId] : [],
          useBrain,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.recommendation) {
        if (data.code === "codex_auth_required" || data.code === "codex_gateway_offline") setAiOpen(true);
        throw new Error(data.error || "The perspective could not finish");
      }
      const receipt = (data.receipt ?? {
        enabled: useBrain,
        version: 1,
        items: [],
      }) as BrainContextReceipt;
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? {
        ...item,
        status: "complete",
        recommendation: data.recommendation as BrainRecommendation,
        receipt,
        requestId,
        generation: normaliseGeneration(data.generation),
        recommendationId: typeof data.recommendationId === "string" ? data.recommendationId : null,
        persisted: data.persisted === true,
      } as ChatEntry : item));
      settlePresence();
      if (data.persisted === true) void refreshHistory();
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      const message = error instanceof Error ? error.message : "The perspective could not finish";
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "error", error: message } as ChatEntry : item));
    } finally {
      if (requestEpoch === authEpoch.current) setSending(false);
    }
  };

  const runCrossing = async (question: string) => {
    if (!question || sending || !lensMemory || authStatus !== "signed_in") return;
    const requestEpoch = authEpoch.current;
    const entryId = crypto.randomUUID();
    setAdviceEntries((current) => [...current, { id: entryId, kind: "crossing", question, memoryId: lensMemory.id, status: "loading", result: null, createdAt: new Date().toISOString() }]);
    setSending(true);
    try {
      const response = await fetch("/api/compare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, memoryIds: memories.map((memory) => memory.id), releasedMemoryIds: [lensMemory.id], demo: false }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok) throw new Error(data.error || "The perspective check could not finish");
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "complete", result: data } as ChatEntry : item));
      settlePresence();
      if (data.persisted) await refreshHistory();
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      const message = error instanceof Error ? error.message : "The perspective check could not finish";
      setAdviceEntries((current) => current.map((item) => item.id === entryId ? { ...item, status: "error", error: message } as ChatEntry : item));
    } finally {
      if (requestEpoch === authEpoch.current) setSending(false);
    }
  };

  const askAboutEntry = (entry: JournalEntry) => {
    setComposerMode("ask");
    setContextEntryId(entry.id);
    setAskDraft("What should I pay attention to or try next after this?");
    window.setTimeout(() => composerRef.current?.focus(), 0);
  };

  const persistMemoryChange = async (memory: LetheMemory, status: MemoryStatus) => {
    if (profileMode !== "live" || authStatus !== "signed_in") return;
    const requestEpoch = authEpoch.current;
    setMemorySaving(true);
    try {
      const response = await fetch(`/api/memories/${memory.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok) throw new Error(data.error || "Pattern could not be updated");
      await refreshProfile();
      if (requestEpoch !== authEpoch.current) return;
      notify(status === "active" ? "Pattern restored. It may guide future answers." : "Pattern set down. It will not guide new answers.");
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "Pattern could not be updated", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setMemorySaving(false);
    }
  };

  const extractConversation = async (title: string, text: string) => {
    if (authStatus !== "signed_in") return;
    const requestEpoch = authEpoch.current;
    setImporting(true);
    try {
      const response = await fetch("/api/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title, text, sourceDate: null }) });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok) throw new Error(data.error || "Import failed");
      const extracted = (data.memories as Array<Partial<LetheMemory> & Record<string, unknown>>).map((memory) => normaliseExtractedMemory(memory, title));
      setImportDraft({ title, memories: extracted });
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "The import could not finish", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setImporting(false);
    }
  };

  const saveImportedMemories = async (approved: LetheMemory[]) => {
    if (!importDraft || authStatus !== "signed_in") return;
    const requestEpoch = authEpoch.current;
    setImporting(true);
    try {
      const response = await fetch("/api/memories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source: { title: importDraft.title, sourceType: "conversation", sourceDate: null }, memories: approved.map(serialiseMemory) }),
      });
      const data = await response.json().catch(() => ({}));
      if (requestEpoch !== authEpoch.current) return;
      if (!response.ok || !data.saved) throw new Error(data.error || "Chosen patterns could not be saved");
      await refreshProfile();
      if (requestEpoch !== authEpoch.current) return;
      setImportDraft(null);
      setImportOpen(false);
      notify(`${approved.length} ${approved.length === 1 ? "pattern" : "patterns"} added`);
    } catch (error) {
      if (requestEpoch !== authEpoch.current) return;
      notify(error instanceof Error ? error.message : "Chosen patterns could not be saved", "error");
    } finally {
      if (requestEpoch === authEpoch.current) setImporting(false);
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
    setAskDraft("");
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

  const openAdviceHistoryItem = (item: AdviceHistoryItem) => {
    setAdviceEntries([{
      id: item.id,
      kind: "advice",
      question: item.question,
      pinnedSourceId: null,
      brainEnabled: item.receipt.enabled,
      status: "complete",
      recommendation: item.recommendation,
      receipt: item.receipt,
      requestId: crypto.randomUUID(),
      generation: item.generation ?? null,
      recommendationId: item.id,
      persisted: true,
      createdAt: item.createdAt,
    }]);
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
    setAdviceHistory([]);
    setBrainStats(null);
    setAdviceEntries([]);
    setComposerMode("journal");
    setAiConnection({ connected: false, status: "unavailable" });
  };

  const signOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || accountBusy) return;
    const signingOutUserId = user?.id ?? null;
    setAccountBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "local" });
    setAccountBusy(false);
    if (error) notify(error.message, "error");
    else if (signingOutUserId) removeStoredJournalDraft(signingOutUserId);
  };

  const saveDisplayName = async (displayName: string) => {
    const requestEpoch = authEpoch.current;
    const response = await fetch("/api/profile", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ displayName }) });
    const data = await response.json().catch(() => ({}));
    if (requestEpoch !== authEpoch.current) return;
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

  const fillAskStarter = (prompt: string) => {
    setAskDraft(prompt);
    window.setTimeout(() => {
      composerRef.current?.focus();
      composerRef.current?.setSelectionRange(prompt.length, prompt.length);
    }, 0);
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
  const draft = composerMode === "journal" ? journalDraft : askDraft;
  const trimmedDraft = draft.trim();
  const questionTooShort = composerMode === "ask"
    && trimmedDraft.length > 0
    && trimmedDraft.length < LETHE_QUESTION_MIN_LENGTH;
  const presenceCue = lethePresenceState === "pondering"
    ? "Lethe is considering"
    : lethePresenceState === "settling"
      ? "The water settles"
      : lethePresenceState === "listening"
        ? "Lethe is listening"
        : "Lethe looks away";

  if (authStatus === "checking") {
    return <main className="auth-shell auth-shell--loading"><div className="auth-loading"><LetheMark /><RefreshCw className="spin" size={18} /><p>Opening your private Lethe journal…</p></div></main>;
  }

  if (!user && !previewMode) return <AuthGate configured={authStatus !== "unconfigured"} onPreview={enterPreview} />;

  return (
    <div className="journal-app" data-lethe-presence={lethePresenceState}>
      <div className="lethe-presence" aria-hidden="true">
        <div className="lethe-presence__art">
          <Image
            alt=""
            className="lethe-presence__scene lethe-presence__base"
            fill
            priority
            sizes="100vw"
            src="/lethe-presence-withdrawn.webp"
            unoptimized
          />
          <div className="lethe-presence__turn-stack">
            {[
              "/lethe-presence-turn-01.webp",
              "/lethe-presence-turn-02.webp",
              "/lethe-presence-listening.webp",
            ].map((src, index) => (
              <Image
                alt=""
                className={`lethe-presence__scene lethe-presence__pose lethe-presence__pose--${index + 1}`}
                fill
                key={src}
                loading="lazy"
                ref={(node) => {
                  turnFrameRefs.current[index] = node;
                }}
                sizes="100vw"
                src={src}
                unoptimized
              />
            ))}
          </div>
        </div>
        <span className="lethe-presence__aura" />
        <span className="lethe-presence__current lethe-presence__current--upper" />
        <span className="lethe-presence__current lethe-presence__current--lower" />
        <span className="lethe-presence__mist" />
      </div>

      <header className="journal-header">
        <div className="journal-header__left">
          <button aria-label="Open past advice" className="icon-button" onClick={() => setHistoryOpen(true)} type="button"><History size={20} /></button>
          <button className="journal-brand" onClick={openJournal} type="button"><AssistantMark /><span><strong>Lethe</strong><small>ΛΗΘΗ</small></span></button>
        </div>
        <div className="journal-header__right">
          <button aria-label={`Open recall with ${brainJournalCount} journal moments and ${brainPatternCount} chosen patterns`} className="patterns-button" onClick={() => setMemoryOpen(true)} type="button"><Waves size={17} /><span>Recall</span></button>
          <button aria-label={user ? "Open your account" : "Sign in"} className="account-button" onClick={() => user ? setAccountOpen(true) : setPreviewMode(false)} type="button">{user ? accountInitial : <UserRound size={17} />}</button>
        </div>
      </header>

      <main className="journal-main">
        <div className="journal-scroll">
          <div className="journal-page">
            <section className="journal-welcome">
              <div className="journal-welcome__copy">
                <p><CalendarDays size={15} /> {dateLabel}</p>
                <h1>{profileError
                  ? "Your journal didn’t load."
                  : composerMode === "ask"
                    ? `What would you like to see more clearly${user ? `, ${firstName}` : ""}?`
                    : `What stayed with you today${user ? `, ${firstName}` : ""}?`}</h1>
                <span>{profileError
                  ? "Your journal could not be loaded. Nothing was changed."
                  : composerMode === "ask"
                    ? "Ask one real question. Recall stays in your hands."
                    : "Set down what happened in your own words. Reflection comes after."}</span>
                {profileError && <button className="text-action" onClick={() => void refreshProfile()} type="button"><RefreshCw size={15} /> Try loading again</button>}
              </div>
            </section>

            {partialLoadMessage && (
              <div className="partial-load-warning" role="status">
                <Info size={16} />
                <span>{partialLoadMessage}</span>
                <button onClick={() => void refreshProfile()} type="button"><RefreshCw size={14} /> Try loading again</button>
              </div>
            )}

            {composerMode === "journal" ? (
              <>
                {dueCarry && (
                  <DueCarryCard
                    busyAction={carryResolutionAction}
                    carry={dueCarry}
                    onResolve={(action) => void resolveDueCarry(action)}
                    onResponseChange={setCarryResponse}
                    response={carryResponse}
                  />
                )}
              <section className="journal-timeline" aria-label="Journal entries">
                {profileMode === "connecting" ? (
                  <div className="journal-loading"><RefreshCw className="spin" size={18} /><span>Opening your recent entries…</span></div>
                ) : journalGroups.length ? journalGroups.map(([day, dayEntries]) => (
                  <section className="journal-day" key={day}>
                    <div className="journal-day__heading"><span>{formatRelativeDate(`${day}T12:00:00`)}</span><small>{formatDate(day)}</small></div>
                    <div className="journal-day__entries">
                      {dayEntries.map((entry) => {
                        const entryCarry = carries.find((carry) => carry.sourceId === entry.id && carry.sourceRevision === entry.contentRevision) ?? null;
                        return <JournalEntryCard aiReady={aiReady} carry={entryCarry} carryBusy={carrySavingSourceId === entry.id} entry={entry} hasDifferentOpenCarry={Boolean(openCarry && openCarry.sourceId !== entry.id)} key={entry.id} onAsk={askAboutEntry} onCarry={(item) => void carryEntryForward(item)} onPromote={promotePattern} onReflect={(item) => void reflectOnEntry(item)} promoting={promotingId === entry.id} reflecting={reflectingIds.includes(entry.id)} />;
                      })}
                    </div>
                  </section>
                )) : !profileError ? (
                  <div className="journal-empty-state"><LetheMark /><h2>Nothing has been set down yet.</h2><p>Write one real moment. Lethe will reflect it, and you can choose one small thing to revisit tomorrow.</p></div>
                ) : null}
              </section>
              </>
            ) : (
              <section className="advice-workspace" aria-label="Lethe advice">
                {!adviceEntries.length ? (
                  <div className="ask-starters">
                    <div><Compass size={19} /><span><strong>Ask about one real thing.</strong><small>A decision, a recurring reaction, or the next small step.</small></span></div>
                    <div className="ask-starter-list">
                      {starterPrompts.map((prompt) => <button disabled={sending} key={prompt} onClick={() => fillAskStarter(prompt)} type="button">{prompt}<ChevronRight size={15} /></button>)}
                    </div>
                  </div>
                ) : (
                  <div className="advice-list">
                    {adviceEntries.map((entry) => entry.kind === "advice"
                      ? <AdviceCard canCheckPerspective={Boolean(lensMemory) && entry.status === "complete"} entry={entry} key={entry.id} onCheckPerspective={(question) => void runCrossing(question)} onRetry={(failedEntry) => void askLethe(undefined, failedEntry)} />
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

        <div className="ritual-dock">
          <div className="ritual-dock__inner">
            {previewMode && <div className="preview-banner"><BookOpen size={16} /><span>This is a sample journal. Sign in when you’re ready to make it yours.</span><button onClick={() => setPreviewMode(false)} type="button">Sign in</button></div>}
            {authStatus === "signed_in" && composerMode === "ask" && !aiReady && <div className="connection-banner"><Bot size={17} /><span>Connect ChatGPT to get a private reflection. Journal entries can still be saved without AI.</span><button onClick={() => setAiOpen(true)} type="button">Connect</button></div>}

            <section className={`journal-capture journal-capture--${composerMode}`} aria-label={composerMode === "journal" ? "Add to today" : "Ask Lethe"}>
              <span aria-hidden="true" className="capture-current" />
              <div className="capture-tabs" role="tablist" aria-label="Choose what to do">
                <button aria-selected={composerMode === "journal"} onClick={() => switchMode("journal")} role="tab" type="button"><Feather size={16} weight="duotone" /> Journal</button>
                <button aria-selected={composerMode === "ask"} onClick={() => switchMode("ask")} role="tab" type="button"><Compass size={16} weight="duotone" /> Ask Lethe</button>
              </div>
              <p aria-live="polite" className={`capture-presence capture-presence--${lethePresenceState}`}><span aria-hidden="true" />{presenceCue}</p>

              <div className={`capture-body capture-body--${composerMode}`} key={composerMode}>
                {composerMode === "ask" && (
                  <div className={`brain-search-note ${brainEnabled ? "brain-search-note--on" : "brain-search-note--off"}`}>
                    <span className="brain-search-note__icon"><Waves size={16} /></span>
                    <span>
                      <strong>{brainEnabled ? "Recall is on" : "Recall is off"}</strong>
                      <small>{brainEnabled
                        ? "Lethe will carry only a few relevant moments into this answer."
                        : contextEntry ? "Only your pinned journal moment will be used." : "Your journal will not be searched."}</small>
                    </span>
                    <button aria-pressed={brainEnabled} onClick={() => setBrainEnabled((enabled) => !enabled)} type="button">{brainEnabled ? "Turn off" : "Turn on"}</button>
                  </div>
                )}

                {composerMode === "ask" && contextEntry && (
                  <div className="journal-context-chip"><Feather size={14} /><span>Pinned: your entry from {formatRelativeDate(contextEntry.createdAt)}</span><button aria-label="Remove pinned journal moment" onClick={() => setContextEntryId(null)} type="button"><X size={15} /></button></div>
                )}

                <textarea
                  aria-describedby={questionTooShort ? "question-length-help" : undefined}
                  aria-invalid={questionTooShort || undefined}
                  aria-label={composerMode === "journal" ? "What happened today" : "Question for Lethe"}
                  disabled={sending || profileMode === "connecting"}
                  maxLength={composerMode === "journal" ? 10_000 : 1_000}
                  onChange={(event) => {
                    if (composerMode === "journal") setJournalDraft(event.target.value);
                    else setAskDraft(event.target.value);
                    event.target.style.height = "auto";
                    event.target.style.height = `${Math.min(event.target.scrollHeight, 180)}px`;
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      submitComposer();
                    }
                  }}
                  placeholder={composerMode === "journal" ? "Write the moment as it happened…" : "What are you trying to understand?"}
                  ref={composerRef}
                  rows={2}
                  value={draft}
                />
                {questionTooShort && <p className="field-validation field-validation--composer" id="question-length-help">Ask with at least {LETHE_QUESTION_MIN_LENGTH} characters.</p>}
              </div>

              <div className="capture-footer">
                <div>
                  {composerMode === "journal" ? (
                    <button className="capture-secondary" onClick={openImport} type="button"><FileUp size={16} /> Import</button>
                  ) : (
                    <button className="capture-secondary" onClick={() => setMemoryOpen(true)} type="button"><Waves size={16} /> Recall</button>
                  )}
                </div>
                <button aria-label={composerMode === "journal" ? "Save journal entry" : "Ask Lethe"} className="capture-submit" disabled={!trimmedDraft || questionTooShort || sending || profileMode === "connecting"} onClick={submitComposer} type="button">
                  {sending ? <RefreshCw className="spin" size={18} /> : composerMode === "journal" ? <Feather size={18} weight="duotone" /> : <ArrowUp size={18} />}
                  <span>{!user ? "Sign in" : composerMode === "journal" ? aiReady ? "Save & reflect" : "Save" : "Ask"}</span>
                </button>
              </div>
              <p className="capture-privacy"><ShieldCheck size={14} /> {composerMode === "journal"
                ? "While you write, Lethe turns away. Reflection begins only after you save. Draft kept only in this tab until saved."
                : brainEnabled
                  ? "Every recalled moment will be shown with the answer."
                  : "No journal context will be included with this question."}</p>
            </section>
          </div>
        </div>
      </main>

      <HistoryDrawer advice={adviceHistory} history={history} onClose={() => setHistoryOpen(false)} onNewChat={startNewAsk} onSelect={openHistoryItem} onSelectAdvice={openAdviceHistoryItem} open={historyOpen} />
      <BrainDrawer adviceCount={brainAdviceCount} brainEnabled={brainEnabled} journalCount={brainJournalCount} memories={memories} onChangeStatus={persistMemoryChange} onClose={() => setMemoryOpen(false)} onImport={openImport} onLog={openJournal} onSelect={setLensId} onToggleBrain={() => setBrainEnabled((enabled) => !enabled)} open={memoryOpen} profileMode={profileMode} saving={memorySaving} selectedId={lensMemory?.id ?? null} />
      <ImportDialog aiReady={aiReady} busy={importing} draft={importDraft} key={importDraft ? "review" : "paste"} onBack={() => setImportDraft(null)} onClose={() => { setImportOpen(false); setImportDraft(null); }} onExtract={extractConversation} onSave={saveImportedMemories} open={importOpen} />
      <AiConnectionDialog busy={aiBusy} connection={aiConnection} deviceLogin={deviceLogin} onClose={() => setAiOpen(false)} onConnect={() => void startChatGptLogin()} onDisconnect={() => void disconnectChatGpt()} open={aiOpen} services={services} />
      {user && <AccountDialog aiConnected={aiConnection.status === "connected"} aiLabel={aiLabel} busy={accountBusy} displayName={displayName} memoryCount={activeMemories.length} onClose={() => setAccountOpen(false)} onOpenAi={() => { setAccountOpen(false); setAiOpen(true); }} onSaveName={saveDisplayName} onSignOut={signOut} open={accountOpen} user={user} />}
      <PasswordResetDialog onComplete={finishPasswordReset} open={passwordResetOpen && Boolean(user)} />
      {toast && <div className={`app-toast app-toast--${toast.tone}`} role={toast.tone === "error" ? "alert" : "status"}>{toast.tone === "error" ? <Info size={16} /> : toast.tone === "success" ? <Check size={16} /> : <Waves size={16} />} {toast.message}</div>}
    </div>
  );
}
