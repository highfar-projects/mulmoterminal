// @vitest-environment node
//
// A resume decided against the host's transcripts, run inside a devcontainer that may not have
// them (fork-only): the wrapper resumes when the container has the conversation and starts a new
// one under the same id when it does not. Run through a real `sh` where there is one.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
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

  it("passes an empty id when there is nothing to resume, and unsets what would outrank the token", () => {
    const prefix = resumeOrNewPrefix(["claude"], null, "new", ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"]);
    expect(prefix.slice(0, 7)).toEqual(["env", "-u", "ANTHROPIC_API_KEY", "-u", "ANTHROPIC_AUTH_TOKEN", "sh", "-c"]);
    expect(prefix.slice(8)).toEqual(["mulmoterminal-resume-or-new", "", "new", "1", "claude"]);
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

  it("runs the command untouched when there is nothing to resume", () => {
    const [file, ...args] = [...resumeOrNewPrefix(["echo"], null, "sid-1", ["SECRET"]), "--session-id", "sid-1"];
    const result = spawnSync(file, args, { encoding: "utf8", env: { ...process.env, SECRET: "x" } });
    expect(result.stdout.trim()).toBe("--session-id sid-1");
    expect(result.stderr).toBe("");
  });

  // Read from /proc, which the containers have and macOS does not.
  it.skipIf(process.platform !== "linux")("ends what the session ran before, and nothing else that names its id", async () => {
    const sid = randomUUID();
    const start = (...argv: string[]) => spawn("/bin/sh", ["-c", "while :; do sleep 0.1; done", ...argv], { stdio: "ignore" });
    const previous = start("claude", "--settings", `/x/${sid}.json`);
    const editor = start("vim", `/p/${sid}.jsonl`);
    const ended = new Promise((resolve) => previous.once("exit", (_code, signal) => resolve(signal)));
    try {
      await Promise.all([previous, editor].map((child) => new Promise((resolve) => child.once("spawn", resolve))));
      const [file, ...args] = [...resumeOrNewPrefix(["echo"], null, sid), "--settings", `/x/${sid}.json`];
      // Not spawnSync: the ended process is this one's child, and stays a zombie until it is reaped.
      const next = spawn(file, args, { stdio: "ignore" });
      expect(await new Promise((resolve) => next.once("exit", resolve))).toBe(0);
      expect(await ended).toBe("SIGTERM");
      expect(editor.exitCode ?? editor.signalCode).toBeNull();
    } finally {
      previous.kill("SIGKILL");
      editor.kill("SIGKILL");
    }
  });

  it("looks in CLAUDE_CONFIG_DIR when it is set", () => {
    const configDir = path.join(home, "elsewhere");
    mkdirSync(path.join(configDir, "projects", "p"), { recursive: true });
    writeFileSync(path.join(configDir, "projects", "p", "abc.jsonl"), "{}\n");
    expect(run({ CLAUDE_CONFIG_DIR: configDir }).stdout.trim()).toBe("wrap --resume abc --settings s.json --add-dir a b");
  });
});
