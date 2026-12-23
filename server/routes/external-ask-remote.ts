// External asks to a session that lives on a remote host (plans/feat-external-ask.md, "Remote hosts"):
// a WSL install beside Windows runs its own server, and the caller knows only this one. Each remote
// named in external-ask.json is asked over its own external routes, with its own token, so its own
// switch, allowDirs and log still decide.
//
// FORK-ONLY.
//
// Nothing about a session's owner is kept: a remote that does not have it answers 404 `no-session`
// before typing anything, so the request is offered to each in turn.
import { isRecord } from "../../common/isRecord.js";
import type { RemoteHost } from "../backends/hostGateway/remoteHostsConfig.js";
import { remoteTokenHeaders } from "../backends/hostGateway/remoteToken.js";
import { messageOf } from "../errors.js";
import type { ExternalAskRemote } from "./externalAsk.js";

export const REMOTE_LIST_TIMEOUT_MS = 5_000;
export const REMOTE_SEND_TIMEOUT_MS = 30_000;
/** On top of the wait the caller asked the remote to hold the request for. */
export const REMOTE_WAIT_MARGIN_MS = 15_000;

const BASE = "/api/external/sessions";
/** A remote's own refusal of US, not of the request: nothing was typed and the caller cannot fix it. */
const NOT_ADMITTED = new Set(["unauthorized", "disabled", "origin-not-allowed"]);

export interface ExternalAskRemoteDeps {
  /** remoteHosts of config.json, read per request. */
  hosts: () => readonly RemoteHost[];
  fetchImpl?: typeof fetch;
}

export interface RemoteProblem {
  host: string;
  message: string;
}

export interface RemoteReply {
  status: number;
  body: Record<string, unknown>;
}

interface RemoteCall {
  method: "GET" | "POST";
  path: string;
  body?: unknown;
  timeoutMs: number;
  signal?: AbortSignal;
}

type Called = { ok: true; reply: RemoteReply } | { ok: false; problem: string; delivered: boolean };

const errorOf = (reply: RemoteReply): string => (typeof reply.body.error === "string" ? reply.body.error : "");

/** The connection was never made, so the request reached nobody. */
const neverConnected = (err: unknown): boolean => isRecord(err) && isRecord(err.cause) && err.cause.code === "ECONNREFUSED";

async function call(deps: ExternalAskRemoteDeps, host: RemoteHost, token: string, request: RemoteCall): Promise<Called> {
  const timeout = AbortSignal.timeout(request.timeoutMs);
  const headers: Record<string, string> = { ...remoteTokenHeaders(host), authorization: `Bearer ${token}`, accept: "application/json" };
  if (request.body !== undefined) headers["content-type"] = "application/json";
  try {
    const res = await (deps.fetchImpl ?? fetch)(`${host.origin}${request.path}`, {
      method: request.method,
      headers,
      redirect: "manual",
      signal: request.signal ? AbortSignal.any([timeout, request.signal]) : timeout,
      ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
    });
    const body: unknown = await res.json();
    if (!isRecord(body)) return { ok: false, problem: "did not answer with a JSON object", delivered: true };
    return { ok: true, reply: { status: res.status, body } };
  } catch (err) {
    return { ok: false, problem: `did not answer: ${messageOf(err)}`, delivered: !neverConnected(err) };
  }
}

/** The named remotes that config.json also has, and what is wrong with the rest. */
function namedHosts(
  deps: ExternalAskRemoteDeps,
  remotes: readonly ExternalAskRemote[],
): { found: { host: RemoteHost; token: string }[]; problems: RemoteProblem[] } {
  const hosts = deps.hosts();
  const found = remotes.flatMap(({ host: id, token }) => {
    const host = hosts.find((candidate) => candidate.id === id);
    return host ? [{ host, token }] : [];
  });
  const problems = remotes
    .filter(({ host: id }) => !hosts.some((candidate) => candidate.id === id))
    .map(({ host }) => ({ host, message: "is not in remoteHosts of config.json" }));
  return { found, problems };
}

/** Every remote's sessions, each marked with the host it is on. A remote that cannot be read is named, not fatal. */
export async function listRemoteSessions(
  deps: ExternalAskRemoteDeps,
  remotes: readonly ExternalAskRemote[],
): Promise<{ sessions: Record<string, unknown>[]; problems: RemoteProblem[] }> {
  const { found, problems } = namedHosts(deps, remotes);
  const listed = await Promise.all(
    found.map(async ({ host, token }) => {
      const called = await call(deps, host, token, { method: "GET", path: BASE, timeoutMs: REMOTE_LIST_TIMEOUT_MS });
      if (!called.ok) return { sessions: [], problem: called.problem };
      const { status, body } = called.reply;
      if (status !== 200 || !Array.isArray(body.sessions)) return { sessions: [], problem: `refused the list: ${status} ${errorOf(called.reply)}` };
      return { sessions: body.sessions.filter(isRecord).map((session) => ({ ...session, host: host.id })), problem: null };
    }),
  );
  return {
    sessions: listed.flatMap((entry) => entry.sessions),
    problems: [...problems, ...listed.flatMap((entry, i) => (entry.problem === null ? [] : [{ host: found[i]?.host.id ?? "", message: entry.problem }]))],
  };
}

export type RemoteOutcome =
  | { kind: "reply"; reply: RemoteReply }
  /** A remote may have received the request and nothing says what it did with it. */
  | { kind: "lost"; problem: RemoteProblem }
  /** No remote has the session; `problems` names those that could not say. */
  | { kind: "none"; problems: RemoteProblem[] };

/** The answer of the remote that has the session. */
async function fromOwner(deps: ExternalAskRemoteDeps, remotes: readonly ExternalAskRemote[], request: RemoteCall): Promise<RemoteOutcome> {
  const { found, problems } = namedHosts(deps, remotes);
  for (const { host, token } of found) {
    const called = await call(deps, host, token, request);
    if (!called.ok) {
      const problem = { host: host.id, message: called.problem };
      // A POST that left and got no answer may have typed; offering it elsewhere would hide that.
      if (request.method === "POST" && called.delivered) return { kind: "lost", problem };
      problems.push(problem);
      continue;
    }
    const code = errorOf(called.reply);
    if (code === "no-session") continue;
    if (NOT_ADMITTED.has(code)) {
      problems.push({ host: host.id, message: `refused: ${code}` });
      continue;
    }
    return { kind: "reply", reply: called.reply };
  }
  return { kind: "none", problems };
}

export const sendToRemote = (deps: ExternalAskRemoteDeps, remotes: readonly ExternalAskRemote[], session: string, body: unknown): Promise<RemoteOutcome> =>
  fromOwner(deps, remotes, { method: "POST", path: `${BASE}/${session}/asks`, body, timeoutMs: REMOTE_SEND_TIMEOUT_MS });

export const waitOnRemote = (
  deps: ExternalAskRemoteDeps,
  remotes: readonly ExternalAskRemote[],
  ask: { session: string; askId: string; waitMs: number; signal: AbortSignal },
): Promise<RemoteOutcome> =>
  fromOwner(deps, remotes, {
    method: "GET",
    path: `${BASE}/${ask.session}/asks/${ask.askId}?waitSeconds=${ask.waitMs / 1000}`,
    timeoutMs: ask.waitMs + REMOTE_WAIT_MARGIN_MS,
    signal: ask.signal,
  });

export const describeProblems = (problems: readonly RemoteProblem[]): string => problems.map(({ host, message }) => `${host} ${message}`).join("; ");
