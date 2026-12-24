// @vitest-environment node
//
// A claude a devcontainer session's processes start runs on the session's credential (fork-only):
// Claude Code does not pass CLAUDE_CODE_OAUTH_TOKEN on, so a `claude` of ours reads it from the
// session's settings file.
import { describe, it, expect, afterAll, beforeAll } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { CLAUDE_SETTINGS_ENV, claudeShimEnv, claudeShimPrefix, ensureClaudeShim } from "../../../server/config/devcontainer-claude-shim";

const root = mkdtempSync(path.join(os.tmpdir(), "mt-claude-shim-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const posix = process.platform !== "win32";

describe("ensureClaudeShim", () => {
  it.runIf(posix)("writes an executable claude under bin and answers that directory", () => {
    const dir = path.join(root, "settings-a");
    const bin = ensureClaudeShim(dir);
    expect(bin).toBe(path.join(dir, "bin"));
    const file = path.join(dir, "bin", "claude");
    expect(readFileSync(file, "utf8")).toMatch(/^#!\/bin\/sh\n/);
    expect(statSync(file).mode & 0o777).toBe(0o700);
  });

  it("writes nothing on a Windows server, or without a settings directory", () => {
    expect(ensureClaudeShim(path.join(root, "settings-w"), "win32")).toBeNull();
    expect(ensureClaudeShim(null, "linux")).toBeNull();
  });
});

describe("claudeShimPrefix and claudeShimEnv", () => {
  it("puts the directory first on PATH through an sh that execs the command", () => {
    expect(claudeShimPrefix("/h/.mulmoterminal/settings/bin")).toEqual([
      "sh",
      "-c",
      'PATH="$1:$PATH"; export PATH; shift; exec "$@"',
      "mulmoterminal-claude-path",
      "/h/.mulmoterminal/settings/bin",
    ]);
    expect(claudeShimPrefix(null)).toEqual([]);
  });

  it("names the settings file, except on a Windows server", () => {
    expect(claudeShimEnv("/h/s/x.json", "linux")).toEqual({ [CLAUDE_SETTINGS_ENV]: "/h/s/x.json" });
    expect(claudeShimEnv("/h/s/x.json", "win32")).toEqual({});
  });
});

describe.runIf(posix)("the claude it writes", () => {
  // A real claude past the shim on PATH that reports what it was started with.
  const realDir = path.join(root, "real");
  const settings = path.join(root, "settings-b", "s.json");
  let bin = "";
  beforeAll(() => {
    mkdirSync(realDir, { recursive: true });
    writeFileSync(path.join(realDir, "claude"), '#!/bin/sh\necho "token=${CLAUDE_CODE_OAUTH_TOKEN:-none} args=$*"\n', { mode: 0o755 });
    bin = ensureClaudeShim(path.join(root, "settings-b")) ?? "";
    writeFileSync(settings, JSON.stringify({ hooks: {}, env: { MULMOTERMINAL_X: "1", CLAUDE_CODE_OAUTH_TOKEN: "sk-ant-oat01-abc_DEF-9" } }));
  });

  const run = (env: Record<string, string>): string =>
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the PATH under test is the point: the shim must be found on it ahead of a claude past it
    spawnSync("sh", ["-c", 'PATH="$1:$PATH"; export PATH; shift; exec claude -p "hi there"', "t", bin], {
      encoding: "utf8",
      env: { PATH: `${realDir}:/usr/bin:/bin`, ...env },
    }).stdout.trim();

  it("starts the real claude on the token in the settings file", () => {
    expect(run({ [CLAUDE_SETTINGS_ENV]: settings })).toBe("token=sk-ant-oat01-abc_DEF-9 args=-p hi there");
  });

  it("leaves a claude given a token of its own alone", () => {
    expect(run({ [CLAUDE_SETTINGS_ENV]: settings, CLAUDE_CODE_OAUTH_TOKEN: "mine" })).toBe("token=mine args=-p hi there");
  });

  it("starts it without a token when the settings file is gone or names none", () => {
    expect(run({ [CLAUDE_SETTINGS_ENV]: path.join(root, "missing.json") })).toBe("token=none args=-p hi there");
    const none = path.join(root, "settings-b", "none.json");
    writeFileSync(none, JSON.stringify({ env: { MULMOTERMINAL_X: "1" } }));
    expect(run({ [CLAUDE_SETTINGS_ENV]: none })).toBe("token=none args=-p hi there");
  });
});
