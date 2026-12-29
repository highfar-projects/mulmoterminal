// What POST /api/devcontainer/up says of the Claude sessions still running on the host in that directory. FORK-ONLY.
import { isRecord } from "./isRecord.js";

export interface OutsideContainerSession {
  id: string;
  /** False while it waits for a cell, so the user has not seen it. */
  hasCell: boolean;
}

export const outsideContainerOf = (body: unknown): OutsideContainerSession[] =>
  isRecord(body) && Array.isArray(body.outside)
    ? body.outside.flatMap((row: unknown) => (isRecord(row) && typeof row.id === "string" ? [{ id: row.id, hasCell: row.hasCell !== false }] : []))
    : [];
