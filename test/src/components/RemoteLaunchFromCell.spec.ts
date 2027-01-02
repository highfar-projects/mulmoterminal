// @vitest-environment jsdom
// Fork-only: the remote launch form opened from a cell, with its directory already filled in.
import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { i18n } from "../../../src/i18n";
import RemoteLaunchForm from "../../../src/components/RemoteLaunchForm.vue";

const REPO = "/home/u/repo";
const TREE = "/home/u/repo-wt/one";

afterEach(() => vi.unstubAllGlobals());

async function openForm() {
  const writes: { url: string; body: unknown }[] = [];
  const bodyFor = (url: string): unknown => {
    if (url.includes("/dirs")) return { cwd: "/home/u/ws", presets: [] };
    if (url.includes("/api/worktrees?")) return { isGit: true, base: "main", worktrees: [{ path: TREE, branch: "agent/one", task: "one", dirty: false }] };
    // The repository has one group on; the worktree has none.
    if (url.includes("/api/gui-mcp-groups?")) return { groups: url.includes("repo-wt") ? [] : ["data"] };
    return { ok: true, sessions: [] };
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") writes.push({ url, body: JSON.parse(String(init.body)) });
      return { ok: true, status: 200, json: async () => bodyFor(url) };
    }),
  );
  const host = { id: "wsl", label: "WSL", state: "reachable" as const, version: "1.0.0" };
  const w = mount(RemoteLaunchForm, { props: { host, initialDir: REPO }, global: { plugins: [i18n] } });
  await flushPromises();
  return { w, writes };
}

describe("the remote launch form opened from a cell", () => {
  it("shows the directory's worktrees and GUI tool switches without anything being typed", async () => {
    const { w } = await openForm();
    expect(w.find('[data-testid="remote-worktrees"]').exists()).toBe(true);
    expect((w.get('[data-testid="cell-mcp-toggle-data"]').element as HTMLInputElement).checked).toBe(true);
    expect((w.get('[data-testid="cell-mcp-toggle-media"]').element as HTMLInputElement).checked).toBe(false);
  });

  it("writes a switch on the host", async () => {
    const { w, writes } = await openForm();
    await w.get('[data-testid="cell-mcp-toggle-media"]').setValue(true);
    await flushPromises();
    expect(writes).toEqual([{ url: "/remote/wsl/api/gui-mcp-groups?cwd=%2Fhome%2Fu%2Frepo", body: { cwd: REPO, group: "media", enabled: true } }]);
  });

  it("copies the switches into a worktree before starting in it", async () => {
    const { w, writes } = await openForm();
    await w.get('[data-testid="remote-wt-row"]').trigger("click");
    await flushPromises();
    expect(writes).toEqual([{ url: "/remote/wsl/api/gui-mcp-groups?cwd=%2Fhome%2Fu%2Frepo-wt%2Fone", body: { cwd: TREE, group: "data", enabled: true } }]);
    expect(w.emitted("start")?.[0]?.[0]).toEqual({ host: "wsl", dir: TREE, agent: "claude" });
  });
});
