// Download a file the Files pane shows to the device the app is open on (fork-only).
//
// The file can be on another machine than this browser: in a devcontainer, on a remote host
// reached through the gateway (#3506), or on the desktop while the app is open on a phone. None of
// those can be reached with a file manager, so the bytes come through the raw route as a save.
import { RAW_DOWNLOAD_ON, RAW_DOWNLOAD_PARAM } from "../../common/rawDownload";
import { rawFileSrc } from "./filesPreviewSrc";

/** The raw route's URL for `pathRel`, asked for as a save, through the byte proxy on a remote host. */
export function fileDownloadUrl(cwd: string | null, pathRel: string, host: string | null = null): string {
  const src = rawFileSrc(cwd, pathRel, null, host);
  return `${src}${src.includes("?") ? "&" : "?"}${RAW_DOWNLOAD_PARAM}=${RAW_DOWNLOAD_ON}`;
}

/** The name the save is offered under: the path's last segment. The server's own header names it too. */
export function downloadName(pathRel: string): string {
  const segments = pathRel.split(/[/\\]+/).filter((s) => s !== "");
  return segments.at(-1) ?? "download";
}

export type DownloadOutcome = { ok: true } | { ok: false; error: string };

export interface DownloadDeps {
  fetch: (url: string) => Promise<Response>;
  /** Starts the browser's own save of `url`; separate so a test sees what was asked for. */
  save: (url: string, name: string) => void;
}

/** A link clicked with `download`: the browser streams the file to disk itself, however large. */
export function saveThroughLink(url: string, name: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

/**
 * Ask first, then save. A refused file (outside the root, gone, not a file) answers with JSON, and
 * handed straight to the browser that JSON would be SAVED under the file's name, as if it were the
 * file. So the response is looked at before the save starts, and its body is dropped unread — the
 * save itself is a second request, streamed by the browser rather than held in this page.
 */
export async function downloadFile(
  url: string,
  name: string,
  deps: DownloadDeps = { fetch: (u) => fetch(u), save: saveThroughLink },
): Promise<DownloadOutcome> {
  let res: Response;
  try {
    res = await deps.fetch(url);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  if (!res.ok) return { ok: false, error: await refusalText(res) };
  void res.body?.cancel().catch(() => undefined);
  deps.save(url, name);
  return { ok: true };
}

async function refusalText(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string") return body.error;
  } catch {
    // Not JSON: the status says what there is to say.
  }
  return `HTTP ${res.status}`;
}
