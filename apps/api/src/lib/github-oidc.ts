import type { AppConfig } from "../config.js";

const GITHUB_OIDC_ISSUER = "https://token.actions.githubusercontent.com";
const GITHUB_JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";
const JWKS_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

export interface GitHubOidcJwk {
  kid?: string;
  kty: string;
  alg?: string;
  n?: string;
  e?: string;
  use?: string;
}

export interface VerifiedGitHubOidcClaims {
  repository: string;
  ref: string;
  actor?: string;
  workflow?: string;
  runId?: string;
}

let cachedJwks: { keys: GitHubOidcJwk[]; fetchedAt: number } | null = null;

function base64UrlToUint8Array(str: string): Uint8Array {
  const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (str.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function parseJsonSegment<T>(seg: string): T | null {
  try {
    const bytes = base64UrlToUint8Array(seg);
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

async function fetchGitHubJwks(fetchImpl: typeof fetch = fetch): Promise<GitHubOidcJwk[]> {
  if (cachedJwks && Date.now() - cachedJwks.fetchedAt < JWKS_CACHE_TTL_MS) {
    return cachedJwks.keys;
  }
  const res = await fetchImpl(GITHUB_JWKS_URL, {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch GitHub OIDC JWKS (${res.status})`);
  }
  const data = (await res.json()) as { keys?: GitHubOidcJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cachedJwks = { keys, fetchedAt: Date.now() };
  return keys;
}

/**
 * Verifies a GitHub Actions OIDC JWT (RS256) against GitHub's public JWKS and
 * enforces repository + branch + audience matching `config.GITHUB_BACKUP_REPO` and `config.APP_URL`.
 * Format for GITHUB_BACKUP_REPO: "owner/repo" (defaults to refs/heads/main) or "owner/repo@branch".
 */
export async function verifyGitHubBackupOidcToken(
  token: string,
  config: AppConfig,
  opts?: { jwksOverride?: GitHubOidcJwk[]; nowSec?: number; fetchImpl?: typeof fetch },
): Promise<VerifiedGitHubOidcClaims | null> {
  const repoRule = config.GITHUB_BACKUP_REPO?.trim();
  if (!repoRule) return null;

  const [expectedRepoRaw, expectedBranchRaw] = repoRule.split("@");
  const expectedRepo = expectedRepoRaw.trim().toLowerCase();
  const expectedBranch = (expectedBranchRaw?.trim() || "main").replace(/^refs\/heads\//, "");
  const expectedRef = `refs/heads/${expectedBranch}`;

  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  const header = parseJsonSegment<{ alg?: string; kid?: string }>(headerB64);
  const payload = parseJsonSegment<{
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    repository?: string;
    ref?: string;
    actor?: string;
    workflow?: string;
    run_id?: string;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== "RS256") return null;
  if (payload.iss !== GITHUB_OIDC_ISSUER) return null;

  const nowSec = opts?.nowSec ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp < nowSec - 30) return null;
  if (typeof payload.nbf === "number" && payload.nbf > nowSec + 30) return null;

  const expectedAud = config.APP_URL.replace(/\/+$/, "");
  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  if (!audList.some((a) => a.replace(/\/+$/, "") === expectedAud)) return null;

  if (!payload.repository || payload.repository.toLowerCase() !== expectedRepo) return null;
  if (payload.ref !== expectedRef) return null;

  const keys = opts?.jwksOverride ?? (await fetchGitHubJwks(opts?.fetchImpl));
  const candidateKeys = header.kid
    ? keys.filter((k) => k.kid === header.kid)
    : keys.filter((k) => k.kty === "RSA");

  const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
  const sigBytes = base64UrlToUint8Array(sigB64);
  const sigCopy = new Uint8Array(sigBytes.byteLength);
  sigCopy.set(sigBytes);

  for (const jwk of candidateKeys) {
    if (jwk.kty !== "RSA" || !jwk.n || !jwk.e) continue;
    try {
      const cryptoKey = await crypto.subtle.importKey(
        "jwk",
        { kty: "RSA", n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["verify"],
      );
      const valid = await crypto.subtle.verify(
        "RSASSA-PKCS1-v1_5",
        cryptoKey,
        sigCopy,
        signingInput,
      );
      if (valid) {
        return {
          repository: payload.repository,
          ref: payload.ref,
          actor: payload.actor,
          workflow: payload.workflow,
          runId: payload.run_id,
        };
      }
    } catch {
      // Try next key
    }
  }

  return null;
}
