// @vitest-environment node
// Fork-only: the apps of a folder's terminals, and publishing only those.
import os from "node:os";
import path from "node:path";
import express from "express";
import { describe, expect, it } from "vitest";
import { mountAppUrlRoutes } from "../../../server/apps/app-url-routes";

const HERE = path.join(os.tmpdir(), "mt-app-here");
const ELSEWHERE = path.join(os.tmpdir(), "mt-app-elsewhere");
const CWDS: Record<string, string> = { a: HERE, b: HERE, c: ELSEWHERE };

async function serve(run: (base: string, published: number[]) => Promise<void>) {
  const published: number[] = [];
  const app = express();
  app.use(express.json());
  mountAppUrlRoutes(app, {
    isAllowedOrigin: () => true,
    listListeners: async () => [
      { port: 5174, sessionId: "b" },
      { port: 5173, sessionId: "a" },
      { port: 5173, sessionId: "a" },
      { port: 9229, sessionId: "a" },
      { port: 8000, sessionId: "c" },
      { port: 34567, sessionId: "a" },
    ],
    listContainers: async () => [{ id: "c1", name: "web", dirs: [HERE], command: [], hostPorts: [5300] }],
    cwdOf: (id) => CWDS[id] ?? null,
    probe: async (port) => (port === 9229 ? null : { scheme: "http", title: `app ${port}` }),
    tailscale: async (args) => ({
      status: 0,
      stdout: args[0] === "status" ? JSON.stringify({ Self: { DNSName: "box.ts.net." } }) : "{}",
      stderr: "",
    }),
    published: {
      publish: async (port) => {
        published.push(port);
        return null;
      },
      sweep: async () => {},
    },
    ownPorts: [34567],
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  try {
    await run(`http://127.0.0.1:${port}`, published);
  } finally {
    server.close();
  }
}

const post = (base: string, port: number) =>
  fetch(`${base}/api/app-urls/publish`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd: HERE, port }) });

describe("app URL routes", () => {
  it("lists every app of every terminal in the folder, over https", async () => {
    await serve(async (base) => {
      const res = await fetch(`${base}/api/app-urls?cwd=${encodeURIComponent(HERE)}`);
      expect(await res.json()).toEqual({
        apps: [
          { port: 5173, title: "app 5173", url: "https://box.ts.net:5173", published: false },
          { port: 5174, title: "app 5174", url: "https://box.ts.net:5174", published: false },
          { port: 5300, title: "app 5300", url: "https://box.ts.net:5300", published: false },
        ],
      });
    });
  });

  it("publishes a port of the folder's terminals and no other", async () => {
    await serve(async (base, published) => {
      expect((await post(base, 8000)).status).toBe(404);
      expect((await post(base, 22)).status).toBe(404);
      expect(await (await post(base, 5173)).json()).toEqual({ url: "https://box.ts.net:5173" });
      expect(published).toEqual([5173]);
    });
  });
});
