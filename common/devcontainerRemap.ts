// What POST /api/devcontainer/up says it changed so a worktree's devcontainer could run beside another one. FORK-ONLY.
import { isRecord } from "./isRecord.js";

export interface DevcontainerRemap {
  /** The compose service, or null for a devcontainer without compose. */
  service: string | null;
  kind: "port" | "name";
  from: string;
  to: string;
}

const remapOf = (row: unknown): DevcontainerRemap[] => {
  if (!isRecord(row) || typeof row.from !== "string" || typeof row.to !== "string") return [];
  const service = typeof row.service === "string" ? row.service : null;
  return [{ service, kind: row.kind === "name" ? "name" : "port", from: row.from, to: row.to }];
};

export const remappedOf = (body: unknown): DevcontainerRemap[] => (isRecord(body) && Array.isArray(body.remapped) ? body.remapped.flatMap(remapOf) : []);
