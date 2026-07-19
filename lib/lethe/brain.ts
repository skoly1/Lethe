import type {
  BrainContextAuthority,
  BrainContextInfluence,
  BrainContextKind,
  BrainContextReceipt,
  BrainReceiptItem,
  BrainRecommendation,
  BrainSelectionReason,
} from "@/lib/lethe/types";
import type { VerifiedSupabaseUser } from "@/lib/supabase/auth";

const MAX_PATTERN_ITEMS = 8;
const MAX_PATTERN_CANDIDATES = 16;
const MAX_PATTERN_EVIDENCE_ROWS = 64;
const MAX_PATTERN_CHARS = 6_000;
const MAX_JOURNAL_CHARS = 9_000;
const MAX_ADVICE_CHARS = 2_400;
const MEMORY_SELECT = "id, claim, detail, kind, status, temporal_scope, confidence, first_seen_at, last_confirmed_at, review_at, context, created_at";

const STOP_WORDS = new Set([
  "about", "after", "again", "also", "because", "before", "being", "could",
  "does", "from", "have", "help", "into", "just", "like", "more", "much",
  "should", "some", "than", "that", "their", "them", "then", "there", "these",
  "they", "this", "those", "through", "want", "what", "when", "where", "which",
  "while", "with", "would", "your", "youre",
]);

type RecallRow = {
  context_id: string;
  authority: BrainContextAuthority;
  item_type: "journal" | "prior_advice";
  item_id: string;
  title: string;
  excerpt: string;
  occurred_at: string | null;
  selection_reason: Exclude<BrainSelectionReason, "approved">;
  score: number;
  source_revision: number | null;
};

type MemoryRow = {
  id: string;
  claim: string;
  detail: string;
  kind: string;
  status: string;
  temporal_scope: string;
  confidence: number;
  first_seen_at: string | null;
  last_confirmed_at: string | null;
  review_at: string | null;
  context: string | null;
  created_at: string;
  memory_evidence?: Array<{
    excerpt: string;
    observed_at: string | null;
    relationship: string;
    sources: { title: string } | null;
  }>;
};

type MemoryEvidenceRow = {
  memory_id: string;
  excerpt: string;
  observed_at: string | null;
  relationship: string;
  sources: { title: string } | null;
};

export type BrainContextItem = {
  contextId: string;
  authority: BrainContextAuthority;
  kind: BrainContextKind;
  itemId: string;
  title: string;
  text: string;
  occurredAt: string | null;
  selectionReason: BrainSelectionReason;
  score: number;
  sourceRevision: number | null;
};

export type BrainContextPack = {
  enabled: boolean;
  items: BrainContextItem[];
};

export class BrainContextError extends Error {
  readonly code: "pinned_source_unavailable";
  readonly status: 409;

  constructor(
    message: string,
    code: "pinned_source_unavailable",
    status: 409,
  ) {
    super(message);
    this.name = "BrainContextError";
    this.code = code;
    this.status = status;
  }
}

