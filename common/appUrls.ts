// Fork-only. The apps that are listening for a directory's terminals, as GET /api/app-urls answers them.
import { isRecord } from "./isRecord.js";
import { isUnknownArray } from "./isUnknownArray.js";

export const APP_URLS_ROUTE = "/api/app-urls";
export const APP_URL_PUBLISH_ROUTE = "/api/app-urls/publish";

export interface AppUrl {
  port: number;
  /** The page's title, or "" when it has none. */
  title: string;
  /** Where to open it. Null when its port is taken on the tailnet by another `tailscale serve` setting. */
  url: string | null;
  /** False until `tailscale serve` has been told about it; the URL answers only after that. */
  published: boolean;
}

export const isAppUrl = (value: unknown): value is AppUrl =>
  isRecord(value) &&
  typeof value.port === "number" &&
  typeof value.title === "string" &&
  (value.url === null || typeof value.url === "string") &&
  typeof value.published === "boolean";

export const appUrlsOf = (body: unknown): AppUrl[] => (isRecord(body) && isUnknownArray(body.apps) ? body.apps.filter(isAppUrl) : []);
