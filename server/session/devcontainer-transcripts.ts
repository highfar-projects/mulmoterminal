// Which of a session's transcripts are inside its directory's devcontainer (fork-only).
//
// Claude Code in a container writes its transcripts there, usually to a named volume, so the host's
// `~/.claude/projects` never sees a conversation that began in the container. A reconnect decides
// between `--resume` and a new id from what is on disk; without asking the container too, every
// restart of such a cell began an empty conversation, including the one token rotation makes to
// move a session to another subscription.
//
// Asked before the decision and asynchronously, because `devcontainer exec` takes about a second.
// Through that CLI rather than `docker exec`, so the question is asked as the container user claude
// runs as, with that user's HOME.
import { execFile } from "node:child_process";
import { loadDirConfig } from "../config/dir/dir-config.js";
import { runningDevcontainerName } from "../config/devcontainer-flag.js";
import { messageOf } from "../errors.js";
import { ptys } from "./registry.js";
import { sessionExistsOnDisk } from "./session-reads.js";
import { transcriptIdOf } from "./transcript/cleared-transcripts.js";

const LOOKUP_TIMEOUT_MS = 15_000;
const SCRIPT_NAME = "mulmoterminal-transcripts";

/** Prints each id, of those given as arguments, that has a transcript in the container. */
export const TRANSCRIPTS_SCRIPT = [
  "for id do",
  '  for f in "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl; do',
  '    if [ -e "$f" ]; then echo "$id"; break; fi',
  "  done",
  "done",
].join("\n");

/** Runs the lookup in `dir`'s container and answers its stdout. */
export type TranscriptLookup = (dir: string, ids: readonly string[]) => Promise<string>;

const lookupInContainer: TranscriptLookup = (dir, ids) =>
  new Promise((resolve, reject) => {
    const args = ["exec", "--workspace-folder", dir, "sh", "-c", TRANSCRIPTS_SCRIPT, SCRIPT_NAME, ...ids];
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- 'devcontainer' is a standard tool from PATH, same convention as devcontainer-flag.ts; all inputs go through argv (no shell)
    execFile("devcontainer", args, { encoding: "utf8", timeout: LOOKUP_TIMEOUT_MS }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });

/**
 * The transcripts a reconnect to `requested` may need that only the container has: its own, and the
 * conversation a `/clear` went on to. Empty, without asking, for everything but a session to be
 * started in a running devcontainer. A lookup that fails reads as none, and is logged.
 */
export async function devcontainerTranscripts(
  requested: string | null,
  cwd: string,
  lookup: TranscriptLookup = lookupInContainer,
): Promise<ReadonlySet<string>> {
  if (!requested || ptys.has(requested) || loadDirConfig(cwd).devcontainer !== true) return new Set();
  const wanted = new Set([requested, transcriptIdOf(requested) ?? requested]);
  const missing = [...wanted].filter((id) => !sessionExistsOnDisk(id, cwd));
  if (missing.length === 0 || (await runningDevcontainerName(cwd)) === null) return new Set();
  try {
    const found = new Set((await lookup(cwd, missing)).split(/\r?\n/).map((line) => line.trim()));
    return new Set(missing.filter((id) => found.has(id)));
  } catch (err) {
    console.warn(`[ws] could not look for session ${requested} in the devcontainer of ${cwd}: ${messageOf(err)}`);
    return new Set();
  }
}
