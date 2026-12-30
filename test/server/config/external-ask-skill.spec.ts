// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLONE_ASK_MARKER, syncCloneAskSkill, syncCloneAskSkills } from "../../../server/config/external-ask-skill.js";
import { CLONE_ASK_SOURCES } from "../../../server/config/external-ask-devcontainer.js";

// Fork-only: the host's clone-ask skill follows the shipped version, and a user's own edit survives.
let root: string;
let skills: string;
let sources: { skill: string; script: string };

const installed = (name: string): string => path.join(skills, "clone-ask", name);
const read = (name: string): string => readFileSync(installed(name), "utf8");
const ship = (skill: string, script: string): void => {
  writeFileSync(sources.skill, skill);
  writeFileSync(sources.script, script);
};
const copyByHand = (skill: string, script: string): void => {
  mkdirSync(path.join(skills, "clone-ask"), { recursive: true });
  writeFileSync(installed("SKILL.md"), skill);
  writeFileSync(installed("external-ask.mjs"), script);
};

beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), "ask-skill-"));
  skills = path.join(root, "skills");
  sources = { skill: path.join(root, "SKILL.md"), script: path.join(root, "external-ask.mjs") };
  ship("skill 1\n", "script 1\n");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("syncCloneAskSkill", () => {
  it("installs into a folder that has none, then follows a new version", async () => {
    expect(await syncCloneAskSkill(skills, sources)).toBe("installed");
    expect(await syncCloneAskSkill(skills, sources)).toBe("current");
    ship("skill 2\n", "script 1\n");
    expect(await syncCloneAskSkill(skills, sources)).toBe("installed");
    expect([read("SKILL.md"), read("external-ask.mjs")]).toEqual(["skill 2\n", "script 1\n"]);
  });

  it("takes over a hand-made copy of the shipped version, line endings aside", async () => {
    copyByHand("skill 1\r\n", "script 1\n");
    expect(await syncCloneAskSkill(skills, sources)).toBe("current");
    ship("skill 2\n", "script 2\n");
    expect(await syncCloneAskSkill(skills, sources)).toBe("installed");
    expect(read("SKILL.md")).toBe("skill 2\n");
  });

  it("leaves a copy it does not know alone, both files and marker", async () => {
    copyByHand("my own\n", "script 1\n");
    expect(await syncCloneAskSkill(skills, sources)).toBe("kept");
    expect(read("SKILL.md")).toBe("my own\n");
    expect(existsSync(installed(CLONE_ASK_MARKER))).toBe(false);
  });

  it("leaves a copy it installed alone once the user has edited it", async () => {
    await syncCloneAskSkill(skills, sources);
    writeFileSync(installed("SKILL.md"), "skill 1, edited\n");
    ship("skill 2\n", "script 2\n");
    expect(await syncCloneAskSkill(skills, sources)).toBe("kept");
    expect([read("SKILL.md"), read("external-ask.mjs")]).toEqual(["skill 1, edited\n", "script 1\n"]);
  });

  it("finishes an update that stopped between the two files", async () => {
    await syncCloneAskSkill(skills, sources);
    ship("skill 2\n", "script 2\n");
    writeFileSync(installed("SKILL.md"), "skill 2\n");
    expect(await syncCloneAskSkill(skills, sources)).toBe("installed");
    expect(read("external-ask.mjs")).toBe("script 2\n");
  });
});

describe("syncCloneAskSkills", () => {
  it("installs the files this package ships, and goes on past a folder that fails", async () => {
    vi.stubEnv("MULMOTERMINAL_NO_SKILL_INSTALL", "");
    vi.spyOn(console, "log").mockImplementation(() => {});
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const blocked = path.join(root, "a-file");
    writeFileSync(blocked, "");
    await syncCloneAskSkills([blocked, skills]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(read("SKILL.md")).toBe(readFileSync(CLONE_ASK_SOURCES.skill(), "utf8").replaceAll("\r\n", "\n"));
  });

  it("does nothing when skill installs are switched off", async () => {
    vi.stubEnv("MULMOTERMINAL_NO_SKILL_INSTALL", "1");
    await syncCloneAskSkills([skills]);
    expect(existsSync(skills)).toBe(false);
  });
});
