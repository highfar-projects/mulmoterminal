import type { DirConfigEdit, DirFormKey } from "../../common/dirConfigForm";
import { isRecord } from "../../common/isRecord";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";
import { dirPostTarget } from "../composables/dirAddress";
import { noteRemoteConfigWrite } from "../composables/useDirConfig";
import { parseDirConfigDetail, type DirConfigDetailView } from "./dirConfigDetail";

// Why a save did not land, in the three ways the form words differently: the file is not JSON the
// form can safely add to (named, so the user knows which one to fix), the server refused the value,
// or the request itself failed.
export type DirConfigSaveFailure = { kind: "unreadable"; file: string } | { kind: "refused"; message: string } | { kind: "failed" };

export type DirConfigSaveResult = { ok: true; detail: DirConfigDetailView } | { ok: false; failure: DirConfigSaveFailure };

const HTTP_UNPROCESSABLE = 422;
const HTTP_BAD_REQUEST = 400;

export const saveDirConfigEdit = (key: string, edit: DirConfigEdit): Promise<DirConfigSaveResult> => send("PUT", "/api/dir-config", key, { ...edit });

/** Move one key to this checkout's own file, or back to the shared one (#2728). */
export const moveDirConfigKey = (dir: string, key: DirFormKey, to: "local" | "shared"): Promise<DirConfigSaveResult> =>
  send("POST", "/api/dir-config/move", dir, { key, to });

async function send(method: "PUT" | "POST", route: string, dir: string, payload: Record<string, unknown>): Promise<DirConfigSaveResult> {
  const target = dirPostTarget(dir, route);
  try {
    const res = await fetchWithTimeout(target.url, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ cwd: target.cwd, ...payload }),
    });
    const body: unknown = await res.json().catch(() => null);
    if (res.ok) {
      noteRemoteConfigWrite(dir);
      return { ok: true, detail: parseDirConfigDetail(body) };
    }
    return { ok: false, failure: failureOf(res.status, body) };
  } catch {
    return { ok: false, failure: { kind: "failed" } };
  }
}

function failureOf(status: number, body: unknown): DirConfigSaveFailure {
  const fields = isRecord(body) ? body : {};
  if (status === HTTP_UNPROCESSABLE && typeof fields.file === "string") return { kind: "unreadable", file: fields.file };
  if (status === HTTP_BAD_REQUEST && typeof fields.error === "string") return { kind: "refused", message: fields.error };
  return { kind: "failed" };
}
