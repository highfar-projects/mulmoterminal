// @vitest-environment node
import { describe, it, expect } from "vitest";
import { outsideContainerIn, type RunningSession } from "../../../server/session/outside-container.js";

const claude = (cwd: string, inDevcontainer?: boolean): RunningSession => ({
  agent: "claude",
  cwd,
  ...(inDevcontainer === undefined ? {} : { inDevcontainer }),
});

describe("outsideContainerIn", () => {
  it("names the Claude sessions on the host in that directory, and which have no cell", () => {
    const running = new Map<string, RunningSession>([
      ["host", claude("/repo/", false)],
      ["unseen", claude("/repo")],
      ["inside", claude("/repo", true)],
      ["elsewhere", claude("/repo/sub")],
      ["codex", { agent: "codex", cwd: "/repo" }],
      ["shell", { agent: "shell", cwd: "/repo" }],
    ]);
    expect(outsideContainerIn("/repo", running, new Set(["unseen"]))).toEqual([
      { id: "host", hasCell: true },
      { id: "unseen", hasCell: false },
    ]);
  });
});
