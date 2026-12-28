// @vitest-environment jsdom
// Fork-only: completion in the remote launch form's directory field, asked of the host.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises, type VueWrapper } from "@vue/test-utils";
import RemoteDirInput from "../../../src/components/RemoteDirInput.vue";
import { remoteCompletionQuery, remoteDirOf } from "../../../src/components/remoteLaunch";
import { DIR_SUGGEST_IDLE_MS } from "../../../src/composables/useDirSuggest";

let asked: string[] = [];
let wrapper: VueWrapper | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
  globalThis.fetch = vi.fn(async (url: string) => {
    asked.push(String(url));
    return { ok: true, json: async () => ({ exists: false, suggestions: ["/home/u/ws/apps", "/home/u/ws/archive"] }) };
  }) as unknown as typeof fetch;
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = null;
  vi.useRealTimers();
});

async function typeInto(value: string) {
  wrapper = mount(RemoteDirInput, {
    props: {
      modelValue: "",
      host: "wsl",
      workspace: "/home/u/ws",
      placeholder: "",
      "onUpdate:modelValue": (v: string) => void wrapper?.setProps({ modelValue: v }),
    },
    attachTo: document.body,
  });
  const input = wrapper.get("input");
  await input.trigger("focus");
  await input.setValue(value);
  await vi.advanceTimersByTimeAsync(DIR_SUGGEST_IDLE_MS);
  await flushPromises();
  return { w: wrapper, input };
}

describe("the remote directory field's completion", () => {
  it("asks the host, completing a bare name inside its workspace", async () => {
    const { w } = await typeInto("a");
    expect(asked).toEqual([`/remote/wsl/api/dir-suggest?path=${encodeURIComponent("/home/u/ws/a")}`]);
    expect(w.findAll('[data-testid="remote-dir-suggestion"]').map((li) => li.text())).toEqual(["apps/", "archive/"]);
  });

  it("fills the field with the row Tab takes, and asks for the level below", async () => {
    const { input } = await typeInto("/home/u/ws/a");
    await input.trigger("keydown", { key: "Tab" });
    await flushPromises();
    expect((input.element as HTMLInputElement).value).toBe("/home/u/ws/apps/");
    expect(asked.at(-1)).toContain(encodeURIComponent("/home/u/ws/apps/"));
  });

  it("leaves Enter to the form until a row is highlighted", async () => {
    const { input } = await typeInto("a");
    const plain = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    input.element.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    await input.trigger("keydown", { key: "ArrowDown" });
    const onRow = new KeyboardEvent("keydown", { key: "Enter", cancelable: true });
    input.element.dispatchEvent(onRow);
    expect(onRow.defaultPrevented).toBe(true);
  });
});

describe("the remote directory's spelling", () => {
  it("drops a trailing slash, which the gateway refuses, but keeps the root", () => {
    expect(remoteDirOf("/home/u/apps/")).toBe("/home/u/apps");
    expect(remoteDirOf("/")).toBe("/");
  });

  it("asks nothing about ~ or about a bare name with no workspace to put it in", () => {
    expect(remoteCompletionQuery("~/a", "/home/u/ws")).toBe("");
    expect(remoteCompletionQuery("a", null)).toBe("");
  });
});
