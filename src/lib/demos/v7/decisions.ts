import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { demoDataRoot } from "../codex-server";
import { loadLibrary, type LibraryLoad, type LoadedTemplate } from "./library";
import type { TemplateManifest, TemplateStatus } from "./manifest";

/**
 * Decisões do dono sobre os templates (aprovar, recusar, desativar, voltar para revisão).
 * Ficam nos dados do aplicativo (`<dados>/templates/decisions.json`), nunca na biblioteca empacotada: a biblioteca
 * continua imutável e cada decisão vale só para a versão do template que foi avaliada. Template que muda de versão
 * volta a "review" até nova decisão.
 */

export const DECIDABLE_STATUSES = ["approved", "rejected", "disabled", "review"] as const;
export type TemplateDecisionStatus = (typeof DECIDABLE_STATUSES)[number];

const decisionSchema = z.object({
  status: z.enum(DECIDABLE_STATUSES),
  version: z.string().max(20),
  at: z.string().max(40),
  note: z.string().max(400).default(""),
}).strict();
export type TemplateDecision = z.infer<typeof decisionSchema>;

const fileSchema = z.object({ version: z.literal(1), items: z.record(z.string().regex(/^[a-z][a-z0-9-]{2,40}$/), decisionSchema) }).strict();
type DecisionFile = z.infer<typeof fileSchema>;

const decisionsFile = () => path.join(demoDataRoot(), "templates", "decisions.json");

export async function readDecisions(): Promise<DecisionFile> {
  const raw = await readFile(decisionsFile(), "utf8").catch(() => null);
  if (!raw) return { version: 1, items: {} };
  try {
    const parsed = fileSchema.safeParse(JSON.parse(raw));
    // Arquivo corrompido não aprova nada: tudo volta ao status do manifesto (review), nunca a "approved".
    return parsed.success ? parsed.data : { version: 1, items: {} };
  } catch { return { version: 1, items: {} }; }
}

/** Status efetivo: a decisão do dono vale se for para a versão atual do template; senão, o status do manifesto. */
export function effectiveStatus(manifest: TemplateManifest, decision: TemplateDecision | undefined): TemplateStatus {
  if (decision && decision.version === manifest.version) return decision.status;
  // O manifesto empacotado nunca chega como "approved" sem decisão: aprovação é sempre do dono, por versão.
  return manifest.status === "approved" ? "review" : manifest.status;
}

export function applyDecisions(library: LibraryLoad, decisions: DecisionFile): LibraryLoad {
  return {
    errors: library.errors,
    templates: library.templates.map((template): LoadedTemplate => ({
      ...template,
      manifest: { ...template.manifest, status: effectiveStatus(template.manifest, decisions.items[template.manifest.id]) },
    })),
  };
}

/** Biblioteca com o status decidido pelo dono (o que a seleção automática e a tela de modelos usam). */
export async function loadDecidedLibrary(root = process.cwd()): Promise<LibraryLoad> {
  return applyDecisions(await loadLibrary(root), await readDecisions());
}

export class TemplateDecisionError extends Error {}

/**
 * Registra a decisão do dono. Aprovar exige licença A, B ou C (D = pago, E = inadequado nunca são aprovados) e
 * a versão atual do template. A gravação é atômica (arquivo temporário + rename).
 */
export async function decideTemplate(id: string, status: TemplateDecisionStatus, note = "", root = process.cwd()): Promise<TemplateDecision> {
  const { templates } = await loadLibrary(root);
  const template = templates.find((item) => item.manifest.id === id);
  if (!template) throw new TemplateDecisionError("Template não encontrado na biblioteca.");
  if (status === "approved" && !["A", "B", "C"].includes(template.manifest.license.category)) {
    throw new TemplateDecisionError(`Licença ${template.manifest.license.category}: este template não pode ser aprovado para demos comerciais.`);
  }
  const decisions = await readDecisions();
  const decision: TemplateDecision = { status, version: template.manifest.version, at: new Date().toISOString(), note: note.trim().slice(0, 400) };
  decisions.items[id] = decision;
  const file = decisionsFile();
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(decisions, null, 2));
  await rename(`${file}.tmp`, file);
  return decision;
}
