// Fork-only. Whether a port on this machine serves a page, and over which scheme. A listening port that speaks neither
// (a debugger, a database, the multiplexer's own socket) is not an app anyone can open in a browser.
import http from "node:http";
import https from "node:https";
import net from "node:net";

const PROBE_TIMEOUT_MS = 1_500;
const TITLE_READ_BYTES = 64 * 1024;
const TITLE_MAX_CHARS = 60;

export interface Probed {
  scheme: "http" | "https";
  title: string;
}

export function titleOf(html: string): string {
  const found = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "";
  return found.replace(/\s+/g, " ").trim().slice(0, TITLE_MAX_CHARS);
}

function request(scheme: "http" | "https", port: number): Promise<Probed | null> {
  return new Promise((resolve) => {
    const options = { host: "localhost", port, path: "/", timeout: PROBE_TIMEOUT_MS, headers: { accept: "text/html" } };
    // A local app's own certificate is normally self-signed; nothing is sent to it and only its title is read.
    const get = scheme === "http" ? http.get : https.get;
    const req = get({ ...options, ...(scheme === "https" ? { rejectUnauthorized: false } : {}) }, (res) => {
      // No page at the root: a helper an agent started for itself, not an app to open.
      if (res.statusCode === 404) {
        req.destroy(); // `close` answers null
        return;
      }
      let body = "";
      const done = (): void => {
        resolve({ scheme, title: titleOf(body) });
        req.destroy();
      };
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        body += chunk;
        if (body.length >= TITLE_READ_BYTES) done();
      });
      res.on("end", done);
    });
    // A page that never ends (a stream) has still answered, but only the response handler knows it did.
    const deadline = setTimeout(() => req.destroy(), PROBE_TIMEOUT_MS);
    req.on("timeout", () => req.destroy());
    req.on("error", () => resolve(null));
    req.on("close", () => {
      clearTimeout(deadline);
      resolve(null);
    });
  });
}

export const probeApp = async (port: number): Promise<Probed | null> => (await request("http", port)) ?? (await request("https", port));

/** Whether anything accepts a connection there. */
export function isListening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "localhost", port });
    const answer = (listening: boolean): void => {
      socket.destroy();
      resolve(listening);
    };
    socket.setTimeout(PROBE_TIMEOUT_MS, () => answer(false));
    socket.once("connect", () => answer(true));
    socket.once("error", () => answer(false));
  });
}
