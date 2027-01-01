// Fork-only. The apps running in a directory's terminals, asked each time the path menu opens: they come and go.
import { ref, watch, type Ref } from "vue";
import { APP_URLS_ROUTE, APP_URL_PUBLISH_ROUTE, appUrlsOf, type AppUrl } from "../../common/appUrls";
import { remotePath } from "../../common/remoteHosts";
import { jsonBody } from "../jsonBody";
import { fetchWithTimeout, SLOW_COMMAND_TIMEOUT_MS } from "../utils/fetchWithTimeout";
import { dirAddressOf, dirApiUrl } from "./dirAddress";

export function useAppUrls(dirKey: Readonly<Ref<string | null>>, menuOpen: Readonly<Ref<boolean>>) {
  const apps = ref<AppUrl[]>([]);
  const loading = ref(false);
  let request = 0; // drops an answer for a directory the cell has already left

  async function lookUp(key: string, id: number): Promise<void> {
    loading.value = true;
    try {
      const res = await fetchWithTimeout(dirApiUrl(key, APP_URLS_ROUTE), {}, SLOW_COMMAND_TIMEOUT_MS);
      const found = res.ok ? appUrlsOf(await jsonBody(res)) : [];
      if (id === request) apps.value = found;
    } catch {
      if (id === request) apps.value = []; // best-effort — the section just won't appear
    } finally {
      if (id === request) loading.value = false;
    }
  }

  watch(dirKey, () => {
    request++;
    apps.value = [];
    loading.value = false;
  });
  watch(menuOpen, (open) => {
    if (open && dirKey.value) void lookUp(dirKey.value, ++request);
  });

  /** Puts the app on the tailnet and answers its URL; throws with the server's reason when it cannot. */
  async function publish(port: number): Promise<string> {
    if (!dirKey.value) throw new Error("no directory");
    const { host, cwd } = dirAddressOf(dirKey.value);
    const route = host === null ? APP_URL_PUBLISH_ROUTE : remotePath(host, APP_URL_PUBLISH_ROUTE);
    const res = await fetchWithTimeout(
      `${route}?cwd=${encodeURIComponent(cwd)}`,
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ cwd, port }) },
      SLOW_COMMAND_TIMEOUT_MS,
    );
    const body = await jsonBody(res);
    if (res.ok && typeof body.url === "string") return body.url;
    throw new Error(typeof body.error === "string" ? body.error : `HTTP ${res.status}`);
  }

  return { apps, loading, publish };
}
