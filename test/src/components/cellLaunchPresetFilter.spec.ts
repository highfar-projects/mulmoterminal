import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import CellLaunchForm from "../../../src/components/CellLaunchForm.vue";
import { PRESET_FILTER_MIN_CHIPS } from "../../../src/components/presetFilter";
import type { AgentPick } from "../../../common/customAgents";

// Fork-only: the box that narrows the launch form's directory chips as each key is typed.

beforeEach(() => {
  globalThis.fetch = vi.fn(async () => ({ ok: true, json: async () => ({}) })) as unknown as typeof fetch;
});

let wrapper: VueWrapper | null = null;
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
});

const preset = (name: string) => ({ label: name, path: `/home/me/work/${name}` });
// With the workspace chip in front, this many presets puts the row at exactly the minimum.
const enough = Array.from({ length: PRESET_FILTER_MIN_CHIPS - 1 }, (_, i) => preset(`proj${i}`));

const mountForm = async (presets: { label: string; path: string }[]) => {
  wrapper = mount(CellLaunchForm, {
    props: { dir: "/repo", agent: "claude" as AgentPick, choice: null, defaultCwd: "/home/me/ws", presets, openSessionIds: [] },
    global: { stubs: { ModelPicker: true } },
    attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
};

const labels = (w: VueWrapper) => w.findAll('[data-testid="cell-chip-main"]').map((b) => b.text());
const filter = (w: VueWrapper) => w.find('[data-testid="cell-chip-filter"]');

describe("the directory chips' filter", () => {
  it("is not shown while the chips are fewer than the minimum", async () => {
    const w = await mountForm(enough.slice(1));
    expect(filter(w).exists()).toBe(false);
    expect(labels(w)).toHaveLength(PRESET_FILTER_MIN_CHIPS - 1);
  });

  it("narrows the chips on each key, with no Enter", async () => {
    const w = await mountForm([...enough, preset("mulmoterminal"), preset("mulmoclaude")]);
    await filter(w).setValue("mulmo");
    expect(labels(w)).toEqual(["mulmoterminal", "mulmoclaude"]);
    await filter(w).setValue("mulmot");
    expect(labels(w)).toEqual(["mulmoterminal"]);
  });

  it("follows the box while an IME composition is still open", async () => {
    const w = await mountForm([...enough, preset("資料整理")]);
    const input = filter(w).element as HTMLInputElement;
    input.dispatchEvent(new CompositionEvent("compositionstart"));
    input.value = "資料";
    input.dispatchEvent(new InputEvent("input", { isComposing: true }));
    await flushPromises();
    expect(labels(w)).toEqual(["資料整理"]);
  });

  it("says so when nothing matches", async () => {
    const w = await mountForm(enough);
    await filter(w).setValue("nothing-like-this");
    expect(labels(w)).toEqual([]);
    expect(w.find('[data-testid="cell-chip-nomatch"]').exists()).toBe(true);
  });

  it("empties the box on Escape without letting the panel close, and lets an empty box's Escape through", async () => {
    const w = await mountForm(enough);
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
});
