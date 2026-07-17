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
