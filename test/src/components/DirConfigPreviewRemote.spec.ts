// @vitest-environment jsdom
// Fork-only: a remote directory in Settings → Directory settings is read and saved on its host.
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../../../src/i18n";
import DirConfigPreview from "../../../src/components/DirConfigPreview.vue";
import { saveDirConfigEdit } from "../../../src/components/dirConfigEditApi";
import { dirKeyOf } from "../../../src/composables/dirAddress";

const KEY = dirKeyOf("wsl", "/home/u/shop") ?? "";

afterEach(() => vi.unstubAllGlobals());

const stubFetch = () => {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => ({ ok: url !== "", status: 200, json: async () => ({ exists: true, init }) }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};

describe("directory settings of a remote directory", () => {
  it("shows the host's path and reads it through the gateway, offering no file to open here", async () => {
    const fetchMock = stubFetch();
    const w = mount(DirConfigPreview, { props: { paths: [KEY], focus: KEY }, global: { plugins: [i18n] } });
    await flushPromises();
    expect(w.get('[data-testid="dir-preview-name"]').text()).toBe("shop");
    expect(fetchMock.mock.calls.map(([url]) => url)).toContain("/remote/wsl/api/dir-config-detail?cwd=%2Fhome%2Fu%2Fshop");
    expect(w.find('[data-testid="dir-preview-create"]').exists()).toBe(false);
  });

  it("saves to the host, naming its own path", async () => {
    const fetchMock = stubFetch();
    await saveDirConfigEdit(KEY, { set: { name: "Shop" }, unset: [] });
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe("/remote/wsl/api/dir-config?cwd=%2Fhome%2Fu%2Fshop");
    expect(JSON.parse(String(init?.body))).toMatchObject({ cwd: "/home/u/shop", set: { name: "Shop" } });
  });
});
