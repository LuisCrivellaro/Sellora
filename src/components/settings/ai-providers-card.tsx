"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { Field, Select, TextInput } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import { CLOUD_TEXT_MODELS, formatUsd, type CloudModel } from "@/lib/ai/pricing";
import { CAP_LIMITS, CLOUD_KEY_ENV, type AiPreferences, type CloudStatus, type TextEngine } from "@/lib/ai/settings";
import { refreshDemoGenerator } from "@/lib/demos/generation-client";

const MODELS = Object.entries(CLOUD_TEXT_MODELS).map(([value, model]) => ({ value: value as CloudModel, label: model.label }));

const toForm = (p: AiPreferences) => ({
  textEngine: p.textEngine, cloudModel: p.cloudModel,
  monthlyCapUsd: p.monthlyCapUsd === null ? "" : String(p.monthlyCapUsd).replace(".", ","),
  perGenerationCapUsd: p.perGenerationCapUsd === null ? "" : String(p.perGenerationCapUsd).replace(".", ","),
});

const errorText = (error: unknown) => (error instanceof Error ? error.message : "Provedores indisponíveis.");
async function fetchProviders(): Promise<CloudStatus> {
  const response = await fetch("/api/demos/providers", { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Provedores indisponíveis.");
  return data.cloud;
}

/** Configurações › Provedores de IA (Fase 1F). Local é o padrão; a nuvem é paga por uso e nunca liga sozinha. */
export function AiProvidersCard({ index }: { index: number }) {
  const { notify } = useToast();
  const [status, setStatus] = useState<CloudStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<ReturnType<typeof toForm> | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const apply = (cloud: CloudStatus) => { setStatus(cloud); setForm(toForm(cloud.preferences)); };
  const reload = () => { setLoadError(null); fetchProviders().then(apply, (error) => setLoadError(errorText(error))); };
  useEffect(() => {
    fetchProviders().then((cloud) => { setStatus(cloud); setForm(toForm(cloud.preferences)); }, (error) => setLoadError(errorText(error)));
  }, []);
  // Link "Provedores" do gerador: a seção só existe depois do carregamento.
  const loaded = !!status;
  useEffect(() => {
    if (loaded && window.location.hash === "#provedores-ia") document.getElementById("provedores-ia")?.scrollIntoView({ block: "start" });
  }, [loaded]);

  const parseCap = (value: string, [min, max]: readonly [number, number], key: string, errs: Record<string, string>) => {
    if (!value.trim()) return null;
    const n = Number(value.trim().replace(",", "."));
    if (!Number.isFinite(n) || n < min || n > max) { errs[key] = `Entre ${formatUsd(min)} e ${formatUsd(max)}.`; return null; }
    return Math.round(n * 100) / 100;
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    const errs: Record<string, string> = {};
    const monthlyCapUsd = parseCap(form.monthlyCapUsd, CAP_LIMITS.monthly, "monthly", errs);
    const perGenerationCapUsd = parseCap(form.perGenerationCapUsd, CAP_LIMITS.perGeneration, "perGeneration", errs);
    if (!errs.monthly && !errs.perGeneration && monthlyCapUsd !== null && perGenerationCapUsd !== null && perGenerationCapUsd > monthlyCapUsd) errs.perGeneration = "Não pode passar do teto mensal.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setSaving(true);
    try {
      const response = await fetch("/api/demos/providers", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ textEngine: form.textEngine, cloudModel: form.cloudModel, monthlyCapUsd, perGenerationCapUsd }) });
      const data = await response.json();
      if (!response.ok) { notify({ kind: "error", title: "Preferências não salvas", description: data.error }); return; }
      setStatus(data.cloud);
      setForm(toForm(data.cloud.preferences));
      void refreshDemoGenerator();
      notify({ kind: "success", title: "Provedores de IA salvos", description: data.cloud.preferences.textEngine === "cloud" ? "Novas gerações usam a nuvem e pedem confirmação do custo, uma a uma." : "Novas gerações usam o Claude Code local (assinatura)." });
    } catch { notify({ kind: "error", title: "Preferências não salvas", description: "O servidor local não respondeu." }); }
    finally { setSaving(false); }
  };

  const cloudOff = status ? status.blockers.filter((reason) => !reason.startsWith("Defina o teto")) : [];
  return (
    <div id="provedores-ia" className="col-span-12 scroll-mt-24">
      <DashboardCard index={index} title="Provedores de IA" description="Quem escreve textos, design e código das demos. O Claude Code local é o padrão e usa a assinatura deste computador; a nuvem (API da Anthropic) é paga por uso e só liga com chave, tetos de gasto e confirmação de cada geração.">
        {loadError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-seam px-4 py-3 text-[13px] text-warn"><span className="mr-auto">{loadError}</span><Button size="sm" variant="secondary" onClick={reload}>Tentar de novo</Button></div>}
        {!loadError && (!status || !form) && <p className="text-[13px] text-ink-soft" role="status">Carregando provedores…</p>}
        {status && form && (
          <form onSubmit={save} noValidate className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <span className="text-[12.5px] font-semibold text-ink-soft">Motor de texto das demos</span>
              <Segmented<TextEngine> label="Motor de texto das demos" value={form.textEngine} onChange={(textEngine) => setForm({ ...form, textEngine })} options={[
                { value: "local", label: "Local · assinatura", title: "Claude Code deste computador" },
                { value: "cloud", label: "Nuvem · paga por uso", disabled: !status.keyConfigured, title: status.keyConfigured ? "API da Anthropic" : `Defina ${CLOUD_KEY_ENV} primeiro` },
              ]} />
              <p className="text-[12px] text-ink-faint">Imagens continuam pelo Codex da sua conta ChatGPT (sem API paga de imagens). Voltar para Local interrompe a nuvem antes da próxima chamada.</p>
            </div>
            <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-seam px-4 py-3 text-[13px] sm:grid-cols-3">
              <div><dt className="text-[12px] text-ink-faint">Chave da API</dt><dd className={status.keyConfigured ? "text-ink" : "text-warn"}>{status.keyConfigured ? "Configurada no servidor" : "Não configurada"}</dd></div>
              <div><dt className="text-[12px] text-ink-faint">Gasto real na nuvem neste mês</dt><dd className="text-ink">{formatUsd(status.monthSpentUsd)}{status.preferences.monthlyCapUsd !== null ? ` de ${formatUsd(status.preferences.monthlyCapUsd)}` : ""}</dd></div>
              <div><dt className="text-[12px] text-ink-faint">Custo típico por geração</dt><dd className="text-ink">{status.estimate.usd === null ? "Sem base ainda" : `~${formatUsd(status.estimate.usd)}`}</dd></div>
            </dl>
            {!status.keyConfigured && <p className="text-[12.5px] text-ink-soft">Para usar a nuvem, crie uma chave na sua conta da API da Anthropic e coloque em <code className="font-mono text-[12px]">{CLOUD_KEY_ENV}</code> no <code className="font-mono text-[12px]">.env.local</code> (desenvolvimento) ou no <code className="font-mono text-[12px]">sellora.env</code> do app (%APPDATA%\sellora, cifrado ao abrir). Reinicie o Sellora depois. A chave nunca aparece no navegador.</p>}
            <p className="text-[12px] text-ink-faint">{status.estimate.note} Pior caso teórico de uma tentativa: {formatUsd(status.worstCasePerAttemptUsd)}; o teto por geração interrompe antes. Preços conferidos em {status.pricesCheckedAt.split("-").reverse().join("/")}.</p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Field label="Modelo na nuvem" hint={`${formatUsd(CLOUD_TEXT_MODELS[form.cloudModel].price.input)} entrada / ${formatUsd(CLOUD_TEXT_MODELS[form.cloudModel].price.output)} saída por milhão de tokens. O local usa o modelo do Claude Code (padrão Sonnet 5.5).`}>
                {(f) => <Select<CloudModel> id={f.id} aria-describedby={f["aria-describedby"]} value={form.cloudModel} onValueChange={(cloudModel) => setForm({ ...form, cloudModel })} options={MODELS} />}
              </Field>
              <Field label="Teto mensal (US$)" hint={`De ${formatUsd(CAP_LIMITS.monthly[0])} a ${formatUsd(CAP_LIMITS.monthly[1])}. Somado só do gasto real na nuvem.`} error={errors.monthly}>
                {(f) => <TextInput {...f} inputMode="decimal" value={form.monthlyCapUsd} onChange={(e) => setForm({ ...form, monthlyCapUsd: e.target.value })} />}
              </Field>
              <Field label="Teto por geração (US$)" hint="Cada confirmação autoriza até este valor numa tentativa." error={errors.perGeneration}>
                {(f) => <TextInput {...f} inputMode="decimal" value={form.perGenerationCapUsd} onChange={(e) => setForm({ ...form, perGenerationCapUsd: e.target.value })} />}
              </Field>
            </div>
            {form.textEngine === "cloud" && cloudOff.length > 0 && <p role="alert" className="text-[12.5px] text-warn">{cloudOff.join(" ")}</p>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="submit" variant="primary" loading={saving}>Salvar provedores</Button>
            </div>
          </form>
        )}
      </DashboardCard>
    </div>
  );
}
