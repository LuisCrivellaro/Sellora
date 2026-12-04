import type { CadenceStage, FollowUpRules, NoticeKind } from "../types";

/** Regras de follow-up e avisos (Fase 1D): padrões, limites e normalização de dados gravados antes delas. */

export const CADENCE_STAGES: CadenceStage[] = ["contatado", "respondeu", "diagnostico", "proposta", "negociacao"];
export const NOTICE_KINDS: NoticeKind[] = ["next_action", "activity_due", "lead_follow_up", "proposal_no_reply", "project_late", "site_renewal", "generation_failed"];

export const noticeKindMeta: Record<NoticeKind, { label: string; hint: string }> = {
  next_action: { label: "Próxima ação do lead", hint: "Data da próxima ação chegou ou passou." },
  activity_due: { label: "Atividades com prazo", hint: "Follow-ups e tarefas agendadas para hoje ou vencidas." },
  lead_follow_up: { label: "Cadência de follow-up", hint: "Lead sem novo contato no intervalo da etapa; avisa também ao atingir o máximo de toques." },
  proposal_no_reply: { label: "Proposta sem resposta", hint: "Enviada há mais dias que o limite, sem decisão." },
  project_late: { label: "Projeto atrasado", hint: "Prazo de entrega vencido e projeto não concluído." },
  site_renewal: { label: "Renovação de site", hint: "Domínio ou plano de um site no ar renova em até 30 dias (ou já venceu)." },
  generation_failed: { label: "Falha na geração de demo", hint: "Geração que parou com erro neste aparelho." },
};

export const DEFAULT_FOLLOW_UP_RULES: FollowUpRules = {
  enabled: true,
  mutedUntil: null,
  cadenceDays: { contatado: 3, respondeu: 2, diagnostico: 3, proposta: 3, negociacao: 2 },
  maxTouches: 3,
  minIntervalDays: 2,
  proposalNoReplyDays: 5,
  kinds: { next_action: true, activity_due: true, lead_follow_up: true, proposal_no_reply: true, project_late: true, site_renewal: true, generation_failed: true },
};

export const RULE_LIMITS = { cadence: [1, 60], maxTouches: [1, 10], minInterval: [1, 30], proposalNoReply: [1, 60] } as const;

const intIn = (value: unknown, [min, max]: readonly [number, number], fallback: number) =>
  typeof value === "number" && Number.isInteger(value) && value >= min && value <= max ? value : fallback;

/** Completa regras parciais ou antigas com os padrões; valores fora dos limites voltam ao padrão. */
export function normalizeFollowUpRules(input: unknown): FollowUpRules {
  const raw = (input && typeof input === "object" ? input : {}) as Partial<Record<keyof FollowUpRules, unknown>>;
  const d = DEFAULT_FOLLOW_UP_RULES;
  const cadence = (raw.cadenceDays && typeof raw.cadenceDays === "object" ? raw.cadenceDays : {}) as Record<string, unknown>;
  const kinds = (raw.kinds && typeof raw.kinds === "object" ? raw.kinds : {}) as Record<string, unknown>;
  const muted = typeof raw.mutedUntil === "string" && !Number.isNaN(Date.parse(raw.mutedUntil)) ? raw.mutedUntil : null;
  return {
    enabled: typeof raw.enabled === "boolean" ? raw.enabled : d.enabled,
    mutedUntil: muted,
    cadenceDays: Object.fromEntries(CADENCE_STAGES.map((s) => [s, intIn(cadence[s], RULE_LIMITS.cadence, d.cadenceDays[s])])) as FollowUpRules["cadenceDays"],
    maxTouches: intIn(raw.maxTouches, RULE_LIMITS.maxTouches, d.maxTouches),
    minIntervalDays: intIn(raw.minIntervalDays, RULE_LIMITS.minInterval, d.minIntervalDays),
    proposalNoReplyDays: intIn(raw.proposalNoReplyDays, RULE_LIMITS.proposalNoReply, d.proposalNoReplyDays),
    kinds: Object.fromEntries(NOTICE_KINDS.map((k) => [k, typeof kinds[k] === "boolean" ? kinds[k] : d.kinds[k]])) as FollowUpRules["kinds"],
  };
}

/** As regras gravadas já estão completas e válidas (a normalização não mudaria nada)? Independe da ordem das chaves. */
export function followUpRulesComplete(raw: unknown): boolean {
  if (!raw || typeof raw !== "object") return false;
  const b = raw as { [K in keyof FollowUpRules]?: unknown } & { cadenceDays?: Record<string, unknown>; kinds?: Record<string, unknown> };
  const n = normalizeFollowUpRules(raw);
  return (
    n.enabled === b.enabled && n.mutedUntil === b.mutedUntil && n.maxTouches === b.maxTouches && n.minIntervalDays === b.minIntervalDays &&
    n.proposalNoReplyDays === b.proposalNoReplyDays && CADENCE_STAGES.every((s) => n.cadenceDays[s] === b.cadenceDays?.[s]) &&
    NOTICE_KINDS.every((k) => n.kinds[k] === b.kinds?.[k])
  );
}

/** Silêncio ativo agora? Desligado conta como silêncio sem prazo. */
export function noticesMuted(rules: FollowUpRules, now = new Date()): { muted: boolean; until: string | null } {
  if (!rules.enabled) return { muted: true, until: null };
  if (rules.mutedUntil && Date.parse(rules.mutedUntil) > now.getTime()) return { muted: true, until: rules.mutedUntil };
  return { muted: false, until: null };
}
