// A resume that runs inside a devcontainer, continued only when the container has the conversation
// (fork-only).
//
// Whether a session can be resumed is decided on the HOST (sessionExistsOnDisk), against the host's
// `~/.claude/projects`. A devcontainer usually keeps Claude Code's state somewhere else — a named
// volume over the container user's `~/.claude`, so the login survives a rebuild — and runs in its
// own workspace folder (`/workspaces/<repo>`), whose project key is not the host's either. So a
// session begun on the host and restarted in the container asks for a transcript the container
// has never seen, and `claude --resume` exits 1 with "No conversation found": the cell ends the
// moment it starts.
//
// The check has to run where claude does, so it is a few lines of POSIX sh in front of it: when the
// container's own config dir has the transcript, resume as asked; otherwise start a NEW
// conversation under the same session id (`--session-id`, exactly what a host spawn without a
// transcript gets), so the cell, its hooks and its later resumes keep one id. The host's copy of
// the old conversation is left where it is.
//
// The same sh first ends the process this session id was running on in the container. Ending a cell
// only ends `docker exec` on the host: Docker leaves what it started running, measured with a
// killed tmux pane. So a session that token rotation moved to another subscription left the old
// claude behind, on the spent token, with the same conversation open.

/** argv[0] of the wrapper's shell, shown by `ps`: what this sh is for. */
const SCRIPT_NAME = "mulmoterminal-resume-or-new";

// $1 the id asked to resume, $2 the session id a new conversation takes, $3 how many words of the
// command come before its `--resume <id>` pair. The rest is the command as it would have run.
// `for a do` walks the ORIGINAL list while `set --` rebuilds it, the POSIX way to edit "$@".
//
// An empty $1 is a session that resumes nothing: only the old process is dealt with.
//
// The old process is found by its own argv, which names the session id beside `--settings`; asking
// for both keeps an editor open on the transcript out of it. This sh's argv names them too, hence $$.
export const RESUME_OR_NEW_SCRIPT = [
  "id=$1; sid=$2; n=$3; shift 3",
  'for f in $(grep -l -e "$sid" /proc/[0-9]*/cmdline 2>/dev/null); do',
  "  p=${f#/proc/}; p=${p%/cmdline}",
  '  if [ "$p" = "$$" ] || ! grep -q -e --settings "$f" 2>/dev/null; then continue; fi',
  '  kill "$p" 2>/dev/null; t=0',
  '  while [ "$t" -lt 5 ] && kill -0 "$p" 2>/dev/null; do sleep 1; t=$((t+1)); done',
  '  kill -9 "$p" 2>/dev/null',
  "done",
  '[ -n "$id" ] || exec "$@"',
  'for f in "${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$id".jsonl; do [ -e "$f" ] && exec "$@"; done',
  'echo "[mulmoterminal] conversation $id is not in this devcontainer; starting a new one" >&2',
  "i=0",
  "for a do",
  "  shift; i=$((i+1))",
  '  if [ "$i" -eq $((n+1)) ]; then set -- "$@" --session-id "$sid"',
  '  elif [ "$i" -ne $((n+2)) ]; then set -- "$@" "$a"; fi',
  "done",
  'exec "$@"',
].join("\n");

/** The words that go in front of the claude argv inside the container. With a `resumeId`, it falls back
 *  to `<command> --session-id <sessionId> …` when the container has no transcript for `id`.
 *  `command` is the program and its own leading words (a custom agent's wrapper included).
 *
 *  `unset` names variables to remove from the container's own environment: the host spawn's `unset`
 *  stops at `docker exec`, and an API key from devcontainer.json would outrank a rotated token. */
export function resumeOrNewPrefix(command: readonly string[], resumeId: string | null, sessionId: string, unset: readonly string[] = []): string[] {
  const env = unset.length > 0 ? ["env", ...unset.flatMap((name) => ["-u", name])] : [];
  return [...env, "sh", "-c", RESUME_OR_NEW_SCRIPT, SCRIPT_NAME, resumeId ?? "", sessionId, String(command.length), ...command];
}
