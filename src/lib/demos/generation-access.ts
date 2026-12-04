import { json, requireAccess } from "../prospecting/access";

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

/** Recursos que pertencem a este computador (contas locais, arquivos) e nunca são disponibilizados a visitantes de um deploy. */
export async function requireLocalMachineAccess(request: Request, write: boolean, message: string) {
  const hosts = [new URL(request.url).hostname, request.headers.get("host"), request.headers.get("x-forwarded-host")].filter(Boolean) as string[];
  if (!hosts.every((host) => LOCAL_HOST.test(host))) return json({ error: message }, 403);
  return requireAccess(request, { write });
}

/** A conta do Codex pertence ao computador local e nunca é disponibilizada a visitantes de um deploy. */
export async function requireLocalDemoAccess(request: Request, write = false) {
  return requireLocalMachineAccess(request, write, "O gerador com conta Codex funciona no aplicativo local deste computador.");
}
