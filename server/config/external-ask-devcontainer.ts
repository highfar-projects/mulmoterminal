// Fork-only (plans/feat-external-ask.md, "Devcontainer cells"): lets an agent running INSIDE a
// devcontainer ask the session in another folder, as a host cell does with the clone-ask skill.
//
// A host cell needs nothing from here: it reaches the server on `localhost:<port>` and reads the token
// from `~/.mulmoterminal/external-ask-token`. Inside a container neither is there. `localhost` is the
// container, the container has its own home, and the clone-ask skill was installed into the HOST's
// `~/.claude/skills`. Each is handed over on the paths a devcontainer session already has:
//
// - The server: its Unix socket (infra/hook-socket.ts), whose directory is bind-mounted into every
//   devcontainer at the same path. It serves the whole app, and the Host a script sends is `localhost`.
// - The token: an env var in the session's `--settings`, the 0600 file under the bind-mounted settings
//   directory that already carries the Claude login for a devcontainer session (claude-credentials.ts).
// - The skill and its script: copied into the session's drops directory, which is passed with
//   `--add-dir` and bind-mounted at the same path. Claude Code loads `.claude/skills/` from a directory
//   passed with `--add-dir`, for that session only.
//
// Only for a session whose folder is in `allowDirs`, with the feature on. The token lets its holder type
// into every allowed session, so a container gets it only where the user already let that folder be
// asked: the same trust, now in both directions. A folder outside the list gets nothing, and its agent
// cannot ask anyone.
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { packagePath } from "../infra/fs/package-root.js";
import { dirAllowed, parseExternalAskSettings } from "../routes/externalAsk.js";
import { EXTERNAL_ASK_SETTINGS_FILE, EXTERNAL_ASK_TOKEN_FILE } from "./external-ask-files.js";

export const EXTERNAL_ASK_TOKEN_ENV = "MULMOTERMINAL_EXTERNAL_ASK_TOKEN";
export const EXTERNAL_ASK_SOCKET_ENV = "MULMOTERMINAL_EXTERNAL_ASK_SOCKET";
/** The id the script marks as `[this session]` in its list, so the agent does not ask itself. */
export const SESSION_ID_ENV = "MULMOTERMINAL_SESSION_ID";

/** Where the skill lands inside a directory passed with `--add-dir`. */
export const CLONE_ASK_SKILL_DIR = path.join(".claude", "skills", "clone-ask");

/** The two files the skill is made of, as the package ships them. */
export const CLONE_ASK_SOURCES = {
  skill: () => packagePath("tools", "clone-ask", "SKILL.md"),
  script: () => packagePath("scripts", "external-ask.mjs"),
};

const readText = (file: string): string | null => {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
};

const parseOrNull = (text: string | null): unknown => {
  if (text === null) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

/** Whether this folder may be handed the token: the feature on, and the folder in `allowDirs`. Read
 *  synchronously because the spawn is; a file that is missing or broken is "off", as for the routes. */
export function askAllowedFor(home: string, cwd: string): boolean {
  const settings = parseExternalAskSettings(parseOrNull(readText(path.join(home, EXTERNAL_ASK_SETTINGS_FILE))));
  return settings.enabled && dirAllowed(cwd, settings.allowDirs);
}

/** The env a devcontainer session gets for asking: the token, the socket and its own id, or nothing.
 *  Nothing as well when the token has not been made yet: the routes make it on their first request,
 *  and the cell started before that is the one case this leaves without. */
export function devcontainerAskEnv(input: { home: string; cwd: string; sessionId: string; socketPath: string }): Record<string, string> {
  if (!askAllowedFor(input.home, input.cwd)) return {};
  const token = readText(path.join(input.home, EXTERNAL_ASK_TOKEN_FILE))?.trim();
  if (!token) return {};
  return { [EXTERNAL_ASK_TOKEN_ENV]: token, [EXTERNAL_ASK_SOCKET_ENV]: input.socketPath, [SESSION_ID_ENV]: input.sessionId };
}

/** Copies the skill into `<addDir>/.claude/skills/clone-ask/`. Best effort: a session without it still
 *  starts, and the copy is made again on every spawn, so a newer package's skill replaces an old one. */
export function installCloneAskSkill(
  addDir: string,
  sources: { skill: string; script: string } = { skill: CLONE_ASK_SOURCES.skill(), script: CLONE_ASK_SOURCES.script() },
): boolean {
  const target = path.join(addDir, CLONE_ASK_SKILL_DIR);
  try {
    mkdirSync(target, { recursive: true, mode: 0o700 });
    copyFileSync(sources.skill, path.join(target, "SKILL.md"));
    copyFileSync(sources.script, path.join(target, "external-ask.mjs"));
    return true;
  } catch (err) {
    console.warn(`[external-ask] could not put the clone-ask skill in ${target}: ${String(err)}`);
    return false;
  }
}

/** Both, for one devcontainer session: the env when it may ask, and then the skill in its drops
 *  directory. A session that may not ask gets neither, so its agent is not shown a skill that fails. */
export function devcontainerAskKit(input: {
  home: string;
  cwd: string;
  sessionId: string;
  socketPath: string;
  dropsDir: string | null;
  platform?: NodeJS.Platform;
}): Record<string, string> {
  // A server on Windows makes no socket (infra/hook-socket.ts), so a container there has no way in.
  if ((input.platform ?? process.platform) === "win32") return {};
  const env = devcontainerAskEnv(input);
  if (Object.keys(env).length === 0 || input.dropsDir === null) return env;
  installCloneAskSkill(input.dropsDir);
  return env;
}
