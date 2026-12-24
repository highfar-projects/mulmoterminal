// A devcontainer session's transcript, copied out of its container so the conversation pane can read
// it (fork-only).
//
// Claude Code in a container writes its transcripts there, usually to a named volume, so the host's
// `~/.claude/projects` has nothing for a conversation begun in the container, or only the part from
// before the directory moved into one. The conversation pane read the host's file alone: the pane was
// empty, or showed a conversation days out of date.
//
// So the container's file is mirrored under `~/.mulmoterminal/devcontainer-transcripts/`, and the
// reader is pointed at the mirror. A transcript only grows, so each refresh fetches the bytes past
// what the mirror already holds; a container file SMALLER than the mirror means it is not the file the
// mirror was copied from, and it is fetched again whole. Through `devcontainer exec`, as
// devcontainer-transcripts.ts asks, so the file is read as the container user with that user's HOME.
import { execFile } from "node:child_process";
import { existsSync, promises as fs } from "node:fs";
import path from "node:path";
import { loadDirConfig } from "../config/dir/dir-config.js";
import { runningDevcontainerName } from "../config/devcontainer-flag.js";
import { SESSION_ID_RE } from "../config/env.js";
import { messageOf } from "../errors.js";
import { mulmoterminalHome } from "../infra/fs/mulmoterminal-home.js";

const FETCH_TIMEOUT_MS = 60_000;
// A whole transcript passes through on the first fetch; one of 107 MB exists on a host.
const FETCH_MAX_BYTES = 512 * 1024 * 1024;
// The pane reads a page and then the older ones to fill the screen, each asking for the file again.
// One refresh serves all of them.
const REFRESH_INTERVAL_MS = 2_000;
const SCRIPT_NAME = "mulmoterminal-transcript-tail";

/** Prints the size of `$1`'s transcript on a line of its own, then its bytes past offset `$2`.
 *  Exits 3 when the container has no transcript for that id. */
export const TAIL_SCRIPT = [
  "id=$1; from=$2",
  'for f in "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl; do',
  '  if [ -e "$f" ]; then',
  '    size=$(wc -c < "$f" | tr -d " ")',
  '    echo "$size"',
  '    if [ "$size" -gt "$from" ]; then tail -c "+$((from + 1))" "$f" | head -c "$((size - from))"; fi',
  "    exit 0",
  "  fi",
  "done",
  "exit 3",
].join("\n");

/** What the container holds past `from`: the file's whole size, and the bytes after `from` (empty
 *  when the file is no longer than that). Null when the container has no transcript for `id`. */
export interface TailAnswer {
  size: number;
  bytes: Buffer;
}
export type TailFetch = (cwd: string, id: string, from: number) => Promise<TailAnswer | null>;

const NEWLINE = 0x0a;

/** The script's stdout as an answer, or null when it is not one. */
export function parseTail(stdout: Buffer): TailAnswer | null {
  const end = stdout.indexOf(NEWLINE);
  if (end < 0) return null;
  const header = stdout.subarray(0, end).toString("utf8").trim();
  if (!/^\d+$/.test(header)) return null;
  return { size: Number(header), bytes: stdout.subarray(end + 1) };
}

const NO_TRANSCRIPT_EXIT = 3;

const fetchFromContainer: TailFetch = (cwd, id, from) =>
  new Promise((resolve, reject) => {
    const args = ["exec", "--workspace-folder", cwd, "sh", "-c", TAIL_SCRIPT, SCRIPT_NAME, id, String(from)];
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'devcontainer' is a standard tool from PATH, same convention as devcontainer-transcripts.ts; all inputs go through argv (no shell)
    execFile("devcontainer", args, { encoding: "buffer", timeout: FETCH_TIMEOUT_MS, maxBuffer: FETCH_MAX_BYTES }, (err, stdout) => {
      if (err?.code === NO_TRANSCRIPT_EXIT) return resolve(null);
      if (err) return reject(err);
      const answer = parseTail(stdout);
      return answer ? resolve(answer) : reject(new Error("unreadable answer from the container"));
    });
  });

export const mirrorDir = (): string => path.join(mulmoterminalHome(), "devcontainer-transcripts");
export const mirrorFile = (id: string): string => path.join(mirrorDir(), `${id}.jsonl`);

const sizeOf = (file: string): Promise<number> =>
  fs.stat(file).then(
    (s) => s.size,
    () => 0,
  );

async function writeWhole(file: string, bytes: Buffer): Promise<void> {
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, bytes, { mode: 0o600 });
  await fs.rename(tmp, file);
}

/** Brings `id`'s mirror up to the container's file. */
export async function syncMirror(cwd: string, id: string, fetchTail: TailFetch): Promise<void> {
  const file = mirrorFile(id);
  const have = await sizeOf(file);
  const answer = await fetchTail(cwd, id, have);
  if (answer === null) return;
  await fs.mkdir(mirrorDir(), { recursive: true, mode: 0o700 });
  if (answer.size < have) {
    const whole = await fetchTail(cwd, id, 0);
    if (whole !== null) await writeWhole(file, whole.bytes);
    return;
  }
  if (have === 0) await writeWhole(file, answer.bytes);
  else if (answer.bytes.length > 0) await fs.appendFile(file, answer.bytes);
}

export interface MirrorDeps {
  fetchTail?: TailFetch;
  runningName?: (cwd: string) => Promise<string | null>;
  now?: () => number;
}

const refreshedAt = new Map<string, number>();
const inFlight = new Map<string, Promise<void>>();

/** Forgets every refresh, for specs. */
export function resetMirrorRefreshes(): void {
  refreshedAt.clear();
  inFlight.clear();
}

async function refresh(cwd: string, id: string, deps: Required<MirrorDeps>): Promise<void> {
  if ((await deps.runningName(cwd)) === null) return;
  try {
    await syncMirror(cwd, id, deps.fetchTail);
  } catch (err) {
    console.warn(`[transcript] could not copy session ${id} out of the devcontainer of ${cwd}: ${messageOf(err)}`);
  }
}

/**
 * The file to read `id`'s claude conversation from when `cwd` runs in a devcontainer: the mirror,
 * refreshed from the container while it runs. Null for any other directory, and for a session the
 * container has never held, so the reader falls back to the host's own file.
 */
export async function devcontainerTranscriptFile(cwd: string, id: string, deps: MirrorDeps = {}): Promise<string | null> {
  if (!SESSION_ID_RE.test(id) || loadDirConfig(cwd).devcontainer !== true) return null;
  const full: Required<MirrorDeps> = {
    fetchTail: deps.fetchTail ?? fetchFromContainer,
    runningName: deps.runningName ?? runningDevcontainerName,
    now: deps.now ?? Date.now,
  };
  let pending = inFlight.get(id);
  if (pending === undefined && full.now() - (refreshedAt.get(id) ?? -Infinity) >= REFRESH_INTERVAL_MS) {
    pending = refresh(cwd, id, full).finally(() => {
      refreshedAt.set(id, full.now());
      inFlight.delete(id);
    });
    inFlight.set(id, pending);
  }
  if (pending !== undefined) await pending;
  const file = mirrorFile(id);
  return existsSync(file) ? file : null;
}
