import type { JournalCarry } from "@/lib/lethe/types";

export type JournalCarryRow = {
  id: string;
  source_id: string;
  source_revision: number;
  step_text: string;
  persona_version: string;
  due_on: string;
  status: JournalCarry["status"];
  response_source_id: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
};

export const JOURNAL_CARRY_SELECT =
  "id, source_id, source_revision, step_text, persona_version, due_on, status, response_source_id, created_at, updated_at, resolved_at";

export function normaliseJournalCarry(row: JournalCarryRow): JournalCarry {
  return {
    id: row.id,
    sourceId: row.source_id,
    sourceRevision: row.source_revision,
    stepText: row.step_text,
    personaVersion: row.persona_version,
    dueOn: row.due_on,
    status: row.status,
    responseSourceId: row.response_source_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
  };
}

export function tomorrowDateKey(from = new Date()) {
  const tomorrow = new Date(from);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const year = tomorrow.getFullYear();
  const month = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const day = String(tomorrow.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}
