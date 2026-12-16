// The Claude subscription an openCell request names (`account`), read against token rotation
// (common/tokenRotation.ts). The pick only decides where the session STARTS: it is handed to the spawn
// as a pick from the cell's account mark (#2950), so the end-of-turn move off a subscription near its
// limit applies to it exactly as to any other rotated session.
//
// Refused rather than ignored when it names nothing: the user asked for that subscription, and a cell
// silently started on another is the surprise this parameter exists to prevent.
import { DEFAULT_LOGIN_ID, DEFAULT_LOGIN_SHORT_LABEL, rotationLoginLabel, type TokenRotation } from "../../common/tokenRotation.js";

/** What the caller may write for the `/login` credential. */
const LOGIN_NAMES = [DEFAULT_LOGIN_ID, DEFAULT_LOGIN_SHORT_LABEL, "login", "default"];

export type CellAccount = { ok: true; tokenId: string | null; label: string | null } | { ok: false; message: string };

const NONE: CellAccount = { ok: true, tokenId: null, label: null };

/** The rotation token `account` names — by id, label or e-mail, case aside — or why there is none. */
export function resolveCellAccount(account: string | null, rotation: TokenRotation): CellAccount {
  if (account === null) return NONE;
  if (!rotation.enabled) return { ok: false, message: "openCell: `account` needs token rotation, which is off in Settings." };
  const wanted = account.toLowerCase();
  if (LOGIN_NAMES.includes(wanted)) {
    if (!rotation.includeDefaultLogin) return { ok: false, message: "openCell: the /login account does not take part in token rotation." };
    return { ok: true, tokenId: DEFAULT_LOGIN_ID, label: rotationLoginLabel(rotation, DEFAULT_LOGIN_ID) };
  }
  const token = rotation.tokens.find((candidate) => [candidate.id, candidate.label, candidate.email].some((name) => name?.toLowerCase() === wanted));
  if (token) return { ok: true, tokenId: token.id, label: rotationLoginLabel(rotation, token.id) };
  const known = rotation.tokens.map((candidate) => candidate.id);
  if (rotation.includeDefaultLogin) known.push(DEFAULT_LOGIN_SHORT_LABEL);
  return { ok: false, message: `openCell: no account named ${account} in token rotation (${known.join(", ") || "none configured"}).` };
}
