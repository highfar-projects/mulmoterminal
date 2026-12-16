// openCell on a remote host (#3506 hosts; the WSL server beside Windows): the request is handed to
// that host's own openCell route, which spawns the session there and marks it unplaced on ITS server.
// The remote answers in the same envelope ({ message, jsonData: { chatId, agent, cwd } }), so what
// comes back is read, not trusted: an id that is not a session id, or an agent it should not name,
// is a failure rather than a row this grid would adopt.
import { isRecord } from "../../../common/isRecord.js";
import { SESSION_ID_RE } from "../../config/env.js";
import type { OpenCellKind, OpenCellRequest } from "../../session/open-cell.js";
import type { RemoteHost } from "./remoteHostsConfig.js";
import { remoteTokenHeaders } from "./remoteToken.js";

const REMOTE_OPEN_CELL_TIMEOUT_MS = 30_000;

export type RemoteOpenCellResult = { ok: true; message: string; chatId: string; cwd: string | null } | { ok: false; message: string };

type FetchLike = (url: string, init: RequestInit) => Promise<{ json: () => Promise<unknown> }>;

export async function openCellOnRemote(host: RemoteHost, request: OpenCellRequest, fetchImpl: FetchLike = fetch): Promise<RemoteOpenCellResult> {
  const { kind, dir, prompt, account } = request;
  const body = { agent: kind, ...(dir === null ? {} : { dir }), ...(prompt === null ? {} : { prompt }), ...(account === null ? {} : { account }) };
  let answer: unknown;
  try {
    const res = await fetchImpl(`${host.origin}/api/plugin/openCell`, {
      method: "POST",
      headers: { "content-type": "application/json", ...remoteTokenHeaders(host) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REMOTE_OPEN_CELL_TIMEOUT_MS),
    });
    answer = await res.json();
  } catch (err) {
    return { ok: false, message: `openCell: could not reach ${host.label} (${err instanceof Error ? err.message : String(err)}).` };
  }
  return readRemoteAnswer(host, kind, answer);
}

export function readRemoteAnswer(host: RemoteHost, kind: OpenCellKind, answer: unknown): RemoteOpenCellResult {
  const message = isRecord(answer) && typeof answer.message === "string" ? answer.message : `openCell: ${host.label} gave no answer.`;
  const data = isRecord(answer) && isRecord(answer.jsonData) ? answer.jsonData : null;
  // A refusal there (no such directory, an old server without openCell) has no jsonData: its message is the answer.
  if (data === null || typeof data.chatId !== "string" || !SESSION_ID_RE.test(data.chatId) || data.agent !== kind) return { ok: false, message };
  const cwd = typeof data.cwd === "string" ? data.cwd : null;
  // Written here rather than passed through: the remote's text offers sendToSession, which reaches
  // only sessions on the server the caller runs on.
  const where = cwd === null ? "" : ` in ${cwd}`;
  return { ok: true, message: `Opened a ${kind} cell on ${host.label}${where} (chatId ${data.chatId}).`, chatId: data.chatId, cwd };
}
