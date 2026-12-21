import { describe, it, expect } from "vitest";
import { filterPresetChips } from "../../../src/components/presetFilter";
import type { LaunchChip } from "../../../src/components/presets";

const chip = (label: string, path: string, isWorkspace = false): LaunchChip => ({ label, path, isWorkspace });
const chips = [
  chip("workspace", "/home/me/ws", true),
  chip("mulmoterminal", "/home/me/work/mulmoterminal"),
  chip("mulmoclaude", "/home/me/work/mulmoclaude"),
  chip("site", "/home/me/clients/acme/site"),
  chip("site", "D:\\Users\\me\\other\\site"),
];
const labelsPathsOf = (query: string) => filterPresetChips(chips, query).map((c) => c.path);

describe("filterPresetChips", () => {
  it("keeps every chip, in order, for a blank query", () => {
    expect(filterPresetChips(chips, "")).toEqual(chips);
    expect(filterPresetChips(chips, "   ")).toEqual(chips);
  });

  it("matches part of the label, ignoring case", () => {
    expect(labelsPathsOf("MULMO")).toEqual(["/home/me/work/mulmoterminal", "/home/me/work/mulmoclaude"]);
    expect(labelsPathsOf("claude")).toEqual(["/home/me/work/mulmoclaude"]);
  });

  it("matches a parent folder in the path, not only the label", () => {
    expect(labelsPathsOf("acme")).toEqual(["/home/me/clients/acme/site"]);
  });

  it("needs every word, in any order", () => {
    expect(labelsPathsOf("site acme")).toEqual(["/home/me/clients/acme/site"]);
    expect(labelsPathsOf("work terminal")).toEqual(["/home/me/work/mulmoterminal"]);
    expect(labelsPathsOf("work acme")).toEqual([]);
  });

  it("treats \\ and / alike, so one query reaches a Windows path", () => {
    expect(labelsPathsOf("other/site")).toEqual(["D:\\Users\\me\\other\\site"]);
    expect(labelsPathsOf("other\\site")).toEqual(["D:\\Users\\me\\other\\site"]);
  });

  it("narrows the workspace chip like any other", () => {
    expect(labelsPathsOf("workspace")).toEqual(["/home/me/ws"]);
  });
});
