import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const testEmail = process.env.LETHE_TEST_EMAIL;
const testPassword = process.env.LETHE_TEST_PASSWORD;

if (!url || !publishableKey || !testEmail || !testPassword) {
  throw new Error(
    "Supabase and LETHE_TEST_EMAIL/LETHE_TEST_PASSWORD environment variables are required.",
  );
}

const supabase = createClient(url, publishableKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { data: auth, error: authError } = await supabase.auth.signInWithPassword({
  email: testEmail,
  password: testPassword,
});
if (authError || !auth.user) {
  throw new Error(`Test account authentication failed: ${authError?.message}`);
}

const userId = auth.user.id;
let sourceId;
let memoryId;
let crossingId;
let recommendationIds = [];
let journalSourceId;
let journalMemoryId;

try {
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, display_name")
    .eq("id", userId)
    .single();
  if (profileError || profile.id !== userId) {
    throw new Error(`Profile trigger failed: ${profileError?.message}`);
  }

  const journalContent =
    "I hesitated when I was asked to lead, then kept thinking about the work afterward.";
  const journalCandidate = {
    claim: "I may be open to leading when the scope is clear.",
    detail: "Interest remained after the pressure of an immediate answer passed.",
    kind: "goal",
    temporalScope: "situational",
    confidence: 0.64,
    firstSeenAt: "2026-07-19",
    lastConfirmedAt: "2026-07-19",
    reviewAt: null,
    context: "A clearly scoped project leadership role.",
    evidence: [
      {
        relationship: "supports",
        excerpt: "kept thinking about the work afterward",
        observedAt: "2026-07-19",
      },
    ],
  };
  const journalReflection = {
    summary: "The hesitation and continued interest are both useful information.",
    observation: "The immediate commitment felt different from the work itself.",
    lesson: "The reaction may be about uncertainty rather than leadership.",
    nextStep: "Ask for a clearly scoped trial before deciding.",
    memoryCandidate: journalCandidate,
  };
  const { data: journal, error: journalError } = await supabase
    .from("sources")
    .insert({
      user_id: userId,
      title: "Journal backend smoke test",
      source_type: "journal",
      source_date: "2026-07-19",
      content: journalContent,
      reflection: journalReflection,
      reflected_revision: 1,
    })
    .select("id, content_revision")
    .single();
  if (journalError) throw new Error(`Journal save failed: ${journalError.message}`);
  journalSourceId = journal.id;

  const { data: journalMemoryIds, error: attachError } = await supabase.rpc(
    "attach_memory_batch",
    {
      p_source_id: journal.id,
      p_source_revision: journal.content_revision,
      p_memories: [journalCandidate],
    },
  );
  if (attachError || journalMemoryIds.length !== 1) {
    throw new Error(`Journal pattern approval failed: ${attachError?.message}`);
  }
  journalMemoryId = journalMemoryIds[0];

  const { data: retryIds, error: retryError } = await supabase.rpc(
    "attach_memory_batch",
    {
      p_source_id: journal.id,
      p_source_revision: journal.content_revision,
      p_memories: [journalCandidate],
    },
  );
  if (retryError || retryIds[0] !== journalMemoryId) {
    throw new Error(`Journal approval idempotency failed: ${retryError?.message}`);
  }

  const { data: journalEvidence, error: journalEvidenceError } = await supabase
    .from("memory_evidence")
    .select("source_id, excerpt")
    .eq("memory_id", journalMemoryId)
    .single();
  if (
    journalEvidenceError ||
    journalEvidence.source_id !== journalSourceId ||
    !journalContent.includes(journalEvidence.excerpt)
  ) {
    throw new Error(`Journal evidence link failed: ${journalEvidenceError?.message}`);
  }

  const { data: imported, error: importError } = await supabase
    .rpc("import_memory_batch", {
      p_source: {
        title: "Backend smoke test",
        sourceType: "test",
        sourceDate: null,
      },
      p_memories: [
        {
          claim: "I protect time for deep work.",
          detail: "Temporary backend verification record.",
          kind: "preference",
          temporalScope: "enduring",
          confidence: 0.88,
          firstSeenAt: null,
          lastConfirmedAt: null,
          reviewAt: null,
          context: null,
          evidence: [
            {
              relationship: "supports",
              excerpt: "Quiet mornings are when I make real progress.",
              observedAt: null,
            },
          ],
        },
      ],
    })
    .single();
  if (importError) throw new Error(`Transactional import failed: ${importError.message}`);
  sourceId = imported.source_id;
  memoryId = imported.memory_ids[0];

  const { data: memory, error: memoryError } = await supabase
    .from("memories")
    .select("*")
    .eq("id", memoryId)
    .single();
  if (memoryError) throw new Error(`Imported memory read failed: ${memoryError.message}`);

  const { data: updated, error: updateError } = await supabase
    .rpc("update_memory_with_event", {
      p_memory_id: memoryId,
      p_status: "contextualized",
      p_claim: null,
      p_context: "Prefer mornings, not isolation.",
      p_context_is_set: true,
    });
  if (updateError || updated.updated_at === memory.updated_at) {
    throw new Error(`Transactional memory update failed: ${updateError?.message}`);
  }

  const { data: events, error: eventError } = await supabase
    .from("memory_events")
    .select("id, action")
    .eq("memory_id", memoryId)
    .order("created_at", { ascending: true });
  if (eventError || events.length !== 2) {
    throw new Error(`Atomic receipt creation failed: ${eventError?.message}`);
  }

  const { error: immutableError } = await supabase
    .from("memory_events")
    .update({ action: "released" })
    .eq("id", events[0].id);
  if (!immutableError) throw new Error("Receipt immutability check unexpectedly succeeded.");

  const recommendation = {
    brainEnabled: true,
    title: "Protect a pilot window",
    recommendation: "Run a short, reversible pilot.",
    summary: "Use the current evidence without treating it as identity.",
    nextSteps: ["Time-box the pilot", "Review the result"],
    uncertainties: ["The preference may be situational"],
    influences: [
      {
        memoryId,
        direction: "toward",
        importance: 0.8,
        explanation: "The memory favors focused work.",
      },
    ],
  };

  const { data: recalledContext, error: recallError } = await supabase.rpc(
    "recall_brain_context",
    {
      p_query: "Should I try a clearly scoped leadership pilot?",
      p_pinned_source_ids: [journalSourceId],
      p_journal_limit: 6,
      p_advice_limit: 2,
    },
  );
  if (
    recallError ||
    !recalledContext?.some((item) =>
      item.item_id === journalSourceId && item.selection_reason === "pinned"
    )
  ) {
    throw new Error(`Brain recall failed: ${recallError?.message}`);
  }

  const { data: brainRecommendationId, error: brainRecordError } = await supabase.rpc(
    "record_brain_recommendation",
    {
      p_question: "Should I try a clearly scoped leadership pilot?",
      p_recommendation: recommendation,
      p_context_items: [
        ...recalledContext.map((item, index) => ({
          itemType: item.item_type,
          itemId: item.item_id,
          title: item.title,
          excerpt: item.excerpt,
          occurredAt: item.occurred_at,
          sourceRevision: item.source_revision,
          selectionReason: item.selection_reason,
          score: item.score,
          rank: index + 1,
          used: item.item_id === journalSourceId,
          effect: item.item_id === journalSourceId ? "supports" : null,
          importance: item.item_id === journalSourceId ? 0.75 : null,
          explanation: item.item_id === journalSourceId
            ? "The pinned journal moment grounds the reversible pilot."
            : null,
        })),
        {
          itemType: "pattern",
          itemId: memoryId,
          title: memory.claim,
          excerpt: [memory.claim, memory.detail, memory.context].filter(Boolean).join(" — "),
          occurredAt: memory.updated_at,
          sourceRevision: null,
          selectionReason: "approved",
          score: 0.8,
          rank: recalledContext.length + 1,
          used: true,
          effect: "supports",
          importance: 0.8,
          explanation: "The memory favors focused work.",
        },
      ],
      p_ai_provider: "backend-smoke",
    },
  );
  if (brainRecordError || !brainRecommendationId) {
    throw new Error(`Brain recommendation persistence failed: ${brainRecordError?.message}`);
  }
  recommendationIds.push(brainRecommendationId);

  const { data: brainReceipt, error: brainReceiptError } = await supabase
    .from("recommendation_context_items")
    .select("id, item_type, source_id, memory_id, selection_reason, used, effect, importance, explanation")
    .eq("recommendation_id", brainRecommendationId);
  if (
    brainReceiptError ||
    !brainReceipt?.some((item) =>
      item.source_id === journalSourceId &&
      item.used &&
      item.effect === "supports" &&
      Number(item.importance) === 0.75 &&
      item.explanation
    ) ||
    !brainReceipt?.some((item) =>
      item.item_type === "pattern" &&
      item.memory_id === memoryId &&
      item.selection_reason === "approved" &&
      item.used &&
      item.effect === "supports" &&
      Number(item.importance) === 0.8
    )
  ) {
    throw new Error(`Brain provenance receipt failed: ${brainReceiptError?.message}`);
  }

  const question = `Backend smoke crossing ${randomUUID()}`;
  const { data: savedCrossingId, error: crossingError } = await supabase.rpc(
    "record_crossing",
    {
      p_question: question,
      p_kept: recommendation,
      p_released: {
        ...recommendation,
        title: "Reconsider the pilot window",
        influences: [],
      },
      p_receipt: {
        summary: "The framing changed.",
        sensitivityScore: 54,
        changedDimensions: ["timing"],
        divergence: "Moderate",
        caveat: "This is a reversible counterfactual.",
      },
      p_released_memory_ids: [memoryId],
    },
  );
  if (crossingError || !savedCrossingId) {
    throw new Error(`Transactional crossing failed: ${crossingError?.message}`);
  }
  crossingId = savedCrossingId;

  const { data: crossing, error: crossingReadError } = await supabase
    .from("crossings")
    .select("kept_recommendation_id, released_recommendation_id")
    .eq("id", crossingId)
    .single();
  if (crossingReadError) {
    throw new Error(`Crossing receipt read failed: ${crossingReadError.message}`);
  }
  recommendationIds.push(...[
    crossing.kept_recommendation_id,
    crossing.released_recommendation_id,
  ].filter(Boolean));

  const { error: isolationError } = await supabase.from("memories").insert({
    user_id: randomUUID(),
    claim: "This write must be rejected.",
    detail: "RLS isolation check.",
    kind: "context",
  });
  if (!isolationError) throw new Error("RLS isolation check unexpectedly succeeded.");

  const { data: loaded, error: loadError } = await supabase
    .from("memories")
    .select("id, status, memory_evidence(id, sources(title))")
    .eq("id", memoryId)
    .single();
  if (loadError || loaded.memory_evidence.length !== 1) {
    throw new Error(`Relational memory read failed: ${loadError?.message}`);
  }

  process.stdout.write(
    `${JSON.stringify({
      ok: true,
      userId,
      checks: [
        "email_password_auth",
        "profile_trigger",
        "journal_save",
        "revision_safe_pattern_approval",
        "journal_evidence_link",
        "idempotent_pattern_approval",
        "transactional_import",
        "transactional_memory_update",
        "transactional_crossing",
        "bounded_brain_recall",
        "atomic_brain_recommendation",
        "brain_context_provenance",
        "updated_at_trigger",
        "relational_evidence",
        "immutable_receipt",
        "rls_isolation",
      ],
    })}\n`,
  );
} finally {
  if (crossingId) await supabase.from("crossings").delete().eq("id", crossingId);
  if (recommendationIds.length) {
    await supabase.from("recommendations").delete().in("id", recommendationIds);
  }
  if (memoryId) await supabase.from("memories").delete().eq("id", memoryId);
  if (sourceId) await supabase.from("sources").delete().eq("id", sourceId);
  if (journalMemoryId) {
    await supabase.from("memories").delete().eq("id", journalMemoryId);
  }
  if (journalSourceId) {
    await supabase.from("sources").delete().eq("id", journalSourceId);
  }
  await supabase.auth.signOut();
}
