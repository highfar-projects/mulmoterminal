import { describe, it, expect, vi } from "vitest";
import { downloadFile, downloadName, fileDownloadUrl } from "../../../src/components/filesDownload";

describe("fileDownloadUrl", () => {
  it("asks the raw route for the file as a save", () => {
    expect(fileDownloadUrl("/proj", "dist/app.zip")).toBe("/api/files/raw?cwd=%2Fproj&path=dist%2Fapp.zip&download=1");
  });

  it("goes through the byte proxy for a file on a remote host", () => {
    const url = fileDownloadUrl("/srv/p", "a.zip", "lx");
    expect(url.startsWith("/remote/lx/bytes/api/files/raw?")).toBe(true);
    expect(url.endsWith("&download=1")).toBe(true);
  });
});

describe("downloadName", () => {
  it("is the path's last segment, either separator", () => {
    expect(downloadName("dist/app.zip")).toBe("app.zip");
    expect(downloadName("dist\\win\\a.exe")).toBe("a.exe");
  });
  it("falls back to a name when the path has none", () => {
    expect(downloadName("")).toBe("download");
  });
});

describe("downloadFile", () => {
  it("starts the save once the server says the file is there, and drops the first body unread", async () => {
    const cancel = vi.fn(async () => undefined);
    const res = { ok: true, status: 200, body: { cancel } } as unknown as Response;
    const save = vi.fn();
    const outcome = await downloadFile("/u", "a.zip", { fetch: async () => res, save });
    expect(outcome).toEqual({ ok: true });
    expect(cancel).toHaveBeenCalled();
    expect(save).toHaveBeenCalledWith("/u", "a.zip");
  });

  it("does not save a refusal, which would land on disk under the file's name", async () => {
    const save = vi.fn();
    const res = new Response(JSON.stringify({ error: "path escapes the serving root" }), { status: 403 });
    const outcome = await downloadFile("/u", "a.zip", { fetch: async () => res, save });
    expect(outcome).toEqual({ ok: false, error: "path escapes the serving root" });
    expect(save).not.toHaveBeenCalled();
  });

  it("names the status when the refusal is not JSON", async () => {
    const res = new Response("bad gateway", { status: 502 });
    expect(await downloadFile("/u", "a.zip", { fetch: async () => res, save: vi.fn() })).toEqual({ ok: false, error: "HTTP 502" });
  });

  it("reports a request that never got an answer", async () => {
    const outcome = await downloadFile("/u", "a.zip", {
      fetch: async () => {
        throw new Error("network down");
      },
      save: vi.fn(),
    });
    expect(outcome).toEqual({ ok: false, error: "network down" });
  });
});
