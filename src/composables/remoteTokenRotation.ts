// The subscriptions a remote cell's session may move to (fork-only), as the cell's HOST offers them.
//
// They are that machine's config, not this one's: its ids name token files there, and only that server
// holds the session. Asked again whenever the session is put on another subscription, so a config
// edited since is read at the next start.
import { computed, ref, watch, type ComputedRef, type Ref } from "vue";
import { ROTATION_TOKENS_MAX, TOKEN_ROTATION_OFF, isRotationTokenId, type RotationToken, type TokenRotation } from "../../common/tokenRotation";
import { isRecord } from "../../common/isRecord";
import { isRemoteHost, sessionWritePath } from "../components/remoteCell";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout } from "../utils/fetchWithTimeout";

const offeredToken = (row: unknown): RotationToken[] => {
  if (!isRecord(row) || !isRotationTokenId(row.id) || typeof row.label !== "string") return [];
  const token = { id: row.id, label: row.label };
  return [typeof row.email === "string" ? { ...token, email: row.email } : token];
};

/** GET /api/session/:id/switch-token on `host`, or rotation off for a host that does not answer it
 *  (an older version included): the mark then names the subscription and offers no move. */
export async function tokenRotationOnHost(sessionId: string, host: string): Promise<TokenRotation> {
  try {
    const res = await fetchWithTimeout(sessionWritePath(host, sessionId, "switch-token"));
    if (!res.ok) return TOKEN_ROTATION_OFF;
    const body = await jsonBody(res);
    const tokens = Array.isArray(body.tokens) ? body.tokens.flatMap(offeredToken).slice(0, ROTATION_TOKENS_MAX) : [];
    return { enabled: body.enabled === true, includeDefaultLogin: body.includeDefaultLogin === true, tokens };
  } catch {
    return TOKEN_ROTATION_OFF;
  }
}

/** The rotation that decides a cell's moves: `local` for a cell of this machine, its host's otherwise. */
export function useCellTokenRotation(
  host: string | null | undefined,
  sessionId: Ref<string | null>,
  credentialId: () => string | null,
  local: Ref<TokenRotation>,
): ComputedRef<TokenRotation> {
  if (!isRemoteHost(host)) return computed(() => local.value);
  const offered = ref<TokenRotation>(TOKEN_ROTATION_OFF);
  watch(
    [sessionId, credentialId],
    async ([id, credential], _previous, onCleanup) => {
      let current = true;
      onCleanup(() => (current = false));
      offered.value = TOKEN_ROTATION_OFF;
      if (id === null || credential === null) return;
      const answer = await tokenRotationOnHost(id, host);
      if (current) offered.value = answer;
    },
    { immediate: true },
  );
  return computed(() => offered.value);
}
