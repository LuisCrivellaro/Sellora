import { ZodError } from "zod";
import { requireLocalMachineAccess } from "../demos/generation-access";
import { json } from "../prospecting/access";
import { AuditError } from "./service";

const LOCAL_ONLY = "A auditoria de sites usa o navegador deste computador e só funciona no aplicativo local.";

export const requireAuditAccess = (request: Request, write = false) => requireLocalMachineAccess(request, write, LOCAL_ONLY);

export function auditFailure(error: unknown) {
  if (error instanceof AuditError) return json({ error: error.message }, error.status);
  if (error instanceof ZodError) return json({ error: "Identificador inválido." }, 400);
  console.error("[auditoria]", error instanceof Error ? error.message : error);
  return json({ error: "A auditoria falhou de forma inesperada. Tente de novo." }, 500);
}
