// @vitest-environment jsdom
// Fork-only: the running apps in the path menu.
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, describe, expect, it, vi } from "vitest";
import { i18n } from "../../../src/i18n";
import CellPathMenu from "../../../src/components/CellPathMenu.vue";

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

describe("CellPathMenu on a remote cell", () => {
  it("offers only the files pane and the host's apps, asked through the gateway", async () => {
    const fetchMock = vi.fn(async (url: string) => ({ ok: url.length > 0, json: async () => ({ apps: APPS }) }));
    vi.stubGlobal("fetch", fetchMock);
    const w = mount(CellPathMenu, {
      props: { cwd: "/home/u/shop", label: "shop", slotKey: "s1", layout: "lead", remoteHost: "wsl" },
      global: { plugins: [i18n] },
    });
    await w.get('[data-testid="cell-dir"]').trigger("click");
    await flushPromises();
    expect(w.findAll('[data-testid="cell-path-item"]')).toHaveLength(1);
    expect(w.find('[data-testid="cell-path-dir-settings"]').exists()).toBe(false);
    expect(w.findAll('[data-testid="cell-path-app"]')).toHaveLength(2);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/remote/wsl/api/app-urls?cwd=%2Fhome%2Fu%2Fshop"]);
  });
});