function compactText(value: string, maxLength: number) {
  const compact = value.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) return compact;
  return `${compact.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function brainReceiptExcerpt(value: string) {
  return compactText(value, 280);
}

export function brainTokens(value: string) {
  return new Set(
    value
      .toLocaleLowerCase()
      .normalize("NFKD")
      .match(/[\p{L}\p{N}]{2,}/gu)
      ?.filter((token) => !STOP_WORDS.has(token)) ?? [],
  );
}

export function lexicalRelevance(query: string, candidate: string) {
  const queryTokens = brainTokens(query);
  const candidateTokens = brainTokens(candidate);
  if (!queryTokens.size || !candidateTokens.size) return 0;

  let overlap = 0;
  for (const token of queryTokens) {
    if (candidateTokens.has(token)) overlap += 1;
  }
  return overlap / Math.sqrt(queryTokens.size * candidateTokens.size);
}

function rankPatterns(
  question: string,
  rows: MemoryRow[],
  limit = MAX_PATTERN_ITEMS,
): BrainContextItem[] {
  return rows
    .map((row) => {
      const evidence = (row.memory_evidence ?? [])
        .slice()
        .sort((left, right) => {
          if (left.relationship === "contradicts" && right.relationship !== "contradicts") return -1;
          if (right.relationship === "contradicts" && left.relationship !== "contradicts") return 1;
          return (right.observed_at ?? "").localeCompare(left.observed_at ?? "");
        })
        .slice(0, 3)
        .map((item) => `${item.relationship}${item.observed_at ? ` on ${item.observed_at}` : ""}${item.sources?.title ? ` in ${item.sources.title}` : ""}: ${item.excerpt}`)
        .join(" | ");
      const text = [row.claim, row.detail, row.context, evidence ? `Evidence: ${evidence}` : null]
        .filter(Boolean)
        .join(" - ");
      const authorityBoost = row.kind === "goal" || row.kind === "constraint" ? 0.12 : 0;
      const freshnessAnchor = row.last_confirmed_at ?? row.first_seen_at ?? row.created_at;
      const ageDays = Math.max(0, (Date.now() - new Date(freshnessAnchor).getTime()) / 86_400_000);
      const freshnessBoost = Math.max(0, 0.08 * (1 - ageDays / 365));
      return {
        contextId: `pattern:${row.id}`,
        authority: "approved_pattern" as const,
        kind: "pattern" as const,
        itemId: row.id,
        title: row.claim,
        text: compactText(text, 1_200),
        occurredAt: row.last_confirmed_at ?? row.first_seen_at ?? row.created_at,
        selectionReason: "approved" as const,
        score: lexicalRelevance(question, text) + authorityBoost + freshnessBoost,
        sourceRevision: null,
      };
    })
    .sort((left, right) => right.score - left.score || (right.occurredAt ?? "").localeCompare(left.occurredAt ?? ""))
    .slice(0, limit);
}

function limitLayer(items: BrainContextItem[], maxChars: number) {
  const selected: BrainContextItem[] = [];
  let used = 0;
  for (const item of items) {
    const available = maxChars - used;
    if (available < 120) break;
    const text = compactText(item.text, Math.min(item.text.length, available));
    selected.push({ ...item, text });
    used += text.length;
  }
  return selected;
}

function dedupeRecallRows(rows: RecallRow[]) {
  const priority: Record<RecallRow["selection_reason"], number> = {
    pinned: 4,
    relevant: 3,
    recent: 2,
    continuity: 1,
  };
  const byId = new Map<string, RecallRow>();
  for (const row of rows) {
    const existing = byId.get(row.context_id);
    if (!existing || priority[row.selection_reason] > priority[existing.selection_reason]) {
      byId.set(row.context_id, row);
    }
  }
  return [...byId.values()];
}

function recallRowsToItems(rows: RecallRow[]) {
  return dedupeRecallRows(rows).map((row) => ({
    contextId: row.context_id,
    authority: row.authority,
    kind: row.item_type,
    itemId: row.item_id,
    title: row.title,
    text: row.excerpt,
    occurredAt: row.occurred_at,
    selectionReason: row.selection_reason,
    score: Number(row.score),
    sourceRevision: row.source_revision,
  } satisfies BrainContextItem));
}

export async function buildBrainContext(
  auth: VerifiedSupabaseUser,
  question: string,
  pinnedSourceIds: string[],
  enabled: boolean,
): Promise<BrainContextPack> {
  const requestedPinnedSourceIds = [...new Set(pinnedSourceIds)];

  if (!enabled) {
    if (!requestedPinnedSourceIds.length) return { enabled: false, items: [] };
    const pinnedResult = await auth.supabase.rpc("recall_brain_context", {
      p_query: question,
      p_pinned_source_ids: requestedPinnedSourceIds,
      p_journal_limit: requestedPinnedSourceIds.length,
      p_advice_limit: 0,
    });
    if (pinnedResult.error) throw new Error("The pinned journal moment could not be loaded.");
    const pinned = recallRowsToItems((pinnedResult.data ?? []) as RecallRow[])
      .filter((item) => item.selectionReason === "pinned");
    assertPinnedSourcesWereRecalled(requestedPinnedSourceIds, pinned);
    return { enabled: false, items: limitLayer(pinned, MAX_JOURNAL_CHARS) };
  }

  const [recentPatternsResult, relevantPatternsResult, recallResult] = await Promise.all([
    auth.supabase
      .from("memories")
      .select(MEMORY_SELECT)
      .eq("user_id", auth.user.id)
      .in("status", ["active", "contextualized"])
      .order("updated_at", { ascending: false })
      .limit(120),
    auth.supabase
      .from("memories")
      .select(MEMORY_SELECT)
      .eq("user_id", auth.user.id)
      .in("status", ["active", "contextualized"])
      .textSearch("search_document", question, { config: "english", type: "websearch" })
      .limit(200),
    auth.supabase.rpc("recall_brain_context", {
      p_query: question,
      p_pinned_source_ids: requestedPinnedSourceIds,
      p_journal_limit: 6,
      p_advice_limit: 2,
    }),
  ]);

  if (recentPatternsResult.error || relevantPatternsResult.error) {
    throw new Error("Approved patterns could not be recalled.");
  }
  if (recallResult.error) throw new Error("Journal context could not be recalled.");

  const patternRowsById = new Map<string, MemoryRow>();
  for (const row of [
    ...(recentPatternsResult.data ?? []),
    ...(relevantPatternsResult.data ?? []),
  ] as MemoryRow[]) {
    patternRowsById.set(row.id, row);
  }
  const patternCandidates = rankPatterns(
    question,
    [...patternRowsById.values()],
    MAX_PATTERN_CANDIDATES,
  );
  let evidenceRows: MemoryEvidenceRow[] = [];
  if (patternCandidates.length) {
    const evidenceResult = await auth.supabase
      .from("memory_evidence")
      .select("memory_id, excerpt, observed_at, relationship, sources(title)")
      .eq("user_id", auth.user.id)
      .in("memory_id", patternCandidates.map((item) => item.itemId))
      .order("observed_at", { ascending: false, nullsFirst: false })
      .limit(MAX_PATTERN_EVIDENCE_ROWS);
    if (evidenceResult.error) throw new Error("Pattern evidence could not be recalled.");
    evidenceRows = (evidenceResult.data ?? []) as unknown as MemoryEvidenceRow[];
  }

  const evidenceByMemoryId = new Map<string, MemoryEvidenceRow[]>();
  for (const evidence of evidenceRows) {
    const rows = evidenceByMemoryId.get(evidence.memory_id) ?? [];
    rows.push(evidence);
    evidenceByMemoryId.set(evidence.memory_id, rows);
  }
  const enrichedPatternRows = patternCandidates.flatMap((candidate) => {
    const row = patternRowsById.get(candidate.itemId);
    return row ? [{ ...row, memory_evidence: evidenceByMemoryId.get(row.id) ?? [] }] : [];
  });
  const patterns = limitLayer(
    rankPatterns(question, enrichedPatternRows),
    MAX_PATTERN_CHARS,
  );
  const recalled = recallRowsToItems((recallResult.data ?? []) as RecallRow[]);
  assertPinnedSourcesWereRecalled(requestedPinnedSourceIds, recalled);

  const journals = limitLayer(
    recalled.filter((item) => item.kind === "journal"),
    MAX_JOURNAL_CHARS,
  );
  const priorAdvice = limitLayer(
    recalled.filter((item) => item.kind === "prior_advice"),
    MAX_ADVICE_CHARS,
  );

  return { enabled: true, items: [...patterns, ...journals, ...priorAdvice] };
}

function assertPinnedSourcesWereRecalled(
  requestedSourceIds: string[],
  recalled: BrainContextItem[],
) {
  if (!requestedSourceIds.length) return;
  const recalledPinnedIds = new Set(
    recalled
      .filter((item) => item.kind === "journal" && item.selectionReason === "pinned")
      .map((item) => item.itemId),
  );
  if (requestedSourceIds.some((sourceId) => !recalledPinnedIds.has(sourceId))) {
    throw new BrainContextError(
      "One pinned journal moment is no longer available. Choose it again from your journal.",
      "pinned_source_unavailable",
      409,
    );
  }
}

export function brainPromptPayload(question: string, pack: BrainContextPack) {
  return JSON.stringify({
    question,
    brainEnabled: pack.enabled,
    context: pack.items.map((item) => ({
      contextId: item.contextId,
      memoryId: item.kind === "pattern" ? item.itemId : undefined,
      authority: item.authority,
      kind: item.kind,
      title: item.title,
      occurredAt: item.occurredAt,
      selectionReason: item.selectionReason,
      text: item.text,
    })),
  });
}

export function sanitiseBrainRecommendation(
  recommendation: BrainRecommendation,
  pack: BrainContextPack,
): BrainRecommendation {
  const validContextIds = new Set(
    pack.items
      .filter((item) => item.kind !== "pattern")
      .map((item) => item.contextId),
  );
  const validPatternIds = new Set(
    pack.items.filter((item) => item.kind === "pattern").map((item) => item.itemId),
  );
  const seenContextIds = new Set<string>();
  const seenMemoryIds = new Set<string>();

  return {
    ...recommendation,
    influences: recommendation.influences.filter((influence) => {
      if (!validPatternIds.has(influence.memoryId) || seenMemoryIds.has(influence.memoryId)) return false;
      seenMemoryIds.add(influence.memoryId);
      return true;
    }),
    contextInfluences: recommendation.contextInfluences.filter((influence) => {
      if (!validContextIds.has(influence.contextId) || seenContextIds.has(influence.contextId)) return false;
      seenContextIds.add(influence.contextId);
      return true;
    }),
  };
}

export function resolveBrainContextInfluences(
  recommendation: BrainRecommendation,
): BrainContextInfluence[] {
  return [
    ...recommendation.contextInfluences,
    ...recommendation.influences.map((influence) => ({
      contextId: `pattern:${influence.memoryId}`,
      effect: influence.direction === "toward" ? "supports" as const : "cautions" as const,
      importance: influence.importance,
      explanation: influence.explanation,
    })),
  ];
}

export function createBrainReceipt(
  pack: BrainContextPack,
  influences: BrainContextInfluence[],
): BrainContextReceipt {
  const influenceById = new Map(influences.map((influence) => [influence.contextId, influence]));
  return {
    enabled: pack.enabled,
    version: 1,
    items: pack.items.map((item): BrainReceiptItem => {
      const influence = influenceById.get(item.contextId);
      return {
        contextId: item.contextId,
        authority: item.authority,
        kind: item.kind,
        itemId: item.itemId,
        title: item.title,
        excerpt: brainReceiptExcerpt(item.text),
        occurredAt: item.occurredAt,
        selectionReason: item.selectionReason,
        sourceRevision: item.sourceRevision,
        used: Boolean(influence),
        effect: influence?.effect ?? null,
        explanation: influence?.explanation ?? null,
      };
    }),
  };
}

export function contextItemsForPersistence(
  pack: BrainContextPack,
  influences: BrainContextInfluence[],
) {
  const influenceById = new Map(
    influences.map((influence) => [influence.contextId, influence]),
  );
  return pack.items.map((item, index) => {
    const influence = influenceById.get(item.contextId);
    return {
      contextId: item.contextId,
      authority: item.authority,
      itemType: item.kind,
      itemId: item.itemId,
      title: item.title,
      excerpt: item.text,
      occurredAt: item.occurredAt,
      sourceRevision: item.sourceRevision,
      selectionReason: item.selectionReason,
      rank: index + 1,
      score: item.score,
      used: Boolean(influence),
      effect: influence?.effect ?? null,
      importance: influence?.importance ?? null,
      explanation: influence?.explanation ?? null,
    };
  });
}
