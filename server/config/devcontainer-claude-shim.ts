// A `claude` that a devcontainer session's own processes start runs on the session's credential
// (fork-only).
//
// A devcontainer session is handed its credential in its settings file's `env`
// (`CLAUDE_CODE_OAUTH_TOKEN`, the token rotation chose), and the session's claude runs on it. But
// Claude Code does not pass that variable on to what it starts: measured in a container, the other
// variables of the same block reached a Bash tool's process and that one did not. So a `claude -p`
// the agent ran, or a script it started that calls claude, ran on whatever the container itself was
// logged in as: a Pro login at its 5-hour limit while the cell's own `/usage` had room.
//
// So the session's PATH starts with a directory holding a `claude` of ours. It reads the token from
// the session's settings file, which is mounted at the same path in the container, and starts the
// real claude with it. The file is rewritten when rotation moves the session, so the next call
// follows. The token is read when a claude starts and is in no process's environment before that,
// which is as far as the settings file already reaches. A claude given a credential of its own
// (the variable already set) is left alone.
import { readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import { messageOf } from "../errors.js";

/** The settings file a session's `claude` reads its token from, set in that file's own `env`. */
export const CLAUDE_SETTINGS_ENV = "MULMOTERMINAL_CLAUDE_SETTINGS";

const OAUTH_TOKEN_ENV = "CLAUDE_CODE_OAUTH_TOKEN";

/** A POSIX sh single-quoted word. */
const QUOTED_QUOTE = "'\\''";
const shellQuote = (text: string): string => `'${text.replace(/'/g, QUOTED_QUOTE)}'`;

/** The `claude` placed first on the session's PATH, as `binDir/claude`. It finds the real one on
 *  PATH past its own directory, and leaves PATH as it is, so what that claude starts finds this one
 *  again. The settings file is JSON.stringify's, one line, and a token has no quote in it. */
export function claudeShimScript(binDir: string): string {
  return [
    "#!/bin/sh",
    "# Written by MulmoTerminal: starts claude on this session's credential (devcontainer-claude-shim.ts).",
    `self=${shellQuote(binDir)}`,
    `if [ -z "\${${OAUTH_TOKEN_ENV}:-}" ] && [ -r "\${${CLAUDE_SETTINGS_ENV}:-}" ]; then`,
    `  t=$(sed -n 's/.*"${OAUTH_TOKEN_ENV}"[[:space:]]*:[[:space:]]*"\\([^"]*\\)".*/\\1/p' "$${CLAUDE_SETTINGS_ENV}" | head -n 1)`,
    `  if [ -n "$t" ]; then ${OAUTH_TOKEN_ENV}=$t; export ${OAUTH_TOKEN_ENV}; fi`,
    "fi",
    "real=",
    "IFS=:",
    "for d in $PATH; do",
    '  if [ "$d" != "$self" ] && [ -x "$d/claude" ] && [ ! -d "$d/claude" ]; then real=$d/claude; break; fi',
    "done",
    "unset IFS",
    'if [ -z "$real" ]; then echo "claude: not found on PATH" >&2; exit 127; fi',
    'exec "$real" "$@"',
    "",
  ].join("\n");
}

/** Writes the `claude` above into `settingsDir/bin`, unless it is already there as written, and
 *  answers that directory. Null where a container cannot run it (a Windows server's paths are not
 *  mounted at the same path in a Linux container) or when it cannot be written. */
export function ensureClaudeShim(settingsDir: string | null, platform: NodeJS.Platform = process.platform): string | null {
  if (settingsDir === null || platform === "win32") return null;
  const binDir = path.posix.join(settingsDir, "bin");
  const file = path.posix.join(binDir, "claude");
  const script = claudeShimScript(binDir);
  try {
    let current: string | null = null;
    try {
      current = readFileSync(file, "utf8");
    } catch {
      // not written yet
    }
    if (current !== script) {
      mkdirSync(binDir, { recursive: true, mode: 0o700 });
      writeFileSync(file, script, { encoding: "utf8", mode: 0o700 });
    }
    chmodSync(file, 0o700);
    return binDir;
  } catch (err) {
    console.warn(`[devcontainer] could not write the session claude in ${binDir}: ${messageOf(err)}`);
    return null;
  }
}

/** argv[0] of the sh that puts the directory on PATH, shown by `ps`. */
const PATH_SCRIPT_NAME = "mulmoterminal-claude-path";

/** The words in front of a devcontainer session's command that put `binDir` first on its PATH.
 *  Empty without one. The sh execs the command, so it keeps this process and adds none. */
export function claudeShimPrefix(binDir: string | null): string[] {
  if (binDir === null) return [];
  return ["sh", "-c", 'PATH="$1:$PATH"; export PATH; shift; exec "$@"', PATH_SCRIPT_NAME, binDir];
}

/** What a devcontainer session's settings `env` gains: where its `claude` reads the token from. */
export function claudeShimEnv(settingsFile: string, platform: NodeJS.Platform = process.platform): Record<string, string> {
  return platform === "win32" ? {} : { [CLAUDE_SETTINGS_ENV]: settingsFile };
}
