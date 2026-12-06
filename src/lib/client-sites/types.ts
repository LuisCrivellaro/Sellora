import { z } from "zod";

/**
 * Site final do cliente (depois da venda): versões imutáveis guardadas no Sellora, checklist antes de publicar,
 * aprovação do cliente e conferência do endereço publicado à mão. Tipos compartilhados entre servidor e interface:
 * nada aqui importa módulos de Node.
 */

/** Itens do checklist pré-publicação (docs/CLIENT_WEBSITES.md §6). A aprovação do cliente fica à parte. */
export const CHECKLIST_ITEMS = [
  { id: "cta", label: "Chamada principal testada", hint: "WhatsApp, telefone ou formulário abrem certo no celular e no computador." },
  { id: "form", label: "Formulário com confirmação real", hint: "Se houver formulário: envia de verdade e mostra sucesso honesto. Sem formulário, marque." },
  { id: "facts", label: "Dados confirmados pelo cliente", hint: "Horários, endereço, mapa, preços e prazos." },
  { id: "licenses", label: "Licenças das imagens, fontes e scripts", hint: "Nada copiado de referência; licença registrada." },
  { id: "seo", label: "Título, descrição, favicon e compartilhamento", hint: "Título e meta únicos, Open Graph, favicon, canonical; sitemap se tiver várias páginas." },
  { id: "links", label: "Links e página 404", hint: "Links internos e externos funcionando." },
  { id: "legal", label: "Privacidade e LGPD quando coleta dados", hint: "Rastreamento só com consentimento quando aplicável." },
  { id: "responsive", label: "Celular, tablet, computador e teclado", hint: "360, 768 e 1440 px sem rolagem lateral; foco visível; contraste; movimento reduzido." },
  { id: "performance", label: "Desempenho medido e anotado", hint: "Lighthouse ou auditoria do Sellora, com data; sem inventar nota." },
] as const;
export type ChecklistId = (typeof CHECKLIST_ITEMS)[number]["id"];
export const CHECKLIST_IDS = CHECKLIST_ITEMS.map((item) => item.id) as [ChecklistId, ...ChecklistId[]];

const iso = z.iso.datetime({ offset: true });
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a data no formato AAAA-MM-DD.");
export const projectIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

export const siteVersionFileSchema = z.object({
  path: z.string().min(1).max(200),
  size: z.number().int().min(0),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();
export type SiteVersionFile = z.infer<typeof siteVersionFileSchema>;

export const clientApprovalSchema = z.object({
  /** Data em que o cliente aprovou esta versão (AAAA-MM-DD). */
  on: calendarDate,
  /** Como a aprovação foi obtida (ex.: "WhatsApp em 06/12, print guardado"). */
  evidence: z.string().trim().min(5, "Diga como o cliente aprovou (ex.: WhatsApp em 06/12, print guardado).").max(200),
}).strict();
export type ClientApproval = z.infer<typeof clientApprovalSchema>;

export const versionReviewSchema = z.object({
  checklist: z.partialRecord(z.enum(CHECKLIST_IDS), z.boolean()),
  approval: clientApprovalSchema.nullable(),
  note: z.string().trim().max(300),
}).strict();
export type VersionReviewInput = z.input<typeof versionReviewSchema>;

export const siteVersionSchema = z.object({
  id: z.uuid(),
  number: z.number().int().min(1),
  createdAt: iso,
  source: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("demo"), siteId: z.uuid() }).strict(),
    z.object({ kind: z.literal("zip"), fileName: z.string().max(120) }).strict(),
  ]),
  files: z.array(siteVersionFileSchema).min(1),
  totalBytes: z.number().int().min(0),
  checklist: z.partialRecord(z.enum(CHECKLIST_IDS), z.boolean()),
  approval: clientApprovalSchema.nullable(),
  note: z.string().max(300),
  reviewedAt: iso.nullable(),
}).strict();
export type SiteVersion = z.infer<typeof siteVersionSchema>;

export const PUBLICATION_HEALTH = ["ok", "mismatch", "unreachable"] as const;
export type PublicationCheckHealth = (typeof PUBLICATION_HEALTH)[number];

export const fileCheckSchema = z.object({
  path: z.string().max(200),
  url: z.string().max(2000),
  result: z.enum(PUBLICATION_HEALTH),
  status: z.number().int().nullable(),
}).strict();
export type FileCheck = z.infer<typeof fileCheckSchema>;

/** Última conferência do endereço publicado. "ok" só quando os arquivos baixados batem byte a byte com a versão. */
export const publicationCheckSchema = z.object({
  versionId: z.uuid(),
  versionNumber: z.number().int().min(1),
  url: z.url(),
  checkedAt: iso,
  health: z.enum(PUBLICATION_HEALTH),
  files: z.array(fileCheckSchema).max(10),
}).strict();
export type PublicationCheck = z.infer<typeof publicationCheckSchema>;

export const clientSiteRecordSchema = z.object({
  version: z.literal(1),
  projectId: projectIdSchema,
  owner: z.string().min(1).max(200),
  versions: z.array(siteVersionSchema).max(100),
  /** Última conferência feita (qualquer resultado). */
  lastCheck: publicationCheckSchema.nullable(),
  /** Última conferência que deu certo: a versão que está no ar comprovadamente. */
  published: publicationCheckSchema.nullable(),
  createdAt: iso,
  updatedAt: iso,
}).strict();
export type ClientSiteRecord = z.infer<typeof clientSiteRecordSchema>;

/** O que a interface recebe: o registro sem o dono. */
export type ClientSiteView = Omit<ClientSiteRecord, "owner">;

/** Limites de importação. O proxy do Next guarda até 30 MB do corpo (next.config.ts); o ZIP fica abaixo disso. */
export const MAX_ZIP_BYTES = 25 * 1024 * 1024;
export const MAX_SITE_FILES = 300;
export const MAX_FILE_BYTES = 15 * 1024 * 1024;
export const MAX_SITE_BYTES = 60 * 1024 * 1024;

export const checklistDone = (version: Pick<SiteVersion, "checklist">) => CHECKLIST_IDS.filter((id) => version.checklist[id]).length;
