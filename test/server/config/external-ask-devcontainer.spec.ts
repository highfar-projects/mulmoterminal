// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  CLONE_ASK_SKILL_DIR,
  CLONE_ASK_SOURCES,
  EXTERNAL_ASK_SOCKET_ENV,
  EXTERNAL_ASK_TOKEN_ENV,
  SESSION_ID_ENV,
  askAllowedFor,
  devcontainerAskEnv,
  devcontainerAskKit,
  installCloneAskSkill,
} from "../../../server/config/external-ask-devcontainer.js";

// Fork-only: what a devcontainer session is handed so its agent can ask another session. The token
// goes only to a folder the user already let be asked.
const POSIX_PROJECT = "/home/u/workspace/shop";
let home: string;
let drops: string;

const writeSettings = (value: unknown): void => writeFileSync(path.join(home, "external-ask.json"), JSON.stringify(value));
const writeToken = (token: string): void => writeFileSync(path.join(home, "external-ask-token"), `${token}\n`);
const input = (cwd = POSIX_PROJECT) => ({ home, cwd, sessionId: "sess-1", socketPath: "/home/u/.mulmoterminal/hook-sockets/34567.sock" });

beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), "ask-dc-home-"));
  drops = mkdtempSync(path.join(os.tmpdir(), "ask-dc-drops-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(drops, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe.skipIf(process.platform === "win32")("devcontainerAskEnv", () => {
  it("hands the token, the socket and the session's id to a folder in allowDirs", () => {
    writeSettings({ enabled: true, allowDirs: ["/home/u/workspace"] });
    writeToken("abc123");
    expect(devcontainerAskEnv(input())).toEqual({
      [EXTERNAL_ASK_TOKEN_ENV]: "abc123",
      [EXTERNAL_ASK_SOCKET_ENV]: "/home/u/.mulmoterminal/hook-sockets/34567.sock",
      [SESSION_ID_ENV]: "sess-1",
    });
  });

  it("hands nothing to a folder outside allowDirs", () => {
    writeSettings({ enabled: true, allowDirs: ["/home/u/workspace"] });
    writeToken("abc123");
    expect(devcontainerAskEnv(input("/home/u/loom-app/shop"))).toEqual({});
  });

  it("hands nothing while the feature is off, or its settings are missing or broken", () => {
    writeToken("abc123");
    expect(devcontainerAskEnv(input())).toEqual({});
    writeSettings({ enabled: false, allowDirs: ["/home/u/workspace"] });
    expect(devcontainerAskEnv(input())).toEqual({});
    writeFileSync(path.join(home, "external-ask.json"), "{ not json");
    expect(devcontainerAskEnv(input())).toEqual({});
  });

  it("hands nothing before the token is made", () => {
    writeSettings({ enabled: true, allowDirs: ["/home/u/workspace"] });
    expect(askAllowedFor(home, POSIX_PROJECT)).toBe(true);
    expect(devcontainerAskEnv(input())).toEqual({});
  });
});

describe("installCloneAskSkill", () => {
  it("puts the skill and its script where --add-dir makes Claude Code load them", () => {
    expect(installCloneAskSkill(drops)).toBe(true);
    const dir = path.join(drops, CLONE_ASK_SKILL_DIR);
    expect(readFileSync(path.join(dir, "SKILL.md"), "utf8")).toBe(readFileSync(CLONE_ASK_SOURCES.skill(), "utf8"));
    expect(readFileSync(path.join(dir, "external-ask.mjs"), "utf8")).toBe(readFileSync(CLONE_ASK_SOURCES.script(), "utf8"));
  });

  it("replaces an older copy", () => {
    installCloneAskSkill(drops);
    writeFileSync(path.join(drops, CLONE_ASK_SKILL_DIR, "SKILL.md"), "old");
    installCloneAskSkill(drops);
    expect(readFileSync(path.join(drops, CLONE_ASK_SKILL_DIR, "SKILL.md"), "utf8")).not.toBe("old");
  });

  it("reports a failure instead of throwing", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(installCloneAskSkill(drops, { skill: path.join(drops, "missing.md"), script: path.join(drops, "missing.mjs") })).toBe(false);
  });
});

describe.skipIf(process.platform === "win32")("devcontainerAskKit", () => {
  it("installs the skill only for a session that may ask", () => {
    writeSettings({ enabled: true, allowDirs: ["/home/u/workspace"] });
    writeToken("abc123");
    expect(devcontainerAskKit({ ...input("/home/u/elsewhere"), dropsDir: drops, platform: "linux" })).toEqual({});
    expect(existsSync(path.join(drops, CLONE_ASK_SKILL_DIR))).toBe(false);
    expect(devcontainerAskKit({ ...input(), dropsDir: drops, platform: "linux" })[EXTERNAL_ASK_TOKEN_ENV]).toBe("abc123");
    expect(existsSync(path.join(drops, CLONE_ASK_SKILL_DIR, "SKILL.md"))).toBe(true);
  });

  it("hands nothing on a Windows server, which makes no socket", () => {
    writeSettings({ enabled: true, allowDirs: ["/home/u/workspace"] });
    writeToken("abc123");
    expect(devcontainerAskKit({ ...input(), dropsDir: drops, platform: "win32" })).toEqual({});
    expect(existsSync(path.join(drops, CLONE_ASK_SKILL_DIR))).toBe(false);
  });

  it("still hands the env when there is no drops directory", () => {
    writeSettings({ enabled: true, allowDirs: ["/home/u/workspace"] });
    writeToken("abc123");
    expect(devcontainerAskKit({ ...input(), dropsDir: null, platform: "linux" })[EXTERNAL_ASK_TOKEN_ENV]).toBe("abc123");
  });
});
