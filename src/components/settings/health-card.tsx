"use client";

import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { DashboardCard } from "@/components/ui/card";
import { StatusBadge } from "@/components/ui/dashboard-badge";
import { Segmented } from "@/components/ui/segmented";
import type { Tone } from "@/lib/constants";

/** Tipos espelhados do servidor (src/lib/health/checks.ts e src/lib/logging/logger.ts). */
type HealthLevel = "ok" | "aviso" | "erro" | "info";
interface HealthCheck { id: string; group: string; label: string; level: HealthLevel; detail: string; action?: string }
interface HealthReport { at: string; checks: HealthCheck[]; summary: Record<HealthLevel, number> }
interface LogEntry { at: string; level: "info" | "warn" | "error"; source: string; event: string; message?: string; error?: { name: string; message: string; code?: string } }
type LogFilter = "error" | "warn" | "info";

const LEVEL: Record<HealthLevel, { tone: Tone; label: string }> = {
  ok: { tone: "mint", label: "Ok" },
  aviso: { tone: "warn", label: "Atenção" },
  erro: { tone: "danger", label: "Problema" },
  info: { tone: "ghost", label: "Info" },
};
const LOG_TONE: Record<LogEntry["level"], Tone> = { error: "danger", warn: "warn", info: "ghost" };
const LOG_LABEL: Record<LogEntry["level"], string> = { error: "Erro", warn: "Aviso", info: "Info" };
const GROUPS: [string, string][] = [["aplicativo", "Aplicativo"], ["armazenamento", "Armazenamento"], ["ferramentas", "Ferramentas locais"], ["rede", "Rede"], ["tarefas", "Tarefas e erros"]];
const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "medium" });

async function getJson<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-store" });
  } catch {
    throw new Error("O servidor local não respondeu.");
  }
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(body.error || `Falha (HTTP ${res.status}).`);
  return body;
}

/** Saúde do app local e registros técnicos recentes (Fase 3C). Só leitura. */
export function HealthCard({ index }: { index: number }) {
  const [report, setReport] = useState<HealthReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [logFilter, setLogFilter] = useState<LogFilter>("warn");
  const [logs, setLogs] = useState<{ dir: string; entries: LogEntry[] } | null>(null);
  const [logError, setLogError] = useState<string | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    setError(null);
    try {
      setReport(await getJson<HealthReport>("/api/health"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setChecking(false);
    }
  }, []);

  const loadLogs = useCallback(async (level: LogFilter) => {
    setLogError(null);
    try {
      setLogs(await getJson<{ dir: string; entries: LogEntry[] }>(`/api/logs?nivel=${level}&limite=30&dias=7`));
    } catch (e) {
      setLogError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    // Primeira verificação ao abrir; as próximas só pelo botão.
    const timer = window.setTimeout(() => {
      void check();
      void loadLogs("warn");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [check, loadLogs]);

  const summary = report?.summary;
  const headline = !summary ? null : summary.erro ? { tone: "danger" as Tone, label: `${summary.erro} problema(s)` } : summary.aviso ? { tone: "warn" as Tone, label: `${summary.aviso} ponto(s) de atenção` } : { tone: "mint" as Tone, label: "Tudo certo" };

  return (
    <DashboardCard
      index={index}
      className="col-span-12 scroll-mt-24"
      title="Saúde do sistema"
      description="O que o app precisa neste computador: pastas, espaço, ferramentas locais, internet e tarefas. Só leitura."
      actions={
        <Button size="sm" variant="secondary" onClick={() => { void check(); void loadLogs(logFilter); }} loading={checking} disabled={checking}>
          <RefreshCw aria-hidden /> Verificar de novo
        </Button>
      }
    >
      <div id="saude" />
      <div className="flex flex-wrap items-center gap-3 text-[13px]" aria-live="polite">
        {headline && <StatusBadge tone={headline.tone} label={headline.label} />}
        {report && <span className="text-ink-faint">Verificado em {dateTime.format(new Date(report.at))}</span>}
        {checking && !report && <span className="text-ink-faint">Verificando… (o Claude Code pode levar alguns segundos)</span>}
        {error && <span className="text-danger">{error}</span>}
      </div>

      {report && (
        <div className="mt-4 grid grid-cols-1 gap-x-8 gap-y-5 lg:grid-cols-2">
          {GROUPS.map(([group, title]) => {
            const items = report.checks.filter((c) => c.group === group);
            if (!items.length) return null;
            return (
              <section key={group} aria-label={title} className="min-w-0">
                <h3 className="mb-1.5 text-[12px] font-semibold tracking-wide text-ink-faint uppercase">{title}</h3>
                <ul className="flex flex-col divide-y divide-[var(--seam)]">
                  {items.map((c) => (
                    <li key={c.id} className="flex items-start gap-3 py-2.5">
                      <StatusBadge size="sm" tone={LEVEL[c.level].tone} label={LEVEL[c.level].label} className="mt-0.5 w-[80px] shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[13.5px] font-semibold text-ink">{c.label}</p>
                        <p className="text-[12.5px] break-words text-ink-soft">{c.detail}</p>
                        {c.action && <p className="mt-0.5 text-[12.5px] text-ink">{c.action}</p>}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <section aria-label="Registros recentes" className="mt-6 border-t border-[var(--seam)] pt-4">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-semibold text-ink">Registros recentes</h3>
          <Segmented<LogFilter>
            label="Nível dos registros"
            value={logFilter}
            onChange={(v) => { setLogFilter(v); void loadLogs(v); }}
            options={[{ value: "error", label: "Erros" }, { value: "warn", label: "Avisos e erros" }, { value: "info", label: "Tudo" }]}
          />
        </div>
        {logError && <p className="text-[12.5px] text-danger">{logError}</p>}
        {logs && logs.entries.length === 0 && <p className="text-[12.5px] text-ink-soft">Nada registrado neste nível nos últimos 7 dias.</p>}
        {logs && logs.entries.length > 0 && (
          <ul className="flex flex-col divide-y divide-[var(--seam)]">
            {logs.entries.map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2 text-[12.5px]">
                <span className="w-[150px] shrink-0 text-ink-faint tnum">{dateTime.format(new Date(e.at))}</span>
                <StatusBadge size="sm" tone={LOG_TONE[e.level]} label={LOG_LABEL[e.level]} />
                <span className="min-w-0 flex-1 basis-[240px] break-words text-ink-soft">
                  <b className="font-semibold text-ink">{e.source}</b> · {e.event.replace(/_/g, " ")}
                  {e.message ? ` — ${e.message}` : ""}
                  {e.error ? ` — ${e.error.message}${e.error.code ? ` (${e.error.code})` : ""}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        {logs && <p className="mt-2 break-all text-[12px] text-ink-faint">Arquivos (14 dias, sem segredos): {logs.dir}</p>}
      </section>
    </DashboardCard>
  );
}
