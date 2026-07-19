export type MemoryKind =
  | "preference"
  | "aversion"
  | "identity"
  | "constraint"
  | "habit"
  | "goal"
  | "relationship"
  | "context";

export type MemoryStatus =
  | "active"
  | "contextualized"
  | "released"
  | "rewritten";

export type MemoryTemporalScope =
  | "enduring"
  | "seasonal"
  | "situational"
  | "unknown";

export type Evidence = {
  id: string;
  excerpt: string;
  observedAt: string | null;
  relationship: "supports" | "contradicts" | "supersedes" | "contextualizes";
  sourceTitle: string;
};

export type LetheMemory = {
  id: string;
  claim: string;
  detail: string;
  kind: MemoryKind;
  status: MemoryStatus;
  temporalScope: MemoryTemporalScope;
  confidence: number;
  firstSeenAt: string | null;
  lastConfirmedAt: string | null;
  reviewAt: string | null;
  context: string | null;
  evidence: Evidence[];
};

export type Influence = {
  memoryId: string;
  direction: "toward" | "away" | "constraint";
  importance: number;
  explanation: string;
};

export type Recommendation = {
  title: string;
  summary: string;
  recommendation: string;
  nextSteps: string[];
  uncertainties: string[];
  influences: Influence[];
};

export type BrainContextAuthority =
  | "raw_experience"
  | "approved_pattern"
  | "assistant_history";

export type BrainContextKind = "journal" | "pattern" | "prior_advice";

export type BrainSelectionReason =
  | "pinned"
  | "recent"
  | "relevant"
  | "approved"
  | "continuity";

export type BrainContextInfluence = {
  contextId: string;
  effect: "supports" | "cautions" | "background";
  importance: number;
  explanation: string;
};

export type BrainRecommendation = Recommendation & {
  contextInfluences: BrainContextInfluence[];
};

export type BrainReceiptItem = {
  contextId: string;
  authority: BrainContextAuthority;
  kind: BrainContextKind;
  itemId: string;
  title: string;
  excerpt: string;
  occurredAt: string | null;
  selectionReason: BrainSelectionReason;
  sourceRevision: number | null;
  used: boolean;
  effect: BrainContextInfluence["effect"] | null;
  explanation: string | null;
};

export type BrainContextReceipt = {
  enabled: boolean;
  version: 1;
  personaVersion?: string;
  items: BrainReceiptItem[];
};

export type CrossingResult = {
  kept: Recommendation;
  released: Recommendation;
  receipt: {
    summary: string;
    sensitivityScore: number;
    changedDimensions: string[];
    divergence: string;
    caveat: string;
  };
  mode: "live" | "demo";
};

export type JournalMemoryCandidate = {
  claim: string;
  detail: string;
  kind: MemoryKind;
  temporalScope: MemoryTemporalScope;
  confidence: number;
  firstSeenAt: string | null;
  lastConfirmedAt: string | null;
  reviewAt: string | null;
  context: string | null;
  evidence: Array<{
    excerpt: string;
    observedAt: string | null;
    relationship: Evidence["relationship"];
  }>;
};

export type JournalReflection = {
  summary: string;
  observation: string;
  lesson: string;
  nextStep: string;
  contextInfluences: BrainContextInfluence[];
  memoryCandidate: JournalMemoryCandidate | null;
};

export type JournalCarryStatus = "open" | "answered" | "not_tried" | "released";

export type JournalCarry = {
  id: string;
  sourceId: string;
  sourceRevision: number;
  stepText: string;
  personaVersion: string;
  dueOn: string;
  status: JournalCarryStatus;
  responseSourceId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

export type JournalEntry = {
  id: string;
  title: string;
  content: string;
  sourceDate: string;
  reflection: JournalReflection | null;
  reflectionReceipt: BrainContextReceipt | null;
  contentRevision: number;
  reflectedRevision: number | null;
  memoryIds: string[];
  carryId: string | null;
  originSourceId: string | null;
  createdAt: string;
  updatedAt: string;
};
