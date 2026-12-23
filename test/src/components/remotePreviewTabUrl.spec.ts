import { describe, it, expect } from "vitest";
import { remotePreviewTabUrl } from "../../../src/components/filesPreviewSrc";

// Fork-only: a file on a remote host (a WSL peer) opens its Preview in a tab of its own through this
// host's byte proxy. The URL is the local tab's, under /remote/<id>/bytes, and carries only what the
// proxy's rendered and raw routes pass (common/remoteRoutes.ts).
describe("remotePreviewTabUrl", () => {
  it("is the tab's rendered document through the byte proxy, for each kind the proxy renders", () => {
    expect(remotePreviewTabUrl("wsl", "markdown", "/home/u/p", "a.md")).toBe("/remote/wsl/bytes/api/files/browse/md?cwd=%2Fhome%2Fu%2Fp&path=a.md");
    expect(remotePreviewTabUrl("wsl", "table", "/home/u/p", "a.csv")).toBe("/remote/wsl/bytes/api/files/browse/table?cwd=%2Fhome%2Fu%2Fp&path=a.csv");
    expect(remotePreviewTabUrl("wsl", "json", "/home/u/p", "a.json")).toBe("/remote/wsl/bytes/api/files/browse/json?cwd=%2Fhome%2Fu%2Fp&path=a.json");
    expect(remotePreviewTabUrl("wsl", "gatecrasher", "/home/u/p", ".gatecrasher/policy.json")).toBe(
      "/remote/wsl/bytes/api/files/browse/gatecrasher?cwd=%2Fhome%2Fu%2Fp&path=.gatecrasher%2Fpolicy.json",
    );
  });

  it("is the file itself for an SVG, from the proxy's raw route", () => {
    expect(remotePreviewTabUrl("wsl", "svg", "/home/u/p", "a.svg")).toBe("/remote/wsl/bytes/api/files/raw?cwd=%2Fhome%2Fu%2Fp&path=a.svg");
  });

  // The proxy has no route for a page's tab, and passes no `within` for a file outside the root.
  it("is null for an HTML page, a file outside the root, and a pane with no root", () => {
    expect(remotePreviewTabUrl("wsl", "html", "/home/u/p", "a.html")).toBeNull();
    expect(remotePreviewTabUrl("wsl", "markdown", "/home/u/p", "/etc/notes.md")).toBeNull();
    expect(remotePreviewTabUrl("wsl", "markdown", null, "a.md")).toBeNull();
  });

  it("carries no embed, version, theme or token", () => {
    const url = remotePreviewTabUrl("wsl", "markdown", "/home/u/p", "a.md");
    expect([...new URL(url ?? "", "https://x").searchParams.keys()].sort()).toEqual(["cwd", "path"]);
  });
});
