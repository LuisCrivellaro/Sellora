import { codexGenerationStatus } from "@/lib/demos/codex-server";
import { claudeTextStatus } from "@/lib/demos/claude-server";
import { requireLocalDemoAccess } from "@/lib/demos/generation-access";
import { json } from "@/lib/prospecting/access";
import { cloudStatus } from "@/lib/ai/registry";

export const runtime = "nodejs";
export async function GET(request: Request) {
  const access = await requireLocalDemoAccess(request);
  if (access instanceof Response) return access;
  const [codex, claude, cloud] = await Promise.all([codexGenerationStatus(), claudeTextStatus(), cloudStatus()]);
  return json({ ...codex, claude, cloud });
}
