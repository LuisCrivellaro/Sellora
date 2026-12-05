"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { Field, TextInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { leadStageMeta } from "@/lib/constants";
import { updateSettings } from "@/lib/data/repository";
import { useStore } from "@/lib/data/store";
import { useDemoQueueItems } from "@/lib/demos/generation-client";
import { setDesktopAlerts, useDesktopAlertPrefs } from "@/lib/followups/desktop-alerts";
import { buildNotices } from "@/lib/followups/notices";
import { DAY, formatDate } from "@/lib/dates";
import { CADENCE_STAGES, DEFAULT_FOLLOW_UP_RULES, NOTICE_KINDS, noticeKindMeta, noticesMuted, RULE_LIMITS } from "@/lib/followups/rules";
import type { FollowUpRules } from "@/lib/types";

type NumberKey = "maxTouches" | "minIntervalDays" | "proposalNoReplyDays";
const NUMBER_FIELDS: { key: NumberKey; label: string; hint: string; limits: readonly [number, number] }[] = [
  { key: "maxTouches", label: "Máximo de toques por etapa", hint: "Depois disso, o aviso pede uma decisão em vez de outro contato.", limits: RULE_LIMITS.maxTouches },
  { key: "minIntervalDays", label: "Intervalo mínimo entre toques (dias)", hint: "Nenhum follow-up é sugerido antes disso, em nenhuma etapa.", limits: RULE_LIMITS.minInterval },
  { key: "proposalNoReplyDays", label: "Proposta sem resposta após (dias)", hint: "Conta do envio ou do último contato depois dele.", limits: RULE_LIMITS.proposalNoReply },
];

const toForm = (r: FollowUpRules) => ({
  cadence: Object.fromEntries(CADENCE_STAGES.map((s) => [s, String(r.cadenceDays[s])])) as Record<(typeof CADENCE_STAGES)[number], string>,
  maxTouches: String(r.maxTouches),
  minIntervalDays: String(r.minIntervalDays),
  proposalNoReplyDays: String(r.proposalNoReplyDays),
  kinds: { ...r.kinds },
});

