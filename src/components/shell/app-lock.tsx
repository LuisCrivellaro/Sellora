"use client";

import { LockKeyhole } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Field, TextInput } from "@/components/ui/field";
import { broadcastLock, getLockState, lockApp, LOCK_CHANNEL, lockHint, LockRequestError, setLockHint, unlockApp, type LockState } from "@/lib/security/lock-client";
import { LogoMark } from "./logo";

/**
 * Bloqueio local opcional (Fase 3F). Antes de montar o painel (e de carregar o CRM), confere no servidor
 * local se o bloqueio está ligado e se esta sessão já foi desbloqueada. Bloqueado, só a tela do PIN
 * existe na página. Ao bloquear de novo (botão ou inatividade) o painel é desmontado: um formulário
 * aberto e não salvo se perde, como numa sessão expirada.
 */

type Phase = "checking" | "open" | "locked" | "unavailable";

interface AppLockApi {
  /** Bloqueio ligado neste computador. */
  enabled: boolean;
  idleMinutes: number;
  lockNow: () => Promise<void>;
  /** Relê o estado (depois de configurar no cartão de Configurações). */
  refresh: () => Promise<void>;
}

const AppLockContext = createContext<AppLockApi>({ enabled: false, idleMinutes: 0, lockNow: async () => undefined, refresh: async () => undefined });
export const useAppLock = () => useContext(AppLockContext);

const ACTIVITY_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

export function AppLockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [state, setState] = useState<LockState | null>(null);

  const refresh = useCallback(async () => {
    try {
      const next = await getLockState();
      setLockHint(next.enabled);
      setState(next);
      setPhase(next.enabled && !next.unlocked ? "locked" : "open");
    } catch (error) {
      // Fora do computador local (deploy com login) o bloqueio não existe; servidor fora com o bloqueio
      // ligado neste aparelho: não mostra dados sem confirmar, oferece tentar de novo.
      const status = error instanceof LockRequestError ? error.status : 0;
      if (status === 403 || !lockHint()) {
        setState(null);
        setPhase("open");
      } else setPhase("unavailable");
    }
  }, []);

  const lockNow = useCallback(async () => {
    setPhase("locked");
    broadcastLock("locked");
    await lockApp().catch(() => undefined);
  }, []);

  useEffect(() => {
    // Estado inicial vem do servidor local (efeito de sincronização com sistema externo).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // Outras janelas do app: bloquear vale para todas; desbloquear ou configurar faz reler o estado.
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(LOCK_CHANNEL);
      channel.onmessage = (event) => {
        if (event.data === "locked") setPhase((p) => (p === "open" && state?.enabled ? "locked" : p));
        else void refresh();
      };
    } catch {
      /* sem BroadcastChannel */
    }
    return () => channel?.close();
  }, [refresh, state?.enabled]);

  // Bloqueio automático por inatividade.
  const idleMinutes = state?.enabled ? state.idleMinutes : 0;
  const last = useRef(0);
  useEffect(() => {
    if (phase !== "open" || !idleMinutes) return;
    last.current = Date.now();
    const touch = () => (last.current = Date.now());
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, touch, { passive: true, capture: true });
    const timer = window.setInterval(() => {
      if (Date.now() - last.current >= idleMinutes * 60_000) void lockNow();
    }, 10_000);
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, touch, { capture: true });
      window.clearInterval(timer);
    };
  }, [phase, idleMinutes, lockNow]);

  const api = useMemo<AppLockApi>(() => ({ enabled: !!state?.enabled, idleMinutes, lockNow, refresh }), [state?.enabled, idleMinutes, lockNow, refresh]);

  if (phase === "checking") return <div className="min-h-dvh" aria-busy="true" />;
  if (phase === "unavailable") return <LockUnavailable onRetry={() => void refresh()} />;
  if (phase === "locked")
    return (
      <LockScreen
        state={state}
        onUnlocked={() => {
          broadcastLock("unlocked");
          void refresh();
        }}
      />
    );
  return <AppLockContext.Provider value={api}>{children}</AppLockContext.Provider>;
}

function LockFrame({ children }: { children: ReactNode }) {
  return (
    <main id="conteudo" className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="facade w-full max-w-[400px] p-6 sm:p-7">
        <div className="mb-5 flex items-center gap-2.5">
          <LogoMark className="size-7" />
          <span className="text-[15px] font-bold tracking-[-0.01em] text-ink">Sellora</span>
        </div>
        {children}
      </div>
    </main>
  );
}

function LockUnavailable({ onRetry }: { onRetry: () => void }) {
  return (
    <LockFrame>
      <h1 className="text-[20px] font-bold text-ink">Verificando o bloqueio</h1>
      <p className="mt-2 text-[13.5px] text-ink-soft">O servidor local não respondeu, e o bloqueio está ligado neste computador. Os dados só aparecem depois da confirmação.</p>
      <Button className="mt-5" variant="primary" onClick={onRetry}>
        Tentar de novo
      </Button>
    </LockFrame>
  );
}

function LockScreen({ state, onUnlocked }: { state: LockState | null; onUnlocked: () => void }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<HTMLInputElement>(null);
  const waiting = waitUntil > now;

  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => {
    if (!waitUntil) return;
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [waitUntil]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin || busy || waiting) {
      if (!pin) setError("Digite o PIN.");
      inputRef.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await unlockApp(pin);
      onUnlocked();
    } catch (err) {
      const failure = err instanceof LockRequestError ? err : new LockRequestError("Não foi possível desbloquear.", 0);
      setError(failure.message);
      if (failure.retryAfterMs) {
        setNow(Date.now());
        setWaitUntil(Date.now() + failure.retryAfterMs);
      }
      setPin("");
      setBusy(false);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const seconds = Math.ceil((waitUntil - now) / 1000);

  return (
    <LockFrame>
      <div className="flex items-center gap-2 text-ink-soft">
        <LockKeyhole className="size-4" aria-hidden />
        <span className="text-[12.5px] font-semibold">Bloqueado neste computador</span>
      </div>
      <h1 className="mt-2 text-[22px] font-bold tracking-[-0.02em] text-ink">Digite o PIN para continuar</h1>
      {state?.unreadable ? (
        <p role="alert" className="mt-3 text-[13.5px] text-danger">
          O arquivo do bloqueio não pôde ser lido. Para remover o bloqueio, feche o Sellora e apague <code className="break-all">{state.file}</code>. Os dados do CRM não são afetados.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-5 flex flex-col gap-4" noValidate>
          <Field label="PIN" error={error ?? undefined} hint={waiting ? `Aguarde ${seconds} s para tentar de novo.` : undefined}>
            {(p) => (
              <TextInput
                {...p}
                ref={inputRef}
                type="password"
                autoComplete="current-password"
                value={pin}
                onChange={(e) => {
                  setPin(e.target.value);
                  if (error) setError(null);
                }}
                disabled={busy}
              />
            )}
          </Field>
          <Button type="submit" variant="primary" loading={busy} disabled={waiting}>
            Desbloquear
          </Button>
        </form>
      )}
      <details className="mt-5 text-[12.5px] text-ink-soft">
        <summary className="cursor-pointer font-semibold text-ink-soft hover:text-ink">Esqueci o PIN</summary>
        <p className="mt-2">
          O PIN não fica guardado e não pode ser recuperado pelo app. Para tirar o bloqueio, feche o Sellora e apague o arquivo{" "}
          <code className="break-all text-ink">{state?.file ?? "security/app-lock.json, na pasta de dados do app"}</code>. Seus leads, backups e demos continuam onde estão.
        </p>
      </details>
    </LockFrame>
  );
}
