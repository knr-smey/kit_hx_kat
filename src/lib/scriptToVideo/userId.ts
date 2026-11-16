import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";

const COOKIE_NAME = "stv_uid";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** Reads the anonymous user id cookie, or generates a new one. */
export function getOrCreateUserId(req: NextRequest): { userId: string; isNew: boolean } {
  const existing = req.cookies.get(COOKIE_NAME)?.value;
  if (existing) return { userId: existing, isNew: false };
  return { userId: randomUUID(), isNew: true };
}

export function getUserId(req: NextRequest): string | null {
  return req.cookies.get(COOKIE_NAME)?.value ?? null;
}

export function persistUserIdCookie(res: NextResponse, userId: string): void {
  res.cookies.set(COOKIE_NAME, userId, {
    httpOnly: true,
    sameSite: "lax",
    maxAge: ONE_YEAR_SECONDS,
    path: "/",
  });
}
