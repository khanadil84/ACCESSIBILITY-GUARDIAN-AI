import { createHash, timingSafeEqual } from "node:crypto";

export type AuthenticationResult =
  | { ok: true; principal: string }
  | { ok: false; reason: "missing" | "invalid" | "misconfigured" };

const MIN_TOKEN_LENGTH = 32;
const MAX_TOKEN_LENGTH = 512;

export function authenticateBearer(
  authorization: string | undefined,
  configuredToken: string | undefined,
  configuredSubject: string | undefined
): AuthenticationResult {
  if (!configuredToken || configuredToken.length < MIN_TOKEN_LENGTH ||
      configuredToken.length > MAX_TOKEN_LENGTH) {
    return { ok: false, reason: "misconfigured" };
  }

  if (!authorization) {
    return { ok: false, reason: "missing" };
  }

  const match = /^Bearer ([A-Za-z0-9._~-]{32,512})$/i.exec(authorization);
  if (!match) {
    return { ok: false, reason: "invalid" };
  }

  const suppliedDigest = createHash("sha256").update(match[1], "utf8").digest();
  const configuredDigest = createHash("sha256").update(configuredToken, "utf8").digest();
  if (!timingSafeEqual(suppliedDigest, configuredDigest)) {
    return { ok: false, reason: "invalid" };
  }

  const principal = configuredSubject?.trim();
  return {
    ok: true,
    principal: principal && principal.length <= 120 ? principal : "api-token"
  };
}
