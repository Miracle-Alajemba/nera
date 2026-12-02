import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { getAddress, isAddress, verifyMessage } from "viem";
import {
  consumeAuthChallenge,
  createAuthChallenge,
  createAuthSession,
  getAuthSession,
  normalizeOwnerKey,
  revokeAuthSession,
  type AuthSessionRecord,
} from "./state.js";

export const OWNER_SESSION_COOKIE_NAME = "nera_owner_session";
const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export interface AuthenticatedOwnerContext {
  ownerAddress: string;
  sessionId: string;
  csrfToken: string;
  expiresAtMs: number;
}

export interface AuthenticatedRequest extends Request {
  ownerAuth?: AuthenticatedOwnerContext;
}

export function buildOwnerSignInMessage(params: {
  ownerAddress: string;
  nonce: string;
  host?: string;
  issuedAtIso: string;
  expiresAtIso: string;
}): string {
  const originLine = params.host ? `Domain: ${params.host}` : "Domain: nera.local";
  return [
    "Sign in to Nera Treasury as Business Owner",
    originLine,
    `Owner Address: ${params.ownerAddress}`,
    `Nonce: ${params.nonce}`,
    `Issued At: ${params.issuedAtIso}`,
    `Expires At: ${params.expiresAtIso}`,
    "Purpose: Authenticate API access for your business wallet, quotes, and payouts.",
  ].join("\n");
}

export async function issueAuthChallenge(params: {
  ownerAddress: string;
  host?: string;
  nowMs?: number;
}): Promise<{
  nonce: string;
  ownerAddress: string;
  message: string;
  expiresAtMs: number;
}> {
  if (!isAddress(params.ownerAddress)) {
    throw new Error("Invalid owner wallet address.");
  }

  const normalizedOwner = normalizeOwnerKey(getAddress(params.ownerAddress));
  const nowMs = params.nowMs ?? Date.now();
  const expiresAtMs = nowMs + CHALLENGE_TTL_MS;
  const nonce = crypto.randomBytes(24).toString("hex");
  const message = buildOwnerSignInMessage({
    ownerAddress: normalizedOwner,
    nonce,
    host: params.host,
    issuedAtIso: new Date(nowMs).toISOString(),
    expiresAtIso: new Date(expiresAtMs).toISOString(),
  });

  await createAuthChallenge({
    nonce,
    ownerAddress: normalizedOwner,
    message,
    expiresAtMs,
    usedAtMs: null,
  });

  return {
    nonce,
    ownerAddress: normalizedOwner,
    message,
    expiresAtMs,
  };
}

export async function verifyOwnerSignatureAndCreateSession(params: {
  ownerAddress: string;
  nonce: string;
  signature: `0x${string}` | string;
  nowMs?: number;
}): Promise<AuthSessionRecord> {
  if (!isAddress(params.ownerAddress)) {
    throw new Error("Invalid owner wallet address.");
  }
  if (!params.nonce || !params.signature) {
    throw new Error("Nonce and signature are required.");
  }

  const normalizedOwner = normalizeOwnerKey(getAddress(params.ownerAddress));
  const nowMs = params.nowMs ?? Date.now();
  const challenge = await consumeAuthChallenge({
    nonce: params.nonce,
    ownerAddress: normalizedOwner,
    nowMs,
  });

  if (!challenge) {
    throw new Error("Authentication challenge is missing, expired, or already used.");
  }

  const verified = await verifyMessage({
    address: normalizedOwner as `0x${string}`,
    message: challenge.message,
    signature: params.signature as `0x${string}`,
  });

  if (!verified) {
    throw new Error("Owner signature verification failed.");
  }

  const session: AuthSessionRecord = {
    sessionId: crypto.randomBytes(32).toString("hex"),
    ownerAddress: normalizedOwner,
    csrfToken: crypto.randomBytes(32).toString("hex"),
    expiresAtMs: nowMs + SESSION_TTL_MS,
    revokedAtMs: null,
  };

  await createAuthSession(session);
  return session;
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  if (!cookieHeader) {
    return {};
  }

  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    const rawValue = part.slice(eqIndex + 1).trim();
    if (!key) {
      continue;
    }
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
}

function shouldUseSecureCookie(req: Request): boolean {
  const forwardedProto = req.headers["x-forwarded-proto"];
  const isHttps =
    req.secure ||
    (typeof forwardedProto === "string" && forwardedProto.split(",")[0]?.trim() === "https");
  return Boolean(isHttps || process.env.VERCEL);
}

export function setSessionCookie(
  req: Request,
  res: Response,
  session: Pick<AuthSessionRecord, "sessionId" | "expiresAtMs">,
): void {
  const maxAgeSeconds = Math.max(0, Math.floor((session.expiresAtMs - Date.now()) / 1000));
  const parts = [
    `${OWNER_SESSION_COOKIE_NAME}=${encodeURIComponent(session.sessionId)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const parts = [
    `${OWNER_SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
  ];
  if (shouldUseSecureCookie(req)) {
    parts.push("Secure");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

export async function resolveOwnerSession(
  req: Request,
): Promise<AuthenticatedOwnerContext | null> {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[OWNER_SESSION_COOKIE_NAME];
  if (!sessionId) {
    return null;
  }
  const session = await getAuthSession(sessionId);
  if (!session) {
    return null;
  }
  return {
    ownerAddress: session.ownerAddress,
    sessionId: session.sessionId,
    csrfToken: session.csrfToken,
    expiresAtMs: session.expiresAtMs,
  };
}

export async function revokeOwnerSessionFromRequest(req: Request): Promise<void> {
  const cookies = parseCookies(req.headers.cookie);
  const sessionId = cookies[OWNER_SESSION_COOKIE_NAME];
  if (sessionId) {
    await revokeAuthSession(sessionId);
  }
}

export function isSameOriginRequest(req: Request): boolean {
  const originHeader = req.headers.origin;
  const hostHeader = req.headers.host;
  if (!originHeader || !hostHeader) {
    return true;
  }
  try {
    const parsedOrigin = new URL(originHeader);
    return parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}

export function validateCsrfToken(expected: string, provided: string | undefined): boolean {
  if (!expected || !provided) {
    return false;
  }
  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}

export async function attachOwnerAuth(
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = await resolveOwnerSession(req);
    if (auth) {
      req.ownerAuth = auth;
    }
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireOwnerAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const auth = req.ownerAuth ?? (await resolveOwnerSession(req));
    if (!auth) {
      res.status(401).json({
        error: "Owner authentication required. Sign the wallet challenge first.",
        code: "OWNER_AUTH_REQUIRED",
      });
      return;
    }
    req.ownerAuth = auth;
    next();
  } catch (error) {
    next(error);
  }
}

export function requireCsrf(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!isSameOriginRequest(req)) {
    res.status(403).json({
      error: "Cross-origin request rejected.",
      code: "CSRF_ORIGIN_MISMATCH",
    });
    return;
  }

  const auth = req.ownerAuth;
  if (!auth) {
    res.status(401).json({
      error: "Owner authentication required.",
      code: "OWNER_AUTH_REQUIRED",
    });
    return;
  }

  const providedToken = req.headers["x-csrf-token"];
  const tokenValue = Array.isArray(providedToken) ? providedToken[0] : providedToken;
  if (!validateCsrfToken(auth.csrfToken, tokenValue)) {
    res.status(403).json({
      error: "Missing or invalid CSRF token.",
      code: "CSRF_TOKEN_INVALID",
    });
    return;
  }

  next();
}
