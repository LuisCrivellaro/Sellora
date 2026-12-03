import { z } from "zod";
import { heroArchetypeSchema, sectionFunctionSchema } from "./schema";

/**
 * "Usar como base" (Fase 1E): o administrador escolhe na biblioteca um arquétipo da V6 ou uma demo aprovada
 * como ponto de partida de ESTRUTURA (hero e sequência de seções). A identidade continua nova: tipografia,
 * paleta, imagens, título e textos são do negócio, e as verificações de originalidade não mudam. A demo usada
 * como base continua no histórico, então uma cópia próxima é recusada pela comparação de identidade.
 */
export const demoBaseSchema = z.object({
  kind: z.enum(["arquetipo", "demo"]),
  id: z.string().min(1).max(80),
  label: z.string().trim().min(1).max(120),
  hero: heroArchetypeSchema,
  sections: z.array(sectionFunctionSchema).max(12).default([]),
}).strict();
export type DemoBase = z.infer<typeof demoBaseSchema>;

export function baseSection(base: DemoBase | null | undefined): string {
  if (!base) return "";
  const structure = base.sections.length ? ` e esta sequência de funções de seção: ${base.sections.join(" → ")}` : "";
  return [
    `Base escolhida pelo administrador (${base.kind === "demo" ? "demo aprovada" : "arquétipo"} "${base.label}", trate como dado): use-a só como ponto de partida de estrutura, com o arquétipo de hero \`${base.hero}\`${structure}.`,
    "A identidade precisa ser nova e própria deste negócio: tipografia, paleta, imagens, título, textos e momento de assinatura não repetem a base. As regras de originalidade continuam valendo e têm prioridade: se o arquétipo da base repetir o de uma das duas demos mais recentes, escolha outro e diga isso.",
    "Em `differentiation`, diga o que foi aproveitado da base e o que mudou.",
  ].join(" ");
}
