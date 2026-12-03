"use client";

import type { AuditReport, AuditSummary } from "./types";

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
export const getAudit = (id: string) => call<{ report: AuditReport }>(`/api/audits/${encodeURIComponent(id)}`).then((r) => r.report);
export const startAudit = (url: string, leadId: string) =>
  call<{ report: AuditReport }>("/api/audits", { method: "POST", body: JSON.stringify({ url, leadId }) }).then((r) => r.report);
export const shotUrl = (id: string, name: string) => `/api/audits/${encodeURIComponent(id)}/shots/${encodeURIComponent(name)}`;
