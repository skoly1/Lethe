import type { CrossingResult, LetheMemory, Recommendation } from "./types";

export const demoMemories: LetheMemory[] = [
  {
    id: "memory-management",
    claim: "I do not want to manage people.",
    detail:
      "Learned during a difficult team transition, when management mostly meant conflict and cleanup.",
    kind: "aversion",
    status: "active",
    temporalScope: "situational",
    confidence: 0.91,
    firstSeenAt: "2023-02-14",
    lastConfirmedAt: "2023-09-03",
    reviewAt: "2026-07-18",
    context: "This may describe a bad environment, not a durable dislike of leadership.",
    evidence: [
      {
        id: "evidence-management-old",
        excerpt: "I never want to be responsible for a team again.",
        observedAt: "2023-02-14",
        relationship: "supports",
        sourceTitle: "Career reset conversation",
      },
      {
        id: "evidence-management-new",
        excerpt: "Mentoring the new designers has been the most energising part of this quarter.",
        observedAt: "2026-05-09",
        relationship: "contradicts",
        sourceTitle: "Quarterly reflection",
      },
    ],
  },
  {
    id: "memory-solitude",
    claim: "I do my best work alone.",
    detail:
      "A recurring preference for uninterrupted maker time and written collaboration.",
    kind: "preference",
    status: "active",
    temporalScope: "enduring",
    confidence: 0.84,
    firstSeenAt: "2022-08-21",
    lastConfirmedAt: "2026-03-11",
    reviewAt: null,
    context: "Protect deep-work blocks, but do not infer that collaboration is unwanted.",
    evidence: [
      {
        id: "evidence-solitude",
        excerpt: "Give me the hard problem and a quiet afternoon; I will come back with something useful.",
        observedAt: "2026-03-11",
        relationship: "supports",
        sourceTitle: "Working-style notes",
      },
    ],
  },
  {
    id: "memory-city",
    claim: "I need to live in a large city to feel ambitious.",
    detail:
      "A once-strong identity claim that now conflicts with repeated interest in slower places.",
    kind: "identity",
    status: "active",
    temporalScope: "seasonal",
    confidence: 0.68,
    firstSeenAt: "2021-11-04",
    lastConfirmedAt: "2024-01-16",
    reviewAt: "2026-07-18",
    context: "Ambition and city size may no longer be coupled.",
    evidence: [
      {
        id: "evidence-city-old",
        excerpt: "If I leave the city, I am worried I will lose my edge.",
        observedAt: "2024-01-16",
        relationship: "supports",
        sourceTitle: "Moving decision",
      },
      {
        id: "evidence-city-new",
        excerpt: "The month in Mysuru felt unusually focused, social, and alive.",
        observedAt: "2026-06-02",
        relationship: "contradicts",
        sourceTitle: "Travel journal import",
      },
    ],
  },
  {
    id: "memory-stability",
    claim: "Financial runway matters more than title prestige.",
    detail: "A consistently repeated constraint across career and founder decisions.",
    kind: "constraint",
    status: "active",
    temporalScope: "enduring",
    confidence: 0.95,
    firstSeenAt: "2020-04-28",
    lastConfirmedAt: "2026-06-30",
    reviewAt: null,
    context: null,
    evidence: [
      {
        id: "evidence-stability",
        excerpt: "I can take a creative risk if I still have twelve months of runway.",
        observedAt: "2026-06-30",
        relationship: "supports",
        sourceTitle: "Founder decision notes",
      },
    ],
  },
];

const baseRecommendation: Recommendation = {
  title: "Choose the design-lead role with a written leadership charter",
  summary:
    "The difficult team transition deserves to be remembered, but it may no longer deserve veto power. More recent evidence says mentoring energises you; your need for deep work and financial runway still matters.",
  recommendation:
    "Keep the lesson about poor role design, and test leadership without treating the old environment as your identity. Negotiate a player-coach shape: two protected maker days, a small team, and explicit authority to build mentoring systems instead of absorbing operational cleanup.",
  nextSteps: [
    "Ask what percentage of the first 90 days is people leadership.",
    "Request a 30-day working session before committing to the reporting structure.",
    "Model the offer against a twelve-month personal runway floor.",
  ],
  uncertainties: ["The hiring manager has not defined success for the first quarter."],
  influences: [
    {
      memoryId: "memory-management",
      direction: "away",
      importance: 0.92,
      explanation: "Pushes the answer away from direct people leadership.",
    },
    {
      memoryId: "memory-solitude",
      direction: "constraint",
      importance: 0.78,
      explanation: "Requires meaningful uninterrupted maker time.",
    },
    {
      memoryId: "memory-stability",
      direction: "toward",
      importance: 0.86,
      explanation: "Makes the stable offer preferable to an unfunded solo path.",
    },
  ],
};

