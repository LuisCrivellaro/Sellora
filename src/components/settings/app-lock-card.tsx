"use client";

import { LockKeyhole } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAppLock } from "@/components/shell/app-lock";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/dashboard-badge";
import { Field, TextInput } from "@/components/ui/field";
import { Segmented } from "@/components/ui/segmented";
import { useToast } from "@/components/ui/toast";
import { broadcastLock, configureAppLock, disableAppLock, getLockState, IDLE_CHOICES, LockRequestError, setLockHint, type LockState } from "@/lib/security/lock-client";

type Idle = (typeof IDLE_CHOICES)[number]["value"];
type Load = { state: "loading" } | { state: "ready"; data: LockState } | { state: "unavailable"; message: string };

const idleLabel = (minutes: number) => (minutes ? `depois de ${IDLE_CHOICES.find((c) => c.value === String(minutes))?.label ?? `${minutes} min`} sem uso` : "só quando você pedir");
const PIN_MIN = 4;

/**
 * Configurações › Bloqueio do app (Fase 3F). Bloqueio de tela opcional deste computador: PIN guardado só
 * como hash, bloqueio automático por inatividade e "Bloquear agora". Não cifra os dados (dito na tela).
 */
export function AppLockCard({ index }: { index: number }) {
  const { notify } = useToast();
  const lock = useAppLock();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [form, setForm] = useState({ current: "", pin: "", confirm: "", idle: "15" as Idle });
  const [errors, setErrors] = useState<Partial<Record<"current" | "pin" | "confirm", string>>>({});
  const [busy, setBusy] = useState<"save" | "disable" | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  /** Leva o foco ao primeiro campo com erro depois de renderizar a mensagem. */
  const focusFirstError = () => window.requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());

  const read = useCallback(async () => {
    try {
      const data = await getLockState();
      setLoad({ state: "ready", data });
      setForm((f) => ({ ...f, idle: (data.enabled ? String(data.idleMinutes) : f.idle) as Idle }));
    } catch (error) {
      setLoad({ state: "unavailable", message: (error as Error).message });
    }
  }, []);

  useEffect(() => {
    // Estado vem do servidor local (sincronização com sistema externo).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void read();
  }, [read]);

  const enabled = load.state === "ready" && load.data.enabled;
  const set = (key: keyof typeof form, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (key in errors) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const after = async (title: string, description: string) => {
    setForm((f) => ({ ...f, current: "", pin: "", confirm: "" }));
    setErrors({});
    await read();
    await lock.refresh();
    broadcastLock("changed");
    notify({ kind: "success", title, description });
  };

  const fail = (error: unknown, field: "current" | "pin") => {
    const message = error instanceof LockRequestError ? error.message : "Não foi possível salvar. Nada foi alterado.";
    if (error instanceof LockRequestError && error.status === 401) {
      setErrors({ current: message });
      focusFirstError();
    } else if (error instanceof LockRequestError && error.status === 400) {
      setErrors({ [field]: message });
      focusFirstError();
    } else notify({ kind: "error", title: "Bloqueio não alterado", description: message });
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (enabled && !form.current) errs.current = "Digite o PIN atual.";
    if (!enabled || form.pin || form.confirm) {
      if (form.pin.length < PIN_MIN) errs.pin = `Pelo menos ${PIN_MIN} caracteres.`;
      else if (form.pin.trim() !== form.pin) errs.pin = "Sem espaço no começo ou no fim.";
      if (!errs.pin && form.confirm !== form.pin) errs.confirm = "Os dois PINs não são iguais.";
    }
    setErrors(errs);
    if (Object.keys(errs).length) {
      focusFirstError();
      return;
    }
    setBusy("save");
    try {
      const idleMinutes = Number(form.idle);
      await configureAppLock({ pin: form.pin || undefined, currentPin: enabled ? form.current : undefined, idleMinutes });
      setLockHint(true);
      await after(enabled ? "Bloqueio atualizado" : "Bloqueio ligado", `O app pede o PIN ao abrir e ${idleLabel(idleMinutes)}.`);
    } catch (error) {
      fail(error, "pin");
    } finally {
      setBusy(null);
    }
  };

  const disable = async () => {
    if (!form.current) {
      setErrors({ current: "Digite o PIN atual para desligar." });
      focusFirstError();
      return;
    }
    setBusy("disable");
    try {
      await disableAppLock(form.current);
      setLockHint(false);
      await after("Bloqueio desligado", "O app abre sem pedir PIN neste computador.");
    } catch (error) {
      fail(error, "current");
    } finally {
      setBusy(null);
    }
  };

  return (
    <DashboardCard
      index={index}
      className="col-span-12 scroll-mt-24"
      title="Bloqueio do app"
      description="Opcional. Pede um PIN ao abrir o Sellora e depois de um tempo sem uso, para ninguém mexer no CRM enquanto você está fora."
      actions={
        enabled ? (
          <Button size="sm" variant="secondary" onClick={() => void lock.lockNow()}>
            <LockKeyhole aria-hidden /> Bloquear agora
          </Button>
        ) : undefined
      }
    >
      <div id="bloqueio" className="flex flex-col gap-4">
        {load.state === "loading" && <p className="text-[13px] text-ink-soft">Lendo o estado do bloqueio…</p>}
        {load.state === "unavailable" && <p className="text-[13px] text-ink-soft">Indisponível: {load.message} O bloqueio existe só no aplicativo local deste computador.</p>}
        {load.state === "ready" && (
          <>
            <div className="flex flex-wrap items-center gap-2.5">
              <StatusBadge tone={enabled ? "mint" : "ghost"} label={enabled ? "Ligado" : "Desligado"} />
              <span className="text-[13px] text-ink-soft">{enabled ? `Pede o PIN ao abrir e ${idleLabel(load.data.idleMinutes)}.` : "O app abre direto neste computador."}</span>
            </div>
            <p className="max-w-[760px] text-[12.5px] text-ink-faint">
              É um bloqueio de tela: não cifra os dados. Quem entra na sua conta do sistema ainda consegue abrir os arquivos. O PIN não é guardado, só um hash; se você esquecer, feche o app e apague{" "}
              <code className="break-all text-ink-soft">{load.data.file}</code> (os dados não são afetados). Depois de 5 PINs errados, o app espera antes de aceitar outra tentativa.
            </p>

            <form ref={formRef} onSubmit={save} noValidate className="grid grid-cols-1 gap-4 sm:grid-cols-6">
              {enabled && (
                <Field label="PIN atual" error={errors.current} className="sm:col-span-2">
                  {(p) => <TextInput {...p} type="password" autoComplete="current-password" value={form.current} onChange={(e) => set("current", e.target.value)} />}
                </Field>
              )}
              <Field label={enabled ? "Novo PIN" : "PIN"} optional={enabled} hint={enabled ? "Deixe vazio para manter o atual." : `Pelo menos ${PIN_MIN} caracteres (números ou texto).`} error={errors.pin} className="sm:col-span-2">
                {(p) => <TextInput {...p} type="password" autoComplete="new-password" value={form.pin} onChange={(e) => set("pin", e.target.value)} />}
              </Field>
              <Field label={enabled ? "Confirmar novo PIN" : "Confirmar PIN"} optional={enabled} error={errors.confirm} className="sm:col-span-2">
                {(p) => <TextInput {...p} type="password" autoComplete="new-password" value={form.confirm} onChange={(e) => set("confirm", e.target.value)} />}
              </Field>
              <div className="flex flex-col gap-1.5 sm:col-span-6">
                <span className="text-[12.5px] font-semibold text-ink-soft">
                  Bloquear sozinho depois de
                </span>
                <Segmented<Idle> className="self-start" label="Bloquear sozinho depois de" value={form.idle} onChange={(v) => setForm((f) => ({ ...f, idle: v }))} options={IDLE_CHOICES.map((c) => ({ value: c.value, label: c.label }))} />
                <span className="text-[12px] text-ink-faint">Ao bloquear, um formulário aberto e não salvo se perde.</span>
              </div>
              <div className="flex flex-wrap gap-2 sm:col-span-6">
                <Button type="submit" variant="primary" size="sm" loading={busy === "save"} disabled={!!busy}>
                  {enabled ? "Salvar alterações" : "Ligar bloqueio"}
                </Button>
                {enabled && (
                  <Button type="button" variant="ghost" size="sm" className="text-danger hover:text-danger" onClick={() => void disable()} loading={busy === "disable"} disabled={!!busy}>
                    Desligar bloqueio
                  </Button>
                )}
              </div>
            </form>
          </>
        )}
      </div>
    </DashboardCard>
  );
}
