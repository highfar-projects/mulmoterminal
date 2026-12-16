// @vitest-environment node
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { cellDirPath, OPEN_CELL_KINDS, OPEN_CELL_PROMPT_MAX, openCellMessage, parseOpenCell, resolveCellDir } from "../../../server/session/open-cell.js";
import { OPEN_CELL } from "../../../server/infra/tools/open-cell-tool.js";

describe("parseOpenCell", () => {
  it("defaults to an idle claude cell in the caller's directory", () => {
    expect(parseOpenCell({})).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null } });
    expect(parseOpenCell(null)).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null } });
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
    expect(parseOpenCell({ dir: "  ~/repo ", prompt: "  fix it " })).toEqual({ ok: true, request: { kind: "claude", dir: "~/repo", prompt: "fix it" } });
    expect(parseOpenCell({ dir: "   ", prompt: "" })).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null } });
    expect(parseOpenCell({ dir: 3, prompt: false })).toEqual({ ok: true, request: { kind: "claude", dir: null, prompt: null } });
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