/** Configurações › Follow-ups e avisos (Fase 1D). Só lembretes: o app nunca envia mensagem sozinho. */
export function FollowUpRulesCard({ rules, index }: { rules: FollowUpRules; index: number }) {
  const { notify } = useToast();
  const [form, setForm] = useState(() => toForm(rules));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const muted = noticesMuted(rules);

  // Link "Regras" do sino: a página monta depois do carregamento, então a âncora precisa de ajuda.
  useEffect(() => {
    if (window.location.hash === "#follow-ups") document.getElementById("follow-ups")?.scrollIntoView({ block: "start" });
  }, []);

  const parse = (value: string, [min, max]: readonly [number, number], key: string, errs: Record<string, string>) => {
    const n = Number(value.trim());
    if (!Number.isInteger(n) || n < min || n > max) errs[key] = `Entre ${min} e ${max}.`;
    return n;
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const cadenceDays = Object.fromEntries(CADENCE_STAGES.map((s) => [s, parse(form.cadence[s], RULE_LIMITS.cadence, `cadence.${s}`, errs)])) as FollowUpRules["cadenceDays"];
    const numbers = Object.fromEntries(NUMBER_FIELDS.map((f) => [f.key, parse(form[f.key], f.limits, f.key, errs)])) as Pick<FollowUpRules, NumberKey>;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    updateSettings({ followUps: { ...rules, ...numbers, cadenceDays, kinds: form.kinds } });
    notify({ kind: "success", title: "Regras de follow-up salvas", description: "Os avisos do sino já seguem as novas regras." });
  };

  const setMute = (patch: Partial<Pick<FollowUpRules, "enabled" | "mutedUntil">>, title: string) => {
    updateSettings({ followUps: { ...rules, ...patch } });
    notify({ kind: "success", title });
  };

  const restoreDefaults = () => {
    setForm(toForm(DEFAULT_FOLLOW_UP_RULES));
    setErrors({});
  };

  return (
    <div id="follow-ups" className="col-span-12 scroll-mt-24">
      <DashboardCard
        index={index}
        title="Follow-ups e avisos"
        description="Quando o sino do cabeçalho deve lembrar de um lead, proposta, projeto ou geração. Os avisos só lembram: nenhuma mensagem é enviada pelo app."
      >
        <div className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl border border-seam px-4 py-3 text-[13px]">
          <span className="mr-auto text-ink-soft">
            {muted.muted ? (muted.until ? `Avisos silenciados até ${formatDate(muted.until)}.` : "Avisos desligados.") : "Avisos ligados."}
          </span>
          {muted.muted ? (
            <Button type="button" size="sm" onClick={() => setMute({ enabled: true, mutedUntil: null }, "Avisos reativados")}>Reativar</Button>
          ) : (
            <>
              <Button type="button" size="sm" onClick={() => setMute({ mutedUntil: new Date(Date.now() + DAY).toISOString() }, "Avisos silenciados por 1 dia")}>Silenciar 1 dia</Button>
              <Button type="button" size="sm" onClick={() => setMute({ mutedUntil: new Date(Date.now() + 7 * DAY).toISOString() }, "Avisos silenciados por 7 dias")}>Silenciar 7 dias</Button>
              <Button type="button" size="sm" onClick={() => setMute({ enabled: false }, "Avisos desligados")}>Desligar</Button>
            </>
          )}
        </div>
        <DesktopAlertsToggle rules={rules} />
        <form onSubmit={save} noValidate className="flex flex-col gap-5">
          <fieldset>
            <legend className="mb-2 text-[12.5px] font-semibold text-ink-soft">Cadência: dias sem contato para sugerir o próximo toque</legend>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {CADENCE_STAGES.map((s) => (
                <Field key={s} label={leadStageMeta[s].label} error={errors[`cadence.${s}`]}>
                  {(f) => <TextInput {...f} inputMode="numeric" value={form.cadence[s]} onChange={(e) => setForm({ ...form, cadence: { ...form.cadence, [s]: e.target.value } })} />}
                </Field>
              ))}
            </div>
            <p className="mt-1.5 text-[12px] text-ink-faint">Novo e Qualificado ficam fora: sem contato ainda, aparecem em &quot;Leads sem contato&quot;. Um follow-up agendado ou uma próxima ação futura do lead substituem a cadência.</p>
          </fieldset>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {NUMBER_FIELDS.map((f) => (
              <Field key={f.key} label={f.label} hint={f.hint} error={errors[f.key]}>
                {(p) => <TextInput {...p} inputMode="numeric" value={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />}
              </Field>
            ))}
          </div>
          <fieldset>
            <legend className="mb-2 text-[12.5px] font-semibold text-ink-soft">Tipos de aviso</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {NOTICE_KINDS.map((k) => (
                <label key={k} className="flex items-start gap-2.5 rounded-xl border border-seam px-3 py-2.5 text-[13px] text-ink">
                  <input type="checkbox" className="mt-0.5 size-4 accent-[var(--neon-lilac)]" checked={form.kinds[k]} onChange={(e) => setForm({ ...form, kinds: { ...form.kinds, [k]: e.target.checked } })} />
                  <span>
                    {noticeKindMeta[k].label}
                    <span className="block text-[12px] text-ink-faint">{noticeKindMeta[k].hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <p className="text-[12px] text-ink-faint">Cada aviso some ao ser dispensado e só volta com um fato novo (outro contato, nova data, novo envio). &quot;Adiar&quot; esconde por 1 dia. Vistos, dispensados e adiados ficam neste aparelho.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="ghost" onClick={restoreDefaults}>Restaurar padrões</Button>
            <Button type="submit" variant="primary">Salvar regras</Button>
          </div>
        </form>
      </DashboardCard>
    </div>
  );
}

/** Aviso pelo sistema operacional: preferência deste computador, desligada por padrão. */
function DesktopAlertsToggle({ rules }: { rules: FollowUpRules }) {
  const { notify } = useToast();
  const { db } = useStore();
  const queue = useDemoQueueItems();
  const prefs = useDesktopAlertPrefs();
  const supported = typeof window !== "undefined" && "Notification" in window;

  const toggle = async (checked: boolean) => {
    if (!checked) {
      setDesktopAlerts(false);
      return notify({ kind: "success", title: "Avisos do sistema desligados" });
    }
    if (!supported) return notify({ kind: "error", title: "Este navegador não mostra avisos do sistema" });
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission !== "granted") return notify({ kind: "error", title: "Permissão negada", description: "Libere as notificações do Sellora nas configurações do sistema e tente de novo." });
    // Os urgentes que já estão no sino não viram aviso: o sistema só fala de fatos novos a partir de agora.
    const failures = queue.filter((i) => i.status === "failed").map((i) => ({ id: i.id, leadId: i.leadId, error: i.error, phase: i.phase }));
    const current = db ? buildNotices(db, rules, new Date(), failures).filter((n) => n.urgent).map((n) => n.key) : [];
    setDesktopAlerts(true, current);
    notify({ kind: "success", title: "Avisos do sistema ligados", description: "Só para itens urgentes novos, com o Sellora aberto." });
  };

  return (
    <label className="mb-5 flex items-start gap-2.5 rounded-2xl border border-seam px-4 py-3 text-[13px] text-ink">
      <input type="checkbox" className="mt-0.5 size-4 accent-[var(--neon-lilac)]" checked={prefs.enabled} disabled={!supported} onChange={(e) => void toggle(e.target.checked)} />
      <span>
        Avisar também pelo sistema operacional
        <span className="block text-[12px] text-ink-faint">
          Só itens urgentes novos, cada um uma vez, no máximo 3 por vez e com intervalo de 10 minutos. Funciona com o Sellora aberto (pode estar minimizado). Vale só neste computador.
        </span>
      </span>
    </label>
  );
}
