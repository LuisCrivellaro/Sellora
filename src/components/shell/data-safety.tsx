"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlay";
import { runAutoBackupIfDue } from "@/lib/backup/client";
import { startFreshAfterRecovery, useStore } from "@/lib/data/store";

const REASON: Record<string, string> = {
  unreadable: "O arquivo de dados está corrompido (JSON ilegível).",
  invalid: "Os dados têm um formato diferente do esperado por esta versão.",
  unavailable: "O armazenamento deste navegador está bloqueado.",
};

/**
 * Dados locais ilegíveis: explica o que aconteceu e oferece as saídas. Nada é gravado
 * por cima do original até o usuário restaurar um backup ou decidir começar uma base nova.
 */
export function RecoveryBanner() {
  const { recovery } = useStore();
  const [downloaded, setDownloaded] = useState(false);
  const [confirm, setConfirm] = useState(false);
  if (!recovery) return null;

  const download = () => {
    const blob = new Blob([recovery.raw ?? ""], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sellora-dados-ilegiveis-${recovery.detectedAt.slice(0, 19).replace(/:/g, "-")}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setDownloaded(true);
  };
  // Sem cópia guardada no navegador, só libera começar do zero depois do download.
  const canStartFresh = !!recovery.copyKey || downloaded || recovery.raw === null;

  return (
    <div role="alert" className="mt-3 rounded-2xl border border-[rgba(217,103,123,0.4)] bg-[rgba(217,103,123,0.08)] px-4 py-3 text-[13px] text-ink">
      <p className="font-semibold">Os dados salvos não puderam ser abertos. Nada foi apagado.</p>
      <p className="mt-1 text-ink-soft">
        {REASON[recovery.reason]}{" "}
        {recovery.copyKey
          ? "Uma cópia do conteúdo original foi guardada à parte neste navegador e entra nos próximos backups."
          : recovery.raw !== null
            ? "Não houve espaço para guardar uma cópia à parte: baixe o arquivo antes de qualquer outra ação."
            : ""}{" "}
        As alterações feitas agora não são gravadas até você escolher uma saída.
      </p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" asChild>
          <Link href="/configuracoes#backups">Restaurar um backup</Link>
        </Button>
        {recovery.raw !== null && (
          <Button size="sm" variant="secondary" onClick={download}>
            Baixar dados originais
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => setConfirm(true)} disabled={!canStartFresh} title={canStartFresh ? undefined : "Baixe os dados originais antes."}>
          Começar base nova
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Começar uma base nova?"
        description={
          recovery.copyKey
            ? "O app passa a gravar uma base vazia. O conteúdo ilegível continua guardado à parte neste navegador e pode ser enviado para análise."
            : "O app passa a gravar uma base vazia e o conteúdo ilegível deixa de existir neste navegador. Confirme que você baixou o arquivo."
        }
        confirmLabel="Começar base nova"
        onConfirm={() => startFreshAfterRecovery()}
      />
    </div>
  );
}

const CHECK_EVERY_MS = 30 * 60_000;

/** Faz o backup automático quando vencido: ao abrir o app e a cada 30 minutos com ele aberto. */
export function AutoBackup() {
  const { status, recovery } = useStore();
  useEffect(() => {
    if (status !== "ready" || recovery) return;
    let cancelled = false;
    const run = () => {
      if (cancelled) return;
      runAutoBackupIfDue().catch((error: Error) => console.warn(`[backup] automático não concluído: ${error.message}`));
    };
    const first = window.setTimeout(run, 5_000);
    const timer = window.setInterval(run, CHECK_EVERY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [status, recovery]);
  return null;
}
