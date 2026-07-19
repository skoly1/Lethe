import { NextResponse } from "next/server";
import { z } from "zod";
import { generateLetheStructured, getAiErrorResponse } from "@/lib/ai/generate";
import {
  BrainContextError,
  buildBrainContext,
  createBrainReceipt,
} from "@/lib/lethe/brain";
import {
  JOURNAL_SOURCE_SELECT,
  normaliseJournalEntry,
  type JournalSourceRow,
} from "@/lib/lethe/journal";
import { LETHE_PERSONA_VERSION } from "@/lib/lethe/persona";
import { JournalReflectionSchema } from "@/lib/lethe/schemas";
import type { Json } from "@/lib/supabase/database.types";
import { getVerifiedSupabaseUser } from "@/lib/supabase/auth";

export const runtime = "nodejs";

const ReflectionRequestSchema = z
  .object({
    requestId: z.string().uuid(),
    useBrain: z.boolean().optional().default(true),
  })
  .strict();

const PRIVATE_HEADERS = {
  "Cache-Control": "private, no-store, max-age=0",
  Vary: "Cookie",
};

function privateJson(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
) {
  return NextResponse.json(body, {
    status,
    headers: { ...PRIVATE_HEADERS, ...headers },
  });
}

function reflectionGeneration(metadata: unknown) {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return { personaVersion: LETHE_PERSONA_VERSION };
  }
  const generation = (metadata as Record<string, unknown>).reflectionGeneration;
  if (!generation || typeof generation !== "object" || Array.isArray(generation)) {
    return { personaVersion: LETHE_PERSONA_VERSION };
  }
  const record = generation as Record<string, unknown>;
  return {
    ...(typeof record.provider === "string" ? { provider: record.provider } : {}),
    ...(typeof record.model === "string" ? { model: record.model } : {}),
    personaVersion: typeof record.personaVersion === "string"
      ? record.personaVersion
      : LETHE_PERSONA_VERSION,
  };
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await getVerifiedSupabaseUser();
  if (!auth.ok) {
    return privateJson({ error: auth.message, code: auth.code }, auth.status);
  }

  const entryId = z.string().uuid().safeParse((await params).id);
  if (!entryId.success) {
    return privateJson(
      { error: "Journal entry is invalid.", code: "journal_id_invalid" },
      400,
    );
  }

  const reflectionRequest = ReflectionRequestSchema.safeParse(
    await request.json().catch(() => ({})),
  );
  if (!reflectionRequest.success) {
    return privateJson(
      { error: "Reflection settings are invalid.", code: "reflection_request_invalid" },
      400,
    );
  }

  const { data: source, error: sourceError } = await auth.supabase
    .from("sources")
    .select(JOURNAL_SOURCE_SELECT)
    .eq("id", entryId.data)
    .eq("user_id", auth.user.id)
    .eq("source_type", "journal")
    .maybeSingle();

  if (sourceError) {
    console.error("Journal reflection lookup failed", sourceError);
    return privateJson(
      { error: "The journal entry could not be loaded.", code: "journal_load_failed" },
      500,
    );
  }
  if (!source) {
    return privateJson(
      { error: "Journal entry not found.", code: "journal_not_found" },
      404,
    );
  }

  const sourceRow = source as unknown as JournalSourceRow;
  const currentEntry = normaliseJournalEntry(sourceRow);
  if (
    currentEntry.reflection &&
    currentEntry.reflectedRevision === currentEntry.contentRevision &&
    currentEntry.reflectionReceipt?.enabled === reflectionRequest.data.useBrain &&
    currentEntry.reflectionReceipt.personaVersion === LETHE_PERSONA_VERSION
  ) {
    return privateJson({
      entry: currentEntry,
      reflection: currentEntry.reflection,
      cached: true,
      requestId: reflectionRequest.data.requestId,
      generation: reflectionGeneration(sourceRow.metadata),
    });
  }

  const claim = await auth.supabase.rpc("claim_journal_reflection", {
    p_source_id: entryId.data,
    p_source_revision: sourceRow.content_revision,
    p_request_id: reflectionRequest.data.requestId,
  });
  if (claim.error) {
    console.error("Journal reflection claim failed", claim.error);
    return privateJson(
      { error: "The reflection could not be started safely.", code: "reflection_claim_failed" },
      503,
    );
  }
  if (claim.data === "missing") {
    return privateJson(
      { error: "Journal entry not found.", code: "journal_not_found" },
      404,
    );
  }
  if (claim.data === "stale") {
    return privateJson(
      {
        error: "The journal entry changed. Reflect on the latest version instead.",
        code: "reflection_source_stale",
      },
      409,
    );
  }
  if (claim.data === "busy") {
    return privateJson(
      {
        error: "This journal moment is already being reflected on. Try again shortly.",
        code: "reflection_in_progress",
      },
      409,
      { "Retry-After": "5" },
    );
  }
  if (claim.data !== "claimed") {
    console.error("Journal reflection claim returned an unknown state", claim.data);
    return privateJson(
      { error: "The reflection could not be started safely.", code: "reflection_claim_failed" },
      503,
    );
  }

  let claimHeld = true;
  try {
    const originSourceId = currentEntry.originSourceId
      ? z.string().uuid().safeParse(currentEntry.originSourceId)
      : null;
    if (currentEntry.carryId && (!originSourceId || !originSourceId.success)) {
      return privateJson(
        {
          error: "The journal moment behind this carried step is no longer available.",
          code: "carry_origin_unavailable",
        },
        409,
      );
    }
    const pinnedSourceIds = [
      entryId.data,
      ...(originSourceId?.success ? [originSourceId.data] : []),
    ];
    const brain = await buildBrainContext(
      auth,
      (sourceRow.content ?? sourceRow.title).slice(0, 1_000),
      pinnedSourceIds,
      reflectionRequest.data.useBrain,
    );
    const backgroundItems = brain.items.filter(
      (item) => !(item.kind === "journal" && item.itemId === entryId.data),
    );
    const backgroundContext = backgroundItems.map((item) => ({
        contextId: item.contextId,
        authority: item.authority,
        kind: item.kind,
        title: item.title,
        occurredAt: item.occurredAt,
        text: item.text,
      }));

    const generated = await generateLetheStructured({
      task: { kind: "journal_reflection" },
      taskInstructions: `The currentEntry is the only moment being reflected on. backgroundContext may help you notice continuity or change, but it is fallible historical data. approved_pattern items are user-approved working beliefs, not facts; assistant_history is old AI output and may never be treated as evidence about the user.

Name a grounded tension visible in the current entry; gently note recurrence or contrast only when background context clearly supports it. The lesson must remain revisable. Suggest one small reversible next step that can be observed within the next day. Frame it as a choice or experiment, never an obligation, guilt test, or proof of progress. Return contextInfluences only for exact backgroundContext contextId values that materially shaped the reflection. It is valid to return none. Never list the current entry itself as a context influence.

Include a memoryCandidate only when the current entry itself explicitly supports a lesson likely to matter beyond today; otherwise return null. A candidate is only a proposal for the user to approve. Every evidence excerpt must be an exact fragment from currentEntry.content, never from background context, and situational claims must remain situational. Dates must be ISO-8601 when known, otherwise null.`,
      input: JSON.stringify({
        currentEntry: {
          title: sourceRow.title,
          sourceDate: sourceRow.source_date,
          content: sourceRow.content,
        },
        backgroundContext,
      }),
      schema: JournalReflectionSchema,
      schemaName: "lethe_journal_reflection",
      userId: auth.user.id,
    });

    const validContextIds = new Set(backgroundItems.map((item) => item.contextId));
    const seenContextIds = new Set<string>();
    const contextInfluences = generated.output.contextInfluences.filter((influence) => {
      if (
        !validContextIds.has(influence.contextId)
        || seenContextIds.has(influence.contextId)
      ) {
        return false;
      }
      seenContextIds.add(influence.contextId);
      return true;
    });
    const reflection = { ...generated.output, contextInfluences };
    const reflectionReceipt = {
      ...createBrainReceipt(
        { enabled: reflectionRequest.data.useBrain, items: backgroundItems },
        contextInfluences,
      ),
      personaVersion: LETHE_PERSONA_VERSION,
    };
    const sourceMetadata = sourceRow.metadata
      && typeof sourceRow.metadata === "object"
      && !Array.isArray(sourceRow.metadata)
      ? sourceRow.metadata as Record<string, unknown>
      : {};
    const generation = {
      provider: generated.provider,
      model: generated.model,
      personaVersion: LETHE_PERSONA_VERSION,
    };

    const revision = sourceRow.content_revision;
    const { data: updated, error: updateError } = await auth.supabase
      .from("sources")
      .update({
        reflection: reflection as unknown as Json,
        reflection_context: reflectionReceipt as unknown as Json,
        reflected_revision: revision,
        metadata: {
          ...sourceMetadata,
          reflectionGeneration: generation,
        } as unknown as Json,
        reflection_request_id: null,
        reflection_started_at: null,
      } as never)
      .eq("id", entryId.data)
      .eq("user_id", auth.user.id)
      .eq("source_type", "journal")
      .eq("content_revision", revision)
      .filter("reflection_request_id", "eq", reflectionRequest.data.requestId)
      .select(JOURNAL_SOURCE_SELECT)
      .maybeSingle();

    if (updateError) {
      console.error("Journal reflection save failed", updateError);
      return privateJson(
        {
          error: "The reflection was created but could not be saved.",
          code: "reflection_save_failed",
        },
        503,
      );
    }
    if (!updated) {
      return privateJson(
        {
          error: "The journal entry changed or another reflection finished first. Load the latest version.",
          code: "reflection_write_conflict",
        },
        409,
      );
    }

    claimHeld = false;
    const entry = normaliseJournalEntry(updated as unknown as JournalSourceRow);
    return privateJson({
      entry,
      reflection: entry.reflection,
      cached: false,
      requestId: reflectionRequest.data.requestId,
      generation,
    });
  } catch (error) {
    console.error("Journal reflection failed", error);
    if (error instanceof BrainContextError) {
      return privateJson({ error: error.message, code: error.code }, error.status);
    }
    const response = getAiErrorResponse(
      error,
      "The journal reflection could not be generated.",
    );
    return privateJson(response.body, response.status);
  } finally {
    if (claimHeld) {
      try {
        const release = await auth.supabase.rpc("release_journal_reflection_claim", {
          p_source_id: entryId.data,
          p_request_id: reflectionRequest.data.requestId,
        });
        if (release.error) {
          console.error("Journal reflection claim release failed", release.error);
        }
      } catch (releaseError) {
        console.error("Journal reflection claim release failed", releaseError);
      }
    }
  }
}
