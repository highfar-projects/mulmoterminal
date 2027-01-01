// @vitest-environment node
// Fork-only: which listening ports belong to which terminal session.
import { describe, expect, it } from "vitest";
import { parseLsofListeners, parseSsListeners, parseWindowsListeners, sessionOfEnv } from "../../../server/apps/listeners";

describe("sessionOfEnv", () => {
  it("takes the pane's session over the agent's variable", () => {
    expect(sessionOfEnv(["PSMUX_SESSION=mt-abc", "MULMOTERMINAL_SESSION_ID=outer"])).toBe("abc");
  });

  it("falls back to the agent's variable, and to nothing", () => {
    expect(sessionOfEnv(["PSMUX_SESSION=someone-elses", "MULMOTERMINAL_SESSION_ID=abc"])).toBe("abc");
    expect(sessionOfEnv(["PATH=/usr/bin"])).toBeNull();
  });
});

describe("parseWindowsListeners", () => {
  it("keeps the ports that name a session", () => {
    const stdout = JSON.stringify([
      { port: 5173, pid: 1, pane: "mt-abc", agent: null },
      { port: 3000, pid: 2, pane: null, agent: "def" },
      { port: 445, pid: 4, pane: null, agent: null },
    ]);
    expect(parseWindowsListeners(stdout)).toEqual([
      { port: 5173, sessionId: "abc" },
      { port: 3000, sessionId: "def" },
    ]);
  });

  it("says nothing rather than none for output it cannot read", () => {
    expect(parseWindowsListeners("Add-Type : failed")).toBeNull();
  });
});

describe("parseSsListeners", () => {
  it("reads the port of each address shape and every owner", () => {
    const stdout = [
      'LISTEN 0 511 127.0.0.1:5173 0.0.0.0:* users:(("node",pid=12,fd=20))',
      'LISTEN 0 511 [::]:3000 [::]:* users:(("node",pid=13,fd=20),("node",pid=14,fd=20))',
      "LISTEN 0 128 0.0.0.0:22 0.0.0.0:*",
    ].join("\n");
    expect(parseSsListeners(stdout)).toEqual([
      { port: 5173, pid: 12 },
      { port: 3000, pid: 13 },
      { port: 3000, pid: 14 },
    ]);
  });
});

describe("parseLsofListeners", () => {
  it("pairs each socket with the process line above it", () => {
    expect(parseLsofListeners("p12\nf20\nn*:5173\nn[::1]:5174\np13\nf3\nn127.0.0.1:3000\n")).toEqual([
      { port: 5173, pid: 12 },
      { port: 5174, pid: 12 },
      { port: 3000, pid: 13 },
    ]);
  });
});
