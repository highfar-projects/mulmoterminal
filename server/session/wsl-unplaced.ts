// The sessions waiting for a cell on the WSL server beside this Windows one. FORK-ONLY.
//
// The WSL server marks them on ITS side (a WSL cell's openCell, a scheduled task there), and the user's grid is
// this server's page: nothing asked that server, so such a session ran on with no cell anywhere, and one that
// stopped at the folder-trust question could not even be answered.
//
// Only `wsl`, the host the launcher configures for the same user's own machine. Any other remote host may be a
// machine with a grid, or a person, of its own, whose sessions are not this grid's to take.
//
// Nothing is kept here: a cell attaches through the gateway, which clears the mark on the WSL server itself.
import { isRecord } from "../../common/isRecord.js";
import { asTerminalAgent } from "../../common/sessionAgent.js";
import { SESSION_ID_RE } from "../config/env.js";
import type { RemoteHost } from "../backends/hostGateway/remoteHostsConfig.js";
import { remoteTokenHeaders } from "../backends/hostGateway/remoteToken.js";
import { WSL_HOST_ID } from "./open-cell.js";
import type { RemoteUnplacedRow } from "./remote-unplaced.js";

// The grid's own sessions wait for this answer, so a WSL server that hangs may not hold them for long.
export const WSL_UNPLACED_TIMEOUT_MS = 3_000;

export type WslUnplacedRow = RemoteUnplacedRow & { reveal: boolean };

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/** The rows of the WSL server's own answer. A row that names a host is that server's remote session, not its own. */
export function wslRowsOf(body: unknown): WslUnplacedRow[] {
  if (!isRecord(body) || !Array.isArray(body.sessions)) return [];
  return body.sessions.flatMap((row: unknown) => {
    if (!isRecord(row) || typeof row.id !== "string" || !SESSION_ID_RE.test(row.id) || row.host !== undefined) return [];
    const agent = row.agent === "shell" ? "shell" : asTerminalAgent(row.agent);
    return [{ id: row.id, host: WSL_HOST_ID, agent, cwd: typeof row.cwd === "string" ? row.cwd : null, reveal: row.reveal !== false }];
  });
}

/** Empty when there is no WSL host here, or it does not answer: the sessions keep their mark there for the next time. */
export async function wslUnplacedRows(
  hosts: readonly RemoteHost[],
  fetchImpl: FetchLike = fetch,
  platform: NodeJS.Platform = process.platform,
): Promise<WslUnplacedRow[]> {
  const host = platform === "win32" ? hosts.find(({ id }) => id === WSL_HOST_ID) : undefined;
  if (host === undefined) return [];
  try {
    const res = await fetchImpl(`${host.origin}/api/sessions/unplaced`, {
      headers: remoteTokenHeaders(host),
      redirect: "manual",
      signal: AbortSignal.timeout(WSL_UNPLACED_TIMEOUT_MS),
    });
    return res.ok ? wslRowsOf(await res.json()) : [];
  } catch {
    return [];
  }
}

/** Both lists as one. A session openCell started from here is in both until its cell attaches. */
export const withWslRows = (kept: readonly RemoteUnplacedRow[], wsl: readonly WslUnplacedRow[]): RemoteUnplacedRow[] => [
  ...kept,
  ...wsl.filter((row) => !kept.some(({ id }) => id === row.id)),
];
