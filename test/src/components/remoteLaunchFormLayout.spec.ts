// @vitest-environment jsdom
// Fork-only: the remote launch form (a WSL peer, a remote host) laid out as the local form is, and
// closable from the launch panel as the local form is.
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

describe("the remote launch form's layout", () => {
  it("orders filter, chips, agents, then the directory, as the local form does", async () => {
    const w = await mountForm();
    const root = w.find('[data-testid="remote-launch"]').element;
    const at = (selector: string): number => {
      const el = root.querySelector(selector);
      if (!el) throw new Error(`missing ${selector}`);
      return [...root.querySelectorAll("*")].indexOf(el);
    };
    const order = [
      '[data-testid="remote-dir-filter"]',
      '[data-testid="remote-dir-chip"]',
      '[data-testid="remote-agent-claude"]',
      '[data-testid="cell-dir-input"]',
      '[data-testid="remote-start"]',
    ].map(at);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe("the remote launch form's close button", () => {
  // The launch panel passes no `cancellable`. Vue reads an absent boolean prop as false, which is how
  // the button went missing whenever a remote host was picked.
  it("is shown when nothing says otherwise, as in the launch panel, and closes", async () => {
    const w = await mountForm();
    const cancel = w.find('[data-testid="cell-launch-cancel"]');
    expect(cancel.exists()).toBe(true);
    await cancel.trigger("click");
    expect(w.emitted("close")).toHaveLength(1);
  });

  it("is absent in a cell's own form, which has no panel to close", async () => {
    const w = await mountForm({ cancellable: false });
    expect(w.find('[data-testid="cell-launch-cancel"]').exists()).toBe(false);
  });
});
