import { describe, expect, it } from "vitest";
import { unplacedCell } from "../../../src/components/gridTabs";
import { unplacedRowHost } from "../../../common/remoteUnplaced";

describe("a remote unplaced row as a cell (openCell on WSL)", () => {
  it("makes the cell that host's, for an agent and for a shell", () => {
    expect(unplacedCell("s1", "/home/me", "codex", "wsl")).toEqual({ session: "s1", cwd: "/home/me", agent: "codex", remoteHost: "wsl" });
    expect(unplacedCell("s2", "/home/me", "shell", "wsl")).toMatchObject({ session: "s2", remoteHost: "wsl", launcher: { shell: true } });
  });

  it("leaves a local row a local cell", () => {
    expect(unplacedCell("s3", "C:\\repo", "claude")).toEqual({ session: "s3", cwd: "C:\\repo" });
  });

  it("reads the host off a row only when it is a host id", () => {
    expect(unplacedRowHost({ id: "x", host: "wsl" })).toBe("wsl");
    expect(unplacedRowHost({ id: "x" })).toBeNull();
    expect(unplacedRowHost({ id: "x", host: "../etc" })).toBeNull();
  });
});
