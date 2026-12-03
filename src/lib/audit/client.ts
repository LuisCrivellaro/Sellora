"use client";

import type { AuditReport, AuditSummary, ComparisonReport, ComparisonSummary } from "./types";

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
  } catch {
    throw new Error("O servidor local não respondeu.");
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) throw new Error(body.error || `Falha na auditoria (HTTP ${res.status}).`);
  return body;
}

export const listLeadAudits = (leadId: string) => call<{ audits: AuditSummary[]; running: boolean }>(`/api/audits?leadId=${encodeURIComponent(leadId)}`);
/** Todas as auditorias, mais recentes primeiro (fila do dia). */
export const listAllAudits = () => call<{ audits: AuditSummary[]; running: boolean }>("/api/audits");
export const getAudit = (id: string) => call<{ report: AuditReport }>(`/api/audits/${encodeURIComponent(id)}`).then((r) => r.report);
export const startAudit = (url: string, leadId: string) =>
  call<{ report: AuditReport }>("/api/audits", { method: "POST", body: JSON.stringify({ url, leadId }) }).then((r) => r.report);
export const shotUrl = (id: string, name: string) => `/api/audits/${encodeURIComponent(id)}/shots/${encodeURIComponent(name)}`;

/* Comparação antes/depois (1B) */
export const listSiteComparisons = (leadId: string, siteId: string) =>
  call<{ comparisons: ComparisonSummary[]; running: boolean }>(`/api/comparisons?leadId=${encodeURIComponent(leadId)}&siteId=${encodeURIComponent(siteId)}`);
export const getComparison = (id: string) => call<{ report: ComparisonReport }>(`/api/comparisons/${encodeURIComponent(id)}`).then((r) => r.report);
/** Avisa os painéis de auditoria do lead que há relatório novo (a comparação pode auditar o site atual). */
export const AUDITS_CHANGED = "sellora:audits-changed";
export const startComparison = (input: { siteId: string; leadId: string; url: string | null; freshBefore?: boolean }) =>
  call<{ report: ComparisonReport }>("/api/comparisons", { method: "POST", body: JSON.stringify(input) }).then((r) => {
    if (r.report.before && !r.report.before.reused) window.dispatchEvent(new CustomEvent(AUDITS_CHANGED, { detail: { leadId: input.leadId } }));
    return r.report;
  });
export const comparisonShotUrl = (id: string, name: string) => `/api/comparisons/${encodeURIComponent(id)}/shots/${encodeURIComponent(name)}`;
