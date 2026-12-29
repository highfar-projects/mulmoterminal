// A remote host's session the sweep finds gets one cell, however often it is found before that cell attaches.
import { describe, it, expect, vi } from "vitest";
import { ref } from "vue";
import { useStartedChats } from "../../../src/composables/useStartedChats";
import type { GridState } from "../../../src/components/gridTabs";

const ID = "11111111-1111-4111-8111-111111111111";

describe("placeAll with a remote host's row", () => {
  it("places it on its host once", () => {
    const state = ref<GridState>({ cells: [], expanded: null, page: 0, nextUid: 1, sortMode: "manual", arrangement: "grid" });
    const jumps = { jumpToTerminal: vi.fn(), goingTo: vi.fn() };
    const { placeAll } = useStartedChats(state, () => [], jumps, ref(null), ref(true), vi.fn());
    const rows = [{ id: ID, host: "wsl", agent: "claude", cwd: "/home/me/repo", reveal: true }];
    expect(placeAll(rows, new Set(), "D:/work")).toBe("shown");
    expect(placeAll(rows, new Set(), "D:/work")).toBeNull();
    const placed = state.value.cells.filter((cell) => cell.session === ID);
    expect(placed).toHaveLength(1);
    expect(placed[0]).toMatchObject({ remoteHost: "wsl", cwd: "/home/me/repo" });
  });
});
