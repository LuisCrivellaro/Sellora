import { cloudStatus, TEXT_PROVIDERS } from "@/lib/ai/registry";
import { readAiPreferences, writeAiPreferences } from "@/lib/ai/store";
import { cloudApiKey } from "@/lib/ai/anthropic-api";
import { aiPreferencesSchema, cloudBlockers } from "@/lib/ai/settings";
import { requireLocalDemoAccess } from "@/lib/demos/generation-access";
import { json } from "@/lib/prospecting/access";

export const runtime = "nodejs";

/** Provedores de texto das demos e situação da nuvem. Nunca devolve a chave, só se ela existe. */
export async function GET(request: Request) {
  const access = await requireLocalDemoAccess(request);
  if (access instanceof Response) return access;
  return json({ providers: TEXT_PROVIDERS, cloud: await cloudStatus() });
}

/** Grava as preferências (motor, modelo e tetos). Ligar a nuvem exige chave e os dois tetos. */
export async function PUT(request: Request) {
  const access = await requireLocalDemoAccess(request, true);
  if (access instanceof Response) return access;
  let body: unknown;
  try { body = JSON.parse(await request.text()); } catch { return json({ error: "Requisição inválida." }, 400); }
  const parsed = aiPreferencesSchema.safeParse(body);
  if (!parsed.success) return json({ error: "Preferências inválidas: confira o modelo e os tetos (mensal de US$ 1 a 500; por geração de US$ 0,50 a 50)." }, 422);
  if (parsed.data.textEngine === "cloud") {
    const blockers = cloudBlockers(parsed.data, !!cloudApiKey()).filter((reason) => !reason.startsWith("O teto mensal já foi atingido"));
    if (blockers.length) return json({ error: `Não dá para ligar a nuvem ainda: ${blockers.join(" ")}` }, 409);
  }
  const previous = await readAiPreferences();
  try { await writeAiPreferences(parsed.data); }
  catch { return json({ error: "Não foi possível salvar as preferências neste computador." }, 500); }
  return json({ providers: TEXT_PROVIDERS, cloud: await cloudStatus(), changed: JSON.stringify(previous) !== JSON.stringify(parsed.data) });
}
