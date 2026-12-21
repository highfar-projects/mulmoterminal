// @vitest-environment jsdom
// Fork-only: the remote launch form (a WSL peer, a remote host) narrows its directory chips as the
// local form does (#4189). The two forms are separate components, so the local one's box never
// reached this one.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import RemoteLaunchForm from "../../../src/components/RemoteLaunchForm.vue";
import { PRESET_FILTER_MIN_CHIPS } from "../../../src/components/presetFilter";
import type { RemoteHostSummary } from "../../../common/remoteHosts";

const HOST: RemoteHostSummary = { id: "wsl", label: "WSL", state: "reachable", version: "1.0.0" };
const preset = (name: string) => ({ label: name, path: `/home/u/work/${name}` });

let presets: { label: string; path: string }[] = [];
beforeEach(() => {
  presets = [];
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

// The workspace chip counts, as it does in the local form: this many presets is exactly the minimum.
const enough = () => Array.from({ length: PRESET_FILTER_MIN_CHIPS - 1 }, (_, i) => preset(`proj${i}`));

const mountForm = async (list: { label: string; path: string }[]) => {
  presets = list;
  wrapper = mount(RemoteLaunchForm, { props: { host: HOST }, attachTo: document.body });
  await flushPromises();
  return wrapper;
};
const labels = (w: VueWrapper) => w.findAll('[data-testid="remote-dir-chip"]').map((c) => c.text());
const filter = (w: VueWrapper) => w.find('[data-testid="remote-dir-filter"]');

describe("the remote launch form's chip filter", () => {
  it("is not shown while the chips are fewer than the minimum", async () => {
    const w = await mountForm(enough().slice(1));
    expect(filter(w).exists()).toBe(false);
    expect(labels(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS - 1);
  });

  it("narrows the chips on each key, by name or path, with no Enter", async () => {
    const w = await mountForm([...enough(), preset("mulmoterminal"), preset("mulmoclaude")]);
    expect(filter(w).exists()).toBe(true);
    await filter(w).setValue("mulmo");
    expect(labels(w)).toEqual(["mulmoterminal", "mulmoclaude"]);
    await filter(w).setValue("work claude");
    expect(labels(w)).toEqual(["mulmoclaude"]);
  });

  it("follows the box while an IME composition is still open", async () => {
    const w = await mountForm([...enough(), preset("資料整理")]);
    const input = filter(w).element as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent("compositionstart"));
    input.value = "資料";
    input.dispatchEvent(new InputEvent("input", { isComposing: true }));
    await flushPromises();
    expect(labels(w)).toEqual(["資料整理"]);
  });

  it("says so when nothing matches", async () => {
    const w = await mountForm(enough());
    await filter(w).setValue("nothing-like-this");
    expect(labels(w)).toEqual([]);
    expect(w.find('[data-testid="remote-dir-nomatch"]').exists()).toBe(true);
  });

  it("does not start a session on Enter in the box, which sits inside the form", async () => {
    const w = await mountForm(enough());
    await filter(w).setValue("proj1");
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    filter(w).element.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(w.emitted("start")).toBeUndefined();
  });

  it("lets an IME's confirming Enter through", async () => {
    const w = await mountForm(enough());
    const enter = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true });
    filter(w).element.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
  });

  it("empties the box on Escape without letting the panel close, and lets an empty box's Escape through", async () => {
    const w = await mountForm(enough());
    const reached = vi.fn();
    window.addEventListener("keydown", reached);
    try {
      await filter(w).setValue("proj1");
      expect(labels(w)).toEqual(["proj1"]);
      await filter(w).trigger("keydown", { key: "Escape" });
      expect((filter(w).element as HTMLInputElement).value).toBe("");
      expect(labels(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS);
      expect(reached).not.toHaveBeenCalled();
      await filter(w).trigger("keydown", { key: "Escape" });
      expect(reached).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("keydown", reached);
    }
  });

  it("still fills the directory field from a narrowed chip", async () => {
    const w = await mountForm([...enough(), preset("mulmoterminal")]);
    await filter(w).setValue("mulmot");
    await w.find('[data-testid="remote-dir-chip"]').trigger("click");
    expect((w.find('[data-testid="cell-dir-input"]').element as HTMLInputElement).value).toBe("/home/u/work/mulmoterminal");
  });
});
