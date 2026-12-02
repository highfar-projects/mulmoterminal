// @vitest-environment node
//
// A resume decided against the host's transcripts, run inside a devcontainer that may not have
// them (fork-only): the wrapper resumes when the container has the conversation and starts a new
// one under the same id when it does not. Run through a real `sh` where there is one.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { resumeOrNewPrefix } from "../../../server/config/devcontainer-resume";

describe("resumeOrNewPrefix", () => {
  it("puts sh, its script, the ids and the command's length in front of the command", () => {
    const prefix = resumeOrNewPrefix(["ollama", "launch", "claude"], "old", "new");
    expect(prefix.slice(0, 2)).toEqual(["sh", "-c"]);
    expect(prefix.slice(3)).toEqual(["mulmoterminal-resume-or-new", "old", "new", "3", "ollama", "launch", "claude"]);
  });
});

// Windows has no POSIX sh on PATH for the spawn; the script is pinned on the other two runners.
describe.skipIf(process.platform === "win32")("the script, run by sh", () => {
  let home: string;
  beforeEach(() => {
    home = mkdtempSync(path.join(tmpdir(), "dc-resume-"));
  });
  afterEach(() => rmSync(home, { recursive: true, force: true }));

  // `echo` stands in for claude, so the output is the argv claude would have been given.
  const run = (env: NodeJS.ProcessEnv = {}) => {
    const [file, ...args] = [...resumeOrNewPrefix(["echo", "wrap"], "abc", "sid-1"), "--resume", "abc", "--settings", "s.json", "--add-dir", "a", "b"];
    return spawnSync(file, args, { encoding: "utf8", env: { PATH: process.env.PATH, HOME: home, ...env } });
  };

  it("starts a new conversation under the session id when the container has no transcript", () => {
    const result = run();
    expect(result.stdout.trim()).toBe("wrap --session-id sid-1 --settings s.json --add-dir a b");
    expect(result.stderr).toContain("conversation abc is not in this devcontainer");
  });

  it("resumes as asked when the transcript is there", () => {
    mkdirSync(path.join(home, ".claude", "projects", "-workspaces-repo"), { recursive: true });
    writeFileSync(path.join(home, ".claude", "projects", "-workspaces-repo", "abc.jsonl"), "{}\n");
    expect(run().stdout.trim()).toBe("wrap --resume abc --settings s.json --add-dir a b");
  });

  it("looks in CLAUDE_CONFIG_DIR when it is set", () => {
    const configDir = path.join(home, "elsewhere");
    mkdirSync(path.join(configDir, "projects", "p"), { recursive: true });
    writeFileSync(path.join(configDir, "projects", "p", "abc.jsonl"), "{}\n");
    expect(run({ CLAUDE_CONFIG_DIR: configDir }).stdout.trim()).toBe("wrap --resume abc --settings s.json --add-dir a b");
  });
});
