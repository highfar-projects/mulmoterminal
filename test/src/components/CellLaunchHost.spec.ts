// @vitest-environment jsdom
// Fork-only: the in-cell launch form's host picker. A fresh grid's first tile is this form, so the
// WSL host has to be reachable from it as it is from the launch panel.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import CellLaunchHost from "../../../src/components/CellLaunchHost.vue";
import type { RemoteHostSummary } from "../../../common/remoteHosts";

const WSL: RemoteHostSummary = { id: "wsl", label: "WSL", state: "reachable", version: "1.0.0" };

const stubFetch = (hosts: RemoteHostSummary[]) => {
  globalThis.fetch = vi.fn(async (url: string) => {
    if (String(url).includes("/api/remote-hosts")) return { ok: true, json: async () => ({ hosts, rejected: [] }) };
    if (String(url).endsWith("/dirs")) return { ok: true, status: 200, json: async () => ({ cwd: "/home/me", presets: [] }) };
    return { ok: true, json: async () => ({ cwd: "/home/me", sessions: [], isGit: false, worktrees: [] }) };
  }) as unknown as typeof fetch;
};

const mountHost = async () => {
  const w = mount(CellLaunchHost, { slots: { default: '<div data-testid="local-form">local</div>' }, attachTo: document.body });
  await flushPromises();
  return w;
};

beforeEach(() => stubFetch([WSL]));

describe("the in-cell launch form's host picker", () => {
  it("shows nothing extra when no remote host is configured", async () => {
    stubFetch([]);
    const w = await mountHost();
    expect(w.find('[data-testid="remote-host-picker"]').exists()).toBe(false);
    expect(w.find('[data-testid="local-form"]').exists()).toBe(true);
  });

  it("offers this machine and the remote host, starting on this machine", async () => {
    const w = await mountHost();
    expect(w.find('[data-testid="remote-host-picker"]').exists()).toBe(true);
    expect(w.find('[data-testid="local-form"]').exists()).toBe(true);
    expect(w.find('[data-testid="remote-launch"]').exists()).toBe(false);
  });

  it("swaps the local form for the remote one, with no cancel button, and forwards its start", async () => {
    const w = await mountHost();
    await w.find('[data-testid="remote-host-wsl"]').trigger("click");
    await flushPromises();
    expect(w.find('[data-testid="local-form"]').exists()).toBe(false);
    expect(w.find('[data-testid="remote-launch"]').exists()).toBe(true);
    expect(w.find('[data-testid="cell-launch-cancel"]').exists()).toBe(false);
    await w.find('[data-testid="remote-launch"] [data-testid="cell-dir-input"]').setValue("/home/me/proj");
    await w.find('[data-testid="remote-launch"]').trigger("submit");
    const started = w.emitted("start-remote");
    expect(started).toHaveLength(1);
    expect(started?.[0]?.[0]).toMatchObject({ host: "wsl", dir: "/home/me/proj" });
  });
});
