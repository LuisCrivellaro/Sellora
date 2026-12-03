import { NextResponse } from "next/server";
import { requireLocalMachineAccess } from "@/lib/demos/generation-access";
import { logError } from "@/lib/logging/logger";
import { json } from "@/lib/prospecting/access";
import { AppLockError, configureLock, disableLock, isUnlocked, LOCK_COOKIE, lockStatus, SESSION_MS, unlock } from "@/lib/security/app-lock";

export const runtime = "nodejs";

const LOCAL_ONLY = "O bloqueio do app vale para este computador e só funciona no aplicativo local.";

function readCookie(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === LOCK_COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

/** Cookie de sessão (some ao fechar o app), só HTTP e só deste site. */
function withSession(response: NextResponse, token: string | null) {
  if (token) response.cookies.set(LOCK_COOKIE, token, { httpOnly: true, sameSite: "strict", path: "/", secure: false });
  else response.cookies.set(LOCK_COOKIE, "", { httpOnly: true, sameSite: "strict", path: "/", maxAge: 0 });
  return response;
}

function failure(error: unknown) {
  if (error instanceof AppLockError) {
    const response = json({ error: error.message, retryAfterMs: error.retryAfterMs || undefined }, error.status);
    if (error.retryAfterMs) response.headers.set("Retry-After", String(Math.ceil(error.retryAfterMs / 1000)));
    return response;
  }
  void logError("bloqueio", "falha_inesperada", error);
  return json({ error: "Falha inesperada no bloqueio. Nada foi alterado." }, 500);
}

async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Estado do bloqueio e se esta sessão está desbloqueada. */
export async function GET(request: Request) {
  const access = await requireLocalMachineAccess(request, false, LOCAL_ONLY);
  if (access instanceof Response) return access;
  try {
    const status = await lockStatus();
    return json({ ...status, unlocked: await isUnlocked(readCookie(request)), sessionHours: SESSION_MS / 3_600_000 });
  } catch (error) {
    return failure(error);
  }
}

/** { action: "unlock", pin } desbloqueia; { action: "lock" } bloqueia esta sessão agora. */
export async function POST(request: Request) {
  const access = await requireLocalMachineAccess(request, true, LOCAL_ONLY);
  if (access instanceof Response) return access;
  const input = await body(request);
  try {
    if (input.action === "lock") return withSession(json({ unlocked: false }), null);
    if (input.action !== "unlock") return json({ error: "Ação desconhecida." }, 400);
    const token = await unlock(input.pin);
    return withSession(json({ unlocked: true }), token);
  } catch (error) {
    return failure(error);
  }
}

/** Liga o bloqueio ou altera PIN e tempo de bloqueio automático ({ pin?, currentPin?, idleMinutes }). */
export async function PUT(request: Request) {
  const access = await requireLocalMachineAccess(request, true, LOCAL_ONLY);
  if (access instanceof Response) return access;
  const input = await body(request);
  try {
    const token = await configureLock({ pin: input.pin, currentPin: input.currentPin, idleMinutes: input.idleMinutes });
    return withSession(json({ ...(await lockStatus()), unlocked: true }), token);
  } catch (error) {
    return failure(error);
  }
}

/** Desliga o bloqueio ({ currentPin }). */
export async function DELETE(request: Request) {
  const access = await requireLocalMachineAccess(request, true, LOCAL_ONLY);
  if (access instanceof Response) return access;
  const input = await body(request);
  try {
    await disableLock(input.currentPin);
    return withSession(json({ ...(await lockStatus()), unlocked: true }), null);
  } catch (error) {
    return failure(error);
  }
}
