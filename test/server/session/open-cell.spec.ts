// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import {
  cellDirPath,
  OPEN_CELL_KINDS,
  OPEN_CELL_PROMPT_MAX,
  openCellMessage,
  parseOpenCell,
  resolveCellDir,
  routeCellRequest,
  wslUncPath,
  type OpenCellRequest,
} from "../../../server/session/open-cell.js";
import { OPEN_CELL } from "../../../server/infra/tools/open-cell-tool.js";

describe("parseOpenCell", () => {
  it("defaults to an idle claude cell in the caller's directory", () => {
    expect(parseOpenCell({})).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null, host: null, account: null } });
    expect(parseOpenCell(null)).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null, host: null, account: null } });
  });

  it("accepts every agent and shell", () => {
    for (const kind of OPEN_CELL_KINDS) {
      const parsed = parseOpenCell({ agent: kind });
      expect(parsed.ok && parsed.request.kind).toBe(kind);
    }
  });

  it("refuses an agent this host does not run rather than opening claude in its place", () => {
    const parsed = parseOpenCell({ agent: "gemini" });
    expect(parsed.ok).toBe(false);
  });

  it("trims dir and prompt, and reads blank ones as absent", () => {
    expect(parseOpenCell({ dir: "  ~/repo ", prompt: "  fix it " })).toEqual({
      ok: true,
      request: { kind: "claude", dir: "~/repo", prompt: "fix it", host: null, account: null },
    });
    expect(parseOpenCell({ dir: "   ", prompt: "" })).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null, host: null, account: null } });
    expect(parseOpenCell({ dir: 3, prompt: false })).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null, host: null, account: null } });
  });

  it("refuses a prompt for a shell and an over-long prompt", () => {
    expect(parseOpenCell({ agent: "shell", prompt: "ls" }).ok).toBe(false);
    expect(parseOpenCell({ agent: "shell" }).ok).toBe(true);
    expect(parseOpenCell({ prompt: "x".repeat(OPEN_CELL_PROMPT_MAX + 1) }).ok).toBe(false);
  });
});

describe("cellDirPath", () => {
  const base = path.resolve("/work/here");
  const home = path.resolve("/home/me");
  it("is the caller's directory when none is named", () => {
    expect(cellDirPath(null, base, home)).toBe(base);
  });
  it("expands ~ and resolves a relative path from the caller's directory", () => {
    expect(cellDirPath("~", base, home)).toBe(home);
    expect(cellDirPath("~/repo", base, home)).toBe(path.join(home, "repo"));
    expect(cellDirPath("../other", base, home)).toBe(path.resolve(base, "../other"));
  });
  it("keeps an absolute path", () => {
    const abs = path.resolve("/somewhere/else");
    expect(cellDirPath(abs, base, home)).toBe(abs);
  });
});

describe("resolveCellDir", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "open-cell-"));
  writeFileSync(path.join(root, "file.txt"), "x");
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("accepts an existing directory", async () => {
    expect(await resolveCellDir(null, root)).toEqual({ ok: true, cwd: path.resolve(root) });
  });
  it("refuses a missing path and a file", async () => {
    const missing = await resolveCellDir("nope", root);
    expect(missing.ok).toBe(false);
    const file = await resolveCellDir("file.txt", root);
    expect(file).toEqual({ ok: false, message: `openCell: ${path.join(root, "file.txt")} is not a directory.` });
  });
});

describe("openCellMessage", () => {
  it("tells an agent cell apart from a shell, and an idle one from a prompted one", () => {
    expect(openCellMessage("shell", "/d", "id1")).toContain("shell cell");
    expect(openCellMessage("codex", "/d", "id1", false)).toContain("waiting for the user");
    expect(openCellMessage("codex", "/d", "id1", true)).toContain("working on the prompt");
  });
});

describe("the openCell tool definition", () => {
  it("offers exactly the kinds the parser accepts", () => {
    const props = OPEN_CELL.parameters?.properties as Record<string, { enum?: string[] }>;
    expect(props.agent?.enum).toEqual([...OPEN_CELL_KINDS]);
  });
});

describe("routeCellRequest", () => {
  const ask = (dir: string | null, host: string | null = null): OpenCellRequest => ({ kind: "shell", dir, prompt: null, host, account: null });
  const wsl = ["wsl"];

  it("keeps a named host that is configured, and refuses one that is not", () => {
    expect(routeCellRequest(ask("~/x", "wsl"), "win32", wsl)).toEqual({ ok: true, request: ask("~/x", "wsl") });
    expect(routeCellRequest(ask(null, "mac"), "win32", wsl).ok).toBe(false);
    expect(routeCellRequest(ask(null, "wsl"), "win32", []).ok).toBe(false);
  });

  it("reads a WSL UNC path as the Linux path on the wsl host, with either slash", () => {
    expect(routeCellRequest(ask("\\\\wsl$\\Ubuntu\\home\\me\\repo"), "win32", wsl)).toEqual({ ok: true, request: ask("/home/me/repo", "wsl") });
    expect(routeCellRequest(ask("//wsl.localhost/Ubuntu-24.04/home/me"), "win32", wsl)).toEqual({ ok: true, request: ask("/home/me", "wsl") });
    expect(routeCellRequest(ask("\\\\wsl$\\Ubuntu"), "win32", wsl)).toEqual({ ok: true, request: ask("/", "wsl") });
  });

  it("sends a POSIX absolute path to wsl only from a Windows server", () => {
    expect(routeCellRequest(ask("/home/me"), "win32", wsl)).toEqual({ ok: true, request: ask("/home/me", "wsl") });
    expect(routeCellRequest(ask("/home/me"), "linux", wsl)).toEqual({ ok: true, request: ask("/home/me") });
  });

  it("leaves everything else on this machine", () => {
    for (const dir of [null, "C:\\repo", "~/repo", "repo", "//server/share"])
      expect(routeCellRequest(ask(dir), "win32", wsl)).toEqual({ ok: true, request: ask(dir) });
    expect(routeCellRequest(ask("/home/me"), "win32", [])).toEqual({ ok: true, request: ask("/home/me") });
  });

  it("parses host, refusing what cannot be a host id", () => {
    const parsed = parseOpenCell({ host: "wsl" });
    expect(parsed.ok && parsed.request.host).toBe("wsl");
    expect(parseOpenCell({ host: "../x" }).ok).toBe(false);
  });
});

describe("wslUncPath", () => {
  it("is null for a UNC path with no distro, and for other shares", () => {
    expect(wslUncPath("\\\\wsl$\\")).toBeNull();
    expect(wslUncPath("\\\\wsl$\\\\home")).toBeNull();
    expect(wslUncPath("\\\\server\\share")).toBeNull();
    expect(wslUncPath("\\\\WSL.LOCALHOST\\Ubuntu\\home")).toBe("/home");
  });
});
