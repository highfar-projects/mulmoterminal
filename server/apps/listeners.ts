// Fork-only. Which listening ports belong to which of our terminal sessions.
//
// Two ways to tell, and either is enough: the process's environment names its session (inherited even by a server that
// has detached from the shell that started it), or the process is below one of the session's panes (a plain shell cell
// outside Windows has no such variable).
import fs from "node:fs/promises";
import { isRecord } from "../../common/isRecord.js";
import { isUnknownArray } from "../../common/isUnknownArray.js";
import { listProcessRows } from "../infra/process/process-list.js";
import { spawnCaptureAsync } from "../infra/process/spawnCapture.js";
import { SESSION_PREFIX } from "../infra/process/tmux-pane-pids.js";
import { childrenByParent, processTree } from "../session/list/session-cpu.js";
import { listWindowsListeners } from "./listeners-windows.js";

export interface Listener {
  port: number;
  sessionId: string;
}

interface Owner {
  port: number;
  pid: number;
}

const sessionOfNames = (pane: unknown, agent: unknown): string | null => {
  if (typeof pane === "string" && pane.startsWith(SESSION_PREFIX)) return pane.slice(SESSION_PREFIX.length);
  return typeof agent === "string" && agent.length > 0 ? agent : null;
};

/** The session an environment names, from its `NAME=value` entries. */
export function sessionOfEnv(entries: readonly string[]): string | null {
  const valueOf = (name: string): string | undefined => entries.find((entry) => entry.startsWith(`${name}=`))?.slice(name.length + 1);
  return sessionOfNames(valueOf("PSMUX_SESSION"), valueOf("MULMOTERMINAL_SESSION_ID"));
}

export function parseWindowsListeners(stdout: string): Listener[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (!isUnknownArray(parsed)) return null;
  return parsed.flatMap((row) => {
    if (!isRecord(row) || typeof row.port !== "number") return [];
    const sessionId = sessionOfNames(row.pane, row.agent);
    return sessionId === null ? [] : [{ port: row.port, sessionId }];
  });
}

/** `ss -H -ltnp`: the local address is the fourth column, and `users:(("node",pid=12,fd=3))` names the owners. */
export function parseSsListeners(stdout: string): Owner[] {
  return stdout.split("\n").flatMap((line) => {
    const port = Number(line.trim().split(/\s+/)[3]?.split(":").pop());
    if (!Number.isInteger(port) || port <= 0) return [];
    return [...line.matchAll(/pid=(\d+)/g)].map((match) => ({ port, pid: Number(match[1]) }));
  });
}

/** `lsof -Fpn`: a `p<pid>` line, then an `n<address>:<port>` line for each of its sockets. */
export function parseLsofListeners(stdout: string): Owner[] {
  let pid = 0;
  return stdout.split("\n").flatMap((line) => {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    if (!line.startsWith("n")) return [];
    const port = Number(line.split(":").pop());
    return pid > 0 && Number.isInteger(port) && port > 0 ? [{ port, pid }] : [];
  });
}

async function environOf(pid: number): Promise<string[]> {
  if (process.platform === "darwin") {
    const r = await spawnCaptureAsync("ps", ["-Eww", "-o", "command=", "-p", String(pid)]);
    return r.status === 0 ? r.stdout.split(/\s+/) : [];
  }
  try {
    return (await fs.readFile(`/proc/${pid}/environ`, "utf8")).split("\0");
  } catch {
    return []; // another user's process, or one that has just ended
  }
}

async function posixOwners(): Promise<Owner[] | null> {
  const mac = process.platform === "darwin";
  const r = await spawnCaptureAsync(mac ? "lsof" : "ss", mac ? ["-nP", "-iTCP", "-sTCP:LISTEN", "-Fpn"] : ["-H", "-ltnp"]);
  if (r.status !== 0) return null;
  return mac ? parseLsofListeners(r.stdout) : parseSsListeners(r.stdout);
}

async function sessionsByTree(panes: ReadonlyMap<string, readonly number[]>): Promise<Map<number, string>> {
  const children = childrenByParent((await listProcessRows()) ?? []);
  const sessions = new Map<number, string>();
  panes.forEach((roots, sessionId) => roots.forEach((root) => processTree(root, children).forEach((pid) => sessions.set(pid, sessionId))));
  return sessions;
}

async function posixListeners(panes: ReadonlyMap<string, readonly number[]>): Promise<Listener[] | null> {
  const owners = await posixOwners();
  if (owners === null) return null;
  const byTree = await sessionsByTree(panes);
  const found = await Promise.all(
    owners.map(async ({ port, pid }) => {
      const sessionId = sessionOfEnv(await environOf(pid)) ?? byTree.get(pid);
      return sessionId === undefined ? [] : [{ port, sessionId }];
    }),
  );
  return found.flat();
}

/** Null when the machine could not be asked. `panes` is not used on Windows, where the environment always says. */
export async function listSessionListeners(panes: ReadonlyMap<string, readonly number[]>): Promise<Listener[] | null> {
  if (process.platform !== "win32") return posixListeners(panes);
  const stdout = await listWindowsListeners();
  return stdout === null ? null : parseWindowsListeners(stdout);
}
