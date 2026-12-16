// The rows behind common/remoteUnplaced.ts: sessions openCell started on a remote host, waiting for
// a cell here. In memory on purpose: the remote keeps the session either way, and after a restart of
// this server it is still on the remote's resume list — what is lost is only the automatic cell.
//
// Cleared when a terminal upgrade for the session passes through this server's gateway, which is the
// remote-cell form of the local rule (an attach clears the mark, registry.ts markSessionPlaced).
import type { UnplacedKind } from "./registry.js";

export interface RemoteUnplacedRow {
  id: string;
  host: string;
  agent: UnplacedKind;
  cwd: string | null;
}

const rows = new Map<string, RemoteUnplacedRow>();

export function markRemoteUnplaced(row: RemoteUnplacedRow): void {
  rows.set(row.id, row);
}

export function markRemotePlaced(id: string): void {
  rows.delete(id);
}

export const remoteUnplacedRows = (): RemoteUnplacedRow[] => [...rows.values()];

/** The session a forwarded terminal upgrade attaches to, from its `?session=` query. */
export function upgradeSessionId(path: string): string | null {
  return new URL(path, "http://localhost").searchParams.get("session");
}
