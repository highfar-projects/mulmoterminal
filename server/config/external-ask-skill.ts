// Fork-only (plans/feat-external-ask.md): keeps the clone-ask skill in the user's Claude skills
// folders at the version this server ships, so an update needs no copying by hand.
//
// Done at startup, and only while external asks are on: the skill does nothing without them, which is
// also why it is not one of BUNDLED_SKILL_NAMES. A devcontainer session gets its own copy at every
// spawn (external-ask-devcontainer.ts).
//
// A file the user changed is never written over. The marker holds the hash of each file as it was last
// installed: a file that is missing, that still has that hash, or that already is the shipped text is
// ours to write; any other is the user's. A copy made by hand before this existed has no marker, and is
// taken over when it is the shipped text.
import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { isRecord } from "../../common/isRecord.js";
import { agentDefaultHome } from "../agents/agent-homes.js";
import { hasErrnoCode } from "../errors.js";
import { writeFileAtomic } from "../files/atomic-write.js";
import { claudeUserSkillsDir } from "../session/project-dir.js";
import { accountHome, accountsFor } from "../session/session-home.js";
import { CLONE_ASK_SOURCES } from "./external-ask-devcontainer.js";

const SKILL_NAME = "clone-ask";
export const CLONE_ASK_MARKER = ".mt-owned";

/** What became of one skills folder. `kept`: a file there is the user's, so nothing was written. */
export type CloneAskInstall = "installed" | "current" | "kept";

// A checkout on Windows may have CRLF where the copy has LF; that is not a change.
const normalized = (text: string): string => text.replaceAll("\r\n", "\n");
const hashOf = (text: string): string => createHash("sha256").update(text).digest("hex");

async function readOrNull(file: string): Promise<string | null> {
  try {
    return normalized(await fs.readFile(file, "utf8"));
  } catch (err) {
    if (hasErrnoCode(err) && err.code === "ENOENT") return null;
    throw err;
  }
}

function parseMarker(text: string | null): Record<string, unknown> {
  if (text === null) return {};
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Brings `<skillsDir>/clone-ask` to the shipped version, or leaves it alone. */
export async function syncCloneAskSkill(
  skillsDir: string,
  sources: { skill: string; script: string } = { skill: CLONE_ASK_SOURCES.skill(), script: CLONE_ASK_SOURCES.script() },
): Promise<CloneAskInstall> {
  const dir = path.join(skillsDir, SKILL_NAME);
  const markerFile = path.join(dir, CLONE_ASK_MARKER);
  const markerText = await readOrNull(markerFile);
  const marker = parseMarker(markerText);
  const files = await Promise.all(
    Object.entries({ "SKILL.md": sources.skill, "external-ask.mjs": sources.script }).map(async ([name, source]) => ({
      name,
      shipped: normalized(await fs.readFile(source, "utf8")),
      present: await readOrNull(path.join(dir, name)),
    })),
  );
  const stale = files.filter(({ present, shipped }) => present !== shipped);
  if (stale.some(({ name, present }) => present !== null && marker[name] !== hashOf(present))) return "kept";

  for (const { name, shipped } of stale) await writeFileAtomic(path.join(dir, name), shipped);
  // Last, so a crash before it leaves files that are each either the shipped text or the marked one.
  const nextMarker = `${JSON.stringify(Object.fromEntries(files.map(({ name, shipped }) => [name, hashOf(shipped)])))}\n`;
  if (markerText !== nextMarker) await writeFileAtomic(markerFile, nextMarker);
  return stale.length > 0 ? "installed" : "current";
}

/** Every Claude home on this machine: the current one, the default one, and each account's. */
function claudeSkillsDirs(): string[] {
  const accounts = accountsFor("claude").map((account) => claudeUserSkillsDir(accountHome(account)));
  return [...new Set([claudeUserSkillsDir(), claudeUserSkillsDir(agentDefaultHome("claude")), ...accounts])];
}

/** Best effort: a folder that cannot be written is logged and the others still get theirs. */
export async function syncCloneAskSkills(dirs: string[] = claudeSkillsDirs()): Promise<void> {
  if (process.env.MULMOTERMINAL_NO_SKILL_INSTALL) return;
  for (const dir of dirs) {
    try {
      const outcome = await syncCloneAskSkill(dir);
      if (outcome === "installed") console.log(`[external-ask] put the current ${SKILL_NAME} skill in ${dir}`);
      if (outcome === "kept") {
        console.warn(
          `[external-ask] ${path.join(dir, SKILL_NAME)} was changed or copied by hand, so it was not updated. Delete it and restart to get the current one.`,
        );
      }
    } catch (err) {
      console.error(`[external-ask] could not update the ${SKILL_NAME} skill in ${dir}: ${String(err)}`);
    }
  }
}
