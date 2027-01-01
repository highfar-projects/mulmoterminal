// @vitest-environment node
// Fork-only: publishing a local app with `tailscale serve`, and removing only what this server published.
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPublishedApps, serveStateOf, tailnetAddressOf } from "../../../server/apps/tailnet";

const STATUS = JSON.stringify({ Self: { DNSName: "box.tail0.ts.net." } });
const serveJson = (web: Record<string, string>): string =>
  JSON.stringify({
    TCP: { "2222": { TCPForward: "localhost:2222" }, ...Object.fromEntries(Object.keys(web).map((port) => [port, { HTTPS: true }])) },
    Web: Object.fromEntries(Object.entries(web).map(([port, proxy]) => [`box.tail0.ts.net:${port}`, { Handlers: { "/": { Proxy: proxy } } }])),
  });

describe("tailnetAddressOf", () => {
  const state = serveStateOf(STATUS, serveJson({ "443": "http://127.0.0.1:34568", "5000": "http://127.0.0.1:9" }));
  if (!state) throw new Error("no state");

  it("names the URL an app will have before it is published", () => {
    expect(tailnetAddressOf(state, 5173)).toEqual({ url: "https://box.tail0.ts.net:5173", published: false });
  });

  it("uses the setting that already serves the port", () => {
    expect(tailnetAddressOf(state, 34568)).toEqual({ url: "https://box.tail0.ts.net", published: true });
  });

  it("offers nothing when the port is taken by another setting", () => {
    expect(tailnetAddressOf(state, 5000).url).toBeNull();
    expect(tailnetAddressOf(state, 2222).url).toBeNull();
  });
});

describe("createPublishedApps", () => {
  let dir = "";
  let file = "";
  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "mt-apps-"));
    file = path.join(dir, "tailnet-apps.json");
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  const fakeTailscale = (web: Record<string, string>) => {
    const calls: string[][] = [];
    const run = async (args: string[]) => {
      calls.push(args);
      const answer = (): string => {
        if (args[0] === "status") return STATUS;
        return args[1] === "status" ? serveJson(web) : "";
      };
      const stdout = answer();
      return { status: 0, stdout, stderr: "" };
    };
    return { calls, run };
  };
  const removals = (calls: string[][]) => calls.filter((args) => args.at(-1) === "off");

  it("removes a stopped app after two misses, and nothing it did not record", async () => {
    const { calls, run } = fakeTailscale({ "443": "http://127.0.0.1:34568", "5173": "http://localhost:5173" });
    const apps = createPublishedApps({ file, run, isListening: async () => false });
    expect(await apps.publish(5173, "http://localhost:5173")).toBeNull();
    await apps.sweep();
    expect(removals(calls)).toEqual([]);
    await apps.sweep();
    expect(removals(calls)).toEqual([["serve", "--https=5173", "off"]]);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual([]);
  });

  it("leaves the port alone when someone else has since taken it", async () => {
    await writeFile(file, JSON.stringify([{ port: 5173, target: "http://localhost:5173" }]));
    const { calls, run } = fakeTailscale({ "5173": "http://127.0.0.1:9999" });
    const apps = createPublishedApps({ file, run, isListening: async () => false });
    await apps.sweep();
    await apps.sweep();
    expect(removals(calls)).toEqual([]);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual([]);
  });

  it("forgets a publish that failed, with the reason", async () => {
    const apps = createPublishedApps({ file, run: async () => ({ status: 1, stdout: "", stderr: "not enabled\n" }), isListening: async () => true });
    expect(await apps.publish(5173, "http://localhost:5173")).toBe("not enabled");
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual([]);
  });
});
