// What an openCell request asks for (server/infra/tools/open-cell-tool.ts), and where it runs. Split
// from the route so the policy — which kinds, which directory, when a prompt is refused — is tested
// without spawning anything.
//
// The body is whatever a model produced, so every field is treated as absent unless it is exactly
// what is accepted. Unlike spawnBackgroundChat, an agent this host does not run is REFUSED rather
// than read as claude: this tool exists to open the cell the user named, and a claude cell in place
// of the one they asked for is the wrong cell, not a close guess.
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isRecord } from "../../common/isRecord.js";
import { isRemoteHostId } from "../../common/remoteHosts.js";
import { isTerminalAgent, TERMINAL_AGENTS, type TerminalAgent } from "../../common/sessionAgent.js";

export const OPEN_CELL_KINDS = [...TERMINAL_AGENTS, "shell"] as const;
export type OpenCellKind = TerminalAgent | "shell";

/** A prompt longer than this is refused: it is typed into a fresh agent as its first turn. */
export const OPEN_CELL_PROMPT_MAX = 20_000;

export interface OpenCellRequest {
  kind: OpenCellKind;
  /** As the caller wrote it, or null for the caller's own directory. */
  dir: string | null;
  /** The agent's first turn, or null to open it idle. Always null for a shell. */
  prompt: string | null;
  /** The remote host (`remoteHosts` in config.json) the cell runs on, or null for this machine. */
  host: string | null;
  /** The Claude subscription to start on, as the caller named it (open-cell-account.ts), or null for rotation's choice. */
  account: string | null;
}

const optionalString = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** The remote host id this machine calls WSL — what the Windows launcher's `both` mode configures. */
export const WSL_HOST_ID = "wsl";

const WSL_UNC_PREFIXES = ["//wsl$/", "//wsl.localhost/"];

/** The Linux path a `\\wsl$\<distro>\home\me` or `\\wsl.localhost\<distro>\home\me` names (either slash),
 *  or null for anything else. The distro is dropped: the WSL host is ONE server, in its default distro. */
export function wslUncPath(dir: string): string | null {
  const slashed = dir.replace(/\\/g, "/");
  const prefix = WSL_UNC_PREFIXES.find((candidate) => slashed.toLowerCase().startsWith(candidate));
  if (prefix === undefined) return null;
  const rest = slashed.slice(prefix.length);
  const slash = rest.indexOf("/");
  if (rest === "" || slash === 0) return null;
  return slash < 0 ? "/" : rest.slice(slash);
}

/**
 * Where the cell runs: the host the caller named, or — on a Windows server with a `wsl` host
 * configured — the WSL host when `dir` can only be a WSL path: a `\\wsl$\…` / `\\wsl.localhost\…` UNC
 * path, or a POSIX absolute path (`/home/me/repo`), which on Windows would resolve to a folder on the
 * current drive that is almost never what was meant. `dir` comes back as the path on that host.
 */
export function routeCellRequest(
  request: OpenCellRequest,
  platform: NodeJS.Platform,
  hostIds: readonly string[],
): { ok: true; request: OpenCellRequest } | { ok: false; message: string } {
  if (request.host !== null) {
    if (hostIds.includes(request.host)) return { ok: true, request };
    const known = hostIds.length > 0 ? `one of ${hostIds.join(", ")}` : "none are configured in remoteHosts";
    return { ok: false, message: `openCell: no remote host named ${request.host} (${known}).` };
  }
  const { dir } = request;
  if (dir === null || !hostIds.includes(WSL_HOST_ID)) return { ok: true, request };
  const unc = wslUncPath(dir);
  if (unc !== null) return { ok: true, request: { ...request, host: WSL_HOST_ID, dir: unc } };
  if (platform === "win32" && dir.startsWith("/") && !dir.startsWith("//")) return { ok: true, request: { ...request, host: WSL_HOST_ID } };
  return { ok: true, request };
}

export function parseOpenCell(body: unknown): { ok: true; request: OpenCellRequest } | { ok: false; message: string } {
  const record: Record<string, unknown> = isRecord(body) ? body : {};
  const agent = optionalString(record.agent) ?? "claude";
  if (agent !== "shell" && !isTerminalAgent(agent)) return { ok: false, message: `openCell: \`agent\` must be one of ${OPEN_CELL_KINDS.join(", ")}.` };
  const prompt = optionalString(record.prompt);
  if (prompt !== null && agent === "shell") return { ok: false, message: "openCell: a shell cell takes no `prompt`; open it without one." };
  if (prompt !== null && prompt.length > OPEN_CELL_PROMPT_MAX)
    return { ok: false, message: `openCell: \`prompt\` is longer than ${OPEN_CELL_PROMPT_MAX} characters.` };
  const host = optionalString(record.host);
  if (host !== null && !isRemoteHostId(host)) return { ok: false, message: "openCell: `host` must be a remote host id from remoteHosts." };
  const account = optionalString(record.account);
  if (account !== null && agent !== "claude")
    return { ok: false, message: "openCell: `account` is for a claude cell only: token rotation chooses claude subscriptions." };
  return { ok: true, request: { kind: agent, dir: optionalString(record.dir), prompt, host, account } };
}

/** The absolute directory `dir` names: `~` is the home directory, a relative path is taken from
 *  `base` (the caller's own directory), and no `dir` is `base` itself. */
export function cellDirPath(dir: string | null, base: string, home: string = os.homedir()): string {
  if (dir === null) return path.resolve(base);
  if (dir === "~") return home;
  if (dir.startsWith("~/") || dir.startsWith("~\\")) return path.resolve(home, dir.slice(2));
  return path.resolve(base, dir);
}

/** The directory the cell runs in, or why there is none. An existing directory only: a cell in a
 *  path that is not there would start, fail at its first command, and read as a broken cell. */
export async function resolveCellDir(dir: string | null, base: string, home?: string): Promise<{ ok: true; cwd: string } | { ok: false; message: string }> {
  const cwd = cellDirPath(dir, base, home);
  const stat = await fs.stat(cwd).catch(() => null);
  if (stat === null) return { ok: false, message: `openCell: ${cwd} does not exist.` };
  if (!stat.isDirectory()) return { ok: false, message: `openCell: ${cwd} is not a directory.` };
  return { ok: true, cwd };
}

/** What the calling agent is told it did. */
export function openCellMessage(kind: OpenCellKind, cwd: string, sessionId: string, prompted = false): string {
  if (kind === "shell") return `Opened a shell cell in ${cwd} (chatId ${sessionId}).`;
  const what = prompted ? "working on the prompt" : "waiting for the user";
  return `Opened a ${kind} cell in ${cwd} (chatId ${sessionId}), ${what}. You can talk to it with sendToSession.`;
}
