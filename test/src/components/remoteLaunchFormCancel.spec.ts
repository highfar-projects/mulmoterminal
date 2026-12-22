// @vitest-environment jsdom
// Fork-only: the remote launch form is also a cell's own form (CellLaunchHost), which has no panel to
// close and so passes `cancellable: false`. In the launch panel nothing is passed, and the button
// must stay: Vue reads an absent boolean prop as false, which is how it once went missing there.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import RemoteLaunchForm from "../../../src/components/RemoteLaunchForm.vue";
import { PRESET_FILTER_MIN_CHIPS } from "../../../src/components/presetFilter";
import type { RemoteHostSummary } from "../../../common/remoteHosts";

const HOST: RemoteHostSummary = { id: "wsl", label: "WSL", state: "reachable", version: "1.0.0" };
const presets = Array.from({ length: PRESET_FILTER_MIN_CHIPS }, (_, i) => ({ label: `proj${i}`, path: `/home/u/work/proj${i}` }));

beforeEach(() => {
  globalThis.fetch = vi.fn(async (url: string) => {
    if (String(url).endsWith("/dirs")) return { ok: true, status: 200, json: async () => ({ cwd: "/home/u/ws", presets }) };
    if (String(url).includes("/api/worktrees")) return { ok: true, json: async () => ({ isGit: false, worktrees: [] }) };
    return { ok: true, json: async () => ({ cwd: "/home/u/ws", sessions: [] }) };
  }) as unknown as typeof fetch;
});

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const mountForm = async (props: Record<string, unknown> = {}) => {
  wrapper = mount(RemoteLaunchForm, { props: { host: HOST, ...props }, attachTo: document.body });
  await flushPromises();
  return wrapper;
};

describe("the remote launch form's close button", () => {
  it("is shown when nothing says otherwise, as in the launch panel, and closes", async () => {
    const w = await mountForm();
    const cancel = w.find('[data-testid="cell-launch-cancel"]');
    expect(cancel.exists()).toBe(true);
    await cancel.trigger("click");
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("is absent in a cell's own form, whose filter row then needs no room for it", async () => {
    const w = await mountForm({ cancellable: false });
    expect(w.find('[data-testid="cell-launch-cancel"]').exists()).toBe(false);
    expect(w.get('[data-testid="remote-chip-filter-row"]').classes()).not.toContain("pr-8");
  });
});
