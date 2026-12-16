// @vitest-environment node
import { describe, expect, it } from "vitest";
import { resolveCellAccount } from "../../../server/session/open-cell-account.js";
import { DEFAULT_LOGIN_ID, TOKEN_ROTATION_OFF, type TokenRotation } from "../../../common/tokenRotation.js";

const ROTATION: TokenRotation = {
  enabled: true,
  includeDefaultLogin: true,
  tokens: [
    { id: "work", label: "Work", email: "me@work.example", file: "~/work.token" },
    { id: "home", label: "Home", file: "~/home.token" },
  ],
};

describe("resolveCellAccount", () => {
  it("leaves the choice to rotation when nothing is named", () => {
    expect(resolveCellAccount(null, ROTATION)).toEqual({ ok: true, tokenId: null, label: null });
    expect(resolveCellAccount(null, TOKEN_ROTATION_OFF)).toEqual({ ok: true, tokenId: null, label: null });
  });

  it("finds a token by id, label or e-mail, case aside", () => {
    for (const name of ["work", "WORK", "Work", "me@work.example"]) {
      expect(resolveCellAccount(name, ROTATION)).toEqual({ ok: true, tokenId: "work", label: "Work (me@work.example)" });
    }
    expect(resolveCellAccount("home", ROTATION)).toMatchObject({ ok: true, tokenId: "home", label: "Home" });
  });

  it("names the /login credential by any of its spellings, when it takes part", () => {
    for (const name of ["/login", "login", "@default", "default"])
      expect(resolveCellAccount(name, ROTATION)).toMatchObject({ ok: true, tokenId: DEFAULT_LOGIN_ID });
    expect(resolveCellAccount("/login", { ...ROTATION, includeDefaultLogin: false }).ok).toBe(false);
  });

  it("refuses a name that is no account, and any name with rotation off", () => {
    const unknown = resolveCellAccount("other", ROTATION);
    expect(unknown).toEqual({ ok: false, message: "openCell: no account named other in token rotation (work, home, /login)." });
    expect(resolveCellAccount("work", { ...ROTATION, enabled: false }).ok).toBe(false);
  });
});
