// @vitest-environment jsdom
// Fork-only: the running apps in the path menu.
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../../../src/i18n";
import CellPathMenu from "../../../src/components/CellPathMenu.vue";
import { requestedSettingsDir } from "../../../src/composables/settingsOpener";
import { dirKeyOf } from "../../../src/composables/dirAddress";

const APPS = [
  { port: 5173, title: "Front", url: "https://box.ts.net:5173", published: true },
  { port: 5174, title: "", url: "https://box.ts.net:5174", published: false },
];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function openMenu() {
  const bodyFor = (url: string) => {
    if (url.startsWith("/api/app-urls/publish")) return { url: APPS[1]?.url };
    return url.startsWith("/api/app-urls") ? { apps: APPS } : { forge: null };
  };
  const fetchMock = vi.fn(async (url: string) => ({ ok: true, json: async () => bodyFor(url) }));
  vi.stubGlobal("fetch", fetchMock);
  const w = mount(CellPathMenu, {
    props: { cwd: "/work/apps", label: "apps", slotKey: "s1", layout: "lead" },
    global: { plugins: [i18n] },
  });
  await w.get('[data-testid="cell-dir"]').trigger("click");
  await flushPromises();
  return { w, fetchMock };
}

describe("CellPathMenu running apps", () => {
  it("lists every app and opens a published one", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { w } = await openMenu();
    const rows = w.findAll('[data-testid="cell-path-app"]');
    expect(rows).toHaveLength(2);
    expect(rows[1]?.text()).toContain("App on port 5174");
    await rows[0]?.trigger("click");
    expect(open).toHaveBeenCalledWith("https://box.ts.net:5173", "_blank", "noopener,noreferrer");
  });

  it("publishes an app before opening it", async () => {
    const tab = { opener: window, location: { href: "" }, close: vi.fn() };
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const { w, fetchMock } = await openMenu();
    await w.findAll('[data-testid="cell-path-app"]')[1]?.trigger("click");
    await flushPromises();
    expect(fetchMock.mock.calls.some(([url]) => url.startsWith("/api/app-urls/publish"))).toBe(true);
    expect(tab.location.href).toBe("https://box.ts.net:5174");
  });
});

async function openRemoteMenu(remoteHost: string) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => ({
    ok: true,
    json: async () => (url.includes("/api/app-urls") ? { apps: APPS } : { forge: null, asked: init?.body }),
  }));
  vi.stubGlobal("fetch", fetchMock);
  const w = mount(CellPathMenu, {
    props: { cwd: "/home/u/shop", label: "shop", slotKey: "s1", layout: "lead", remoteHost },
    global: { plugins: [i18n] },
  });
  await w.get('[data-testid="cell-dir"]').trigger("click");
  await flushPromises();
  return { w, fetchMock };
}

const labels = (w: Awaited<ReturnType<typeof openRemoteMenu>>["w"]) => w.findAll('[data-testid="cell-path-item"]').map((item) => item.text());

describe("CellPathMenu on a remote cell", () => {
  it("offers a WSL cell what a local one has, asking its host through the gateway", async () => {
    const { w, fetchMock } = await openRemoteMenu("wsl");
    expect(labels(w)).toHaveLength(4);
    expect(w.find('[data-testid="cell-path-dir-settings"]').exists()).toBe(true);
    expect(w.findAll('[data-testid="cell-path-app"]')).toHaveLength(2);
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
    for (const [url] of fetchMock.mock.calls) expect(url).toMatch(/^\/remote\/wsl\/api\/[a-z-]+\?cwd=%2Fhome%2Fu%2Fshop$/);
  });

  it("reveals the folder on the WSL host", async () => {
    const { w, fetchMock } = await openRemoteMenu("wsl");
    await w.findAll('[data-testid="cell-path-item"]')[1]?.trigger("click");
    const call = fetchMock.mock.calls.find(([url]) => url.startsWith("/remote/wsl/api/open-dir"));
    expect(call?.[1]?.body).toBe(JSON.stringify({ path: "/home/u/shop" }));
  });

  it("opens no window on another machine", async () => {
    const { w } = await openRemoteMenu("lx");
    expect(labels(w)).toHaveLength(2);
    expect(w.find('[data-testid="cell-path-dir-settings"]').exists()).toBe(true);
  });

  it("asks the directory settings for the host's directory", async () => {
    const { w } = await openRemoteMenu("wsl");
    await w.get('[data-testid="cell-path-dir-settings"]').trigger("click");
    expect(requestedSettingsDir.value).toBe(dirKeyOf("wsl", "/home/u/shop"));
    requestedSettingsDir.value = null;
  });
});
