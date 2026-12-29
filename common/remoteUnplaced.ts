// A session on a REMOTE host (WSL beside Windows) that no cell of this browser has taken yet. The remote
// marks it unplaced on its own server. This server keeps a row of its own for one its openCell started
// there (server/session/remote-unplaced.ts), and asks the WSL server for the rest
// (server/session/wsl-unplaced.ts); the grid adopts either as a remote cell. Shared because the grid reads
// the row and subscribes to the channel.
import { isRecord } from "./isRecord.js";
import { isRemoteHostId } from "./remoteHosts.js";

/** Published (with no payload a reader needs) when a remote session may wait for a cell, so an open grid sweeps. */
export const REMOTE_UNPLACED_CHANNEL = "remote-unplaced";

/** The remote host of an `/api/sessions/unplaced` row, or null for one on this machine. */
export const unplacedRowHost = (row: unknown): string | null => (isRecord(row) && isRemoteHostId(row.host) ? row.host : null);
