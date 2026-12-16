// A session openCell started on a REMOTE host (WSL beside Windows) and no cell of this browser has
// taken yet. The remote marks it unplaced on its own server, which no grid here asks, so this server
// keeps its own row for it and the grid adopts it as a remote cell. Shared because the grid reads the
// row and subscribes to the channel.
import { isRecord } from "./isRecord.js";
import { isRemoteHostId } from "./remoteHosts.js";

/** Published (with no payload a reader needs) when a remote row is added, so an open grid sweeps. */
export const REMOTE_UNPLACED_CHANNEL = "remote-unplaced";

/** The remote host of an `/api/sessions/unplaced` row, or null for one on this machine. */
export const unplacedRowHost = (row: unknown): string | null => (isRecord(row) && isRemoteHostId(row.host) ? row.host : null);
