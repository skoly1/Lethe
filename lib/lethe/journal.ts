import {
  BrainContextReceiptSchema,
  StoredJournalReflectionSchema,
} from "@/lib/lethe/schemas";
import type { JournalEntry } from "@/lib/lethe/types";

export type JournalSourceRow = {
  id: string;
  title: string;
  content: string | null;
  source_date: string | null;
  reflection: unknown;
  reflection_context: unknown;
  content_revision: number;
  reflected_revision: number | null;
  created_at: string;
  updated_at: string;
  metadata?: unknown;
  memory_evidence?: Array<{ memory_id: string }> | null;
};

export const JOURNAL_SOURCE_SELECT =
  "id, title, content, source_date, reflection, reflection_context, content_revision, reflected_revision, metadata, created_at, updated_at, memory_evidence(memory_id)";

export function normaliseJournalEntry(row: JournalSourceRow): JournalEntry {
  const reflection = StoredJournalReflectionSchema.safeParse(row.reflection);
  const reflectionReceipt = BrainContextReceiptSchema.safeParse(row.reflection_context);
  const memoryIds = [
    ...new Set((row.memory_evidence ?? []).map((evidence) => evidence.memory_id)),
  ];
  const metadata = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata)
    ? row.metadata as Record<string, unknown>
    : {};
  const carryId = typeof metadata.carryId === "string" ? metadata.carryId : null;
  const originSourceId = typeof metadata.originSourceId === "string" ? metadata.originSourceId : null;

  return {
    id: row.id,
    title: row.title,
    content: row.content ?? "",
    sourceDate: row.source_date ?? row.created_at.slice(0, 10),
    reflection: reflection.success ? reflection.data : null,
    reflectionReceipt: reflectionReceipt.success ? reflectionReceipt.data : null,
    contentRevision: row.content_revision,
    reflectedRevision: row.reflected_revision,
    memoryIds,
    carryId,
    originSourceId,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