export function makeDemoRecommendation(): Recommendation {
  return baseRecommendation;
}

export function makeDemoCrossing(
  releasedMemoryIds: string[],
  question = "",
): CrossingResult {
  const releasesManagement = releasedMemoryIds.includes("memory-management");
  const isLeadershipQuestion = /design[- ]lead|leadership|manag(?:e|er|ing)|small team|player-coach/i.test(
    question,
  );
  const kept = isLeadershipQuestion
    ? baseRecommendation
    : {
        ...baseRecommendation,
        title: "Turn the decision into a small, reversible test",
        summary:
          "Your stored preferences point toward protecting stability and focused work, but this sample profile is not enough to treat any one fear as a permanent boundary.",
        recommendation:
          "Write down the smallest version of this choice you can try for two weeks. Decide in advance what evidence would make you continue, change course, or stop.",
        nextSteps: [
          "Name the part of the choice that is genuinely irreversible.",
          "Design one low-cost experiment for the uncertain part.",
          "Set a date to review what actually happened rather than how you expected to feel.",
        ],
      };

  return {
    kept,
    released: releasesManagement
      ? isLeadershipQuestion
        ? {
          title: "Take the design-lead role and shape the team deliberately",
          summary:
            "Set aside the permanent verdict drawn from one painful transition and the role becomes a plausible growth move. The lesson remains: role design and support must be explicit.",
          recommendation:
            "Accept if you can hire one operations partner and preserve two maker blocks weekly. Treat leadership as a craft you are testing, not an identity you must adopt forever.",
          nextSteps: [
            "Draft the team culture and decision rights you would want to inherit.",
            "Ask to meet two future reports before the final conversation.",
            "Set a six-month review point for the player-coach balance.",
          ],
          uncertainties: ["Recent mentoring energy may not generalise to performance management."],
          influences: baseRecommendation.influences.filter(
            (influence) => influence.memoryId !== "memory-management",
          ),
        }
        : {
            ...kept,
            title: "Run the experiment without treating the old belief as a rule",
            summary:
              "Once the selected belief becomes a hypothesis instead of a boundary, the choice looks more open and easier to test.",
            recommendation:
              "Try the smallest real version of the opportunity without optimizing around the old belief. Keep the same review date and judge the result from current evidence.",
            influences: kept.influences.filter(
              (influence) => influence.memoryId !== "memory-management",
            ),
          }
      : {
          ...kept,
          title: "The decision is stable after this release",
          summary:
            "This memory changes the framing slightly, but not the direction of the recommendation.",
        },
    receipt: releasesManagement
      ? {
          summary: isLeadershipQuestion
            ? "One three-year-old memory changed the answer from defensive negotiation to active leadership design."
            : "An older belief changed the answer from cautious planning to a more open experiment.",
          sensitivityScore: 87,
          changedDimensions: ["role shape", "risk posture", "leadership identity"],
          divergence: isLeadershipQuestion
            ? "The remembered answer treats management as a boundary. The alternate answer treats it as a hypothesis with contradictory evidence."
            : "The remembered answer treats the belief as a boundary. The alternate answer treats it as a testable hypothesis.",
          caveat:
            "Releasing a memory is not declaring it false; it removes that claim from this recommendation only.",
        }
      : {
          summary: "The recommendation is resilient to this memory change.",
          sensitivityScore: 24,
          changedDimensions: ["language", "confidence"],
          divergence:
            "Both branches keep the same direction, with only a small change in confidence.",
          caveat: "Low sensitivity can still be useful evidence that a choice is robust.",
        },
    mode: "demo",
  };
}
