import { JournalReflectionSchema } from "@/lib/lethe/schemas";
import type { JournalEntry } from "@/lib/lethe/types";

export type JournalSourceRow = {
  id: string;
  title: string;
  content: string | null;
  source_date: string | null;
  reflection: unknown;
  content_revision: number;
  reflected_revision: number | null;
  created_at: string;
  updated_at: string;
  memory_evidence?: Array<{ memory_id: string }> | null;
};

export const JOURNAL_SOURCE_SELECT =
  "id, title, content, source_date, reflection, content_revision, reflected_revision, created_at, updated_at, memory_evidence(memory_id)";

export function normaliseJournalEntry(row: JournalSourceRow): JournalEntry {
  const reflection = JournalReflectionSchema.safeParse(row.reflection);
  const memoryIds = [
    ...new Set((row.memory_evidence ?? []).map((evidence) => evidence.memory_id)),
  ];

  return {
    id: row.id,
    title: row.title,
    content: row.content ?? "",
    sourceDate: row.source_date ?? row.created_at.slice(0, 10),
    reflection: reflection.success ? reflection.data : null,
    contentRevision: row.content_revision,
    reflectedRevision: row.reflected_revision,
    memoryIds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
