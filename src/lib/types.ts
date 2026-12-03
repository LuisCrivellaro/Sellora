/** Entidades do domínio Sellora. Datas em ISO 8601 (string) para serialização simples. */

export type ID = string;

export type LeadSource = "google_maps" | "instagram" | "indicacao" | "manual" | "outros" | "prospeccao_ia";

export type LeadStage =
  | "novo"
  | "qualificado"
  | "contatado"
  | "respondeu"
  | "diagnostico"
  | "proposta"
  | "negociacao"
  | "ganho"
  | "perdido";

export type Priority = "baixa" | "media" | "alta";

export type WebsiteSituation = "sem_site" | "desatualizado" | "sem_mobile" | "adequado";

/** Temperatura é derivada da etapa (ver lib/metrics/leads.ts), nunca digitada. */
export type LeadTemperature = "frio" | "morno" | "quente" | "convertido";

export type Segment = "restaurantes" | "saude" | "beleza" | "servicos" | "comercio" | "outros";

export interface Lead {
  /** Uma demo por estabelecimento; edição da mensagem revoga a aprovação. */
  demo?: import("./demos/model").LeadDemo | null;
  id: ID;
  name: string;
  segment: Segment;
  city: string;
  uf: string;
  source: LeadSource;
  website: string | null;
  websiteSituation: WebsiteSituation;
  stage: LeadStage;
  priority: Priority;
  phone: string;
  email: string;
  instagram: string;
  potentialValue: number;
  lastContactAt: string | null;
  nextAction: string;
  nextActionAt: string | null;
  notes: string;
  clientId: ID | null;
  lostReason: string;
  createdAt: string;
  updatedAt: string;
}

export type ActivityType = "ligacao" | "whatsapp" | "email" | "visita" | "reuniao" | "nota" | "follow_up" | "etapa";

export interface Activity {
  id: ID;
  leadId: ID | null;
  clientId: ID | null;
  projectId: ID | null;
  type: ActivityType;
  description: string;
  dueAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export type ClientStatus = "ativo" | "aguardando_cliente" | "pausado" | "encerrado";

export interface Client {
  id: ID;
  leadId: ID | null;
  name: string;
  segment: Segment;
  city: string;
  uf: string;
  contactName: string;
  phone: string;
  email: string;
  status: ClientStatus;
  siteUrl: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * "briefing" = briefing pendente; "entrega" = entregue (ids antigos preservados para não migrar dados).
 */
export type ProjectStage =
  | "briefing"
  | "briefing_recebido"
  | "planejamento"
  | "design"
  | "desenvolvimento"
  | "revisao"
  | "aprovacao"
  | "publicacao"
  | "entrega";

export type SiteType = "landing" | "institucional" | "personalizado";

export interface ProjectTask {
  id: ID;
  title: string;
  stage: ProjectStage;
  done: boolean;
  doneAt: string | null;
}

/** Situação do site vendido (Fase 2A). */
export type SitePublicationStatus = "em_preparacao" | "publicado" | "suspenso" | "encerrado";
export type SiteCostRecurrence = "unico" | "mensal" | "anual";
export type SiteCostCategory = "hospedagem" | "dominio" | "ferramentas" | "terceiros" | "outros";

/** Custo do site pago pela Sellora (hospedagem, domínio…). Cada vencimento vira um lançamento de despesa, uma vez só. */
export interface SiteCost {
  id: ID;
  label: string;
  category: SiteCostCategory;
  amount: number;
  recurrence: SiteCostRecurrence;
  /** Primeiro vencimento a lançar (AAAA-MM-DD); vencimentos anteriores não são criados. */
  firstDue: string;
  /** Último vencimento (AAAA-MM-DD) ou null (sem fim). */
  endsOn: string | null;
}

export type PortfolioConsent = "nao_pedido" | "autorizado" | "recusado";

/** Uso do site no portfólio da Sellora (Fase 2B): só entra com a autorização do cliente registrada. */
export interface PortfolioEntry {
  consent: PortfolioConsent;
  /** Data da resposta do cliente (AAAA-MM-DD). */
  decidedOn: string | null;
  /** Como a autorização foi obtida (ex.: "WhatsApp em 12/11, print guardado"). */
  evidence: string;
  /** Mostrar o nome do cliente; sem isso aparece só segmento e cidade. */
  showName: boolean;
  /** Texto do portfólio: o que foi feito. */
  summary: string;
}

/** Operação do site vendido, guardada no projeto. O endereço público é `Project.publishedUrl`. */
export interface ProjectSite {
  domain: string;
  provider: string;
  status: SitePublicationStatus;
  /** Próxima renovação (domínio ou plano), AAAA-MM-DD. */
  renewsOn: string | null;
  notes: string;
  costs: SiteCost[];
  /** Ausente em sites cadastrados antes da 2B (vale "não pedido"). */
  portfolio?: PortfolioEntry;
  updatedAt: string;
}

export interface Project {
  id: ID;
  clientId: ID;
  proposalId: ID | null;
  title: string;
  siteType: SiteType;
  stage: ProjectStage;
  startDate: string;
  dueDate: string;
  contractValue: number;
  tasks: ProjectTask[];
  previewUrl: string;
  publishedUrl: string;
  publishedAt: string | null;
  deliveredAt: string | null;
  /** Contrato cancelado: deixa de contar como receita contratada (o já recebido continua no caixa). */
  contractCancelledAt: string | null;
  /** Site no ar (domínio, provedor, renovação, custos). null até ser cadastrado. */
  site: ProjectSite | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

/** Status derivado de etapa + progresso (lib/metrics/projects.ts). */
export type ProjectStatus = "nao_iniciado" | "em_desenvolvimento" | "em_revisao" | "concluido";

export type PackageId = "essencial" | "profissional" | "personalizado";

export interface ProposalItem {
  id: ID;
  description: string;
  quantity: number;
  unitPrice: number;
}

export type ProposalStatus = "rascunho" | "pronta" | "enviada" | "negociacao" | "aprovada" | "recusada" | "expirada";

export interface Proposal {
  id: ID;
  leadId: ID | null;
  clientId: ID | null;
  recipientName: string;
  title: string;
  packageId: PackageId;
  items: ProposalItem[];
  /** Escopo descritivo (o que será entregue), além dos itens com valor. */
  scope: string;
  discount: number;
  deadlineDays: number;
  revisions: number;
  paymentTerms: string;
  exclusions: string;
  validUntil: string;
  status: ProposalStatus;
  sentAt: string | null;
  decidedAt: string | null;
  nextAction: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type TransactionKind = "receita" | "custo";

export type PaymentMethod = "" | "pix" | "transferencia" | "boleto" | "cartao" | "dinheiro" | "outro";
export type ExpenseCategory = "" | "ferramentas" | "hospedagem" | "dominio" | "marketing" | "terceiros" | "impostos" | "taxas" | "equipamentos" | "outros";

export interface Payment {
  id: ID;
  amount: number;
  date: string;
  /** Forma de pagamento informada no registro ("" = não informada). */
  method: PaymentMethod;
  note: string;
}

export interface Transaction {
  id: ID;
  kind: TransactionKind;
  clientId: ID | null;
  projectId: ID | null;
  description: string;
  amount: number;
  dueDate: string;
  /** Categoria (despesas); "" quando não se aplica. */
  category: ExpenseCategory;
  notes: string;
  payments: Payment[];
  cancelled: boolean;
  /** Origem automática (ex.: vencimento de custo de site); impede lançar o mesmo vencimento duas vezes. null = lançado à mão. */
  sourceKey: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Derivado: pago | parcial | vencido | a_receber | cancelado */
export type TransactionStatus = "pago" | "parcial" | "vencido" | "a_receber" | "cancelado";

export interface PackageConfig {
  id: PackageId;
  name: string;
  price: number;
  description: string;
}

export type MotionPreference = "system" | "full" | "reduced";
export type Density = "confortavel" | "compacta";

/** Origem de um aviso (Fase 1D). */
export type NoticeKind = "next_action" | "activity_due" | "lead_follow_up" | "proposal_no_reply" | "project_late" | "site_renewal" | "generation_failed";
/** Etapas em que já houve contato e cabe cadência de follow-up. */
export type CadenceStage = "contatado" | "respondeu" | "diagnostico" | "proposta" | "negociacao";

/** Regras de follow-up e avisos. Os avisos só lembram: nenhuma mensagem é enviada pelo app. */
export interface FollowUpRules {
  /** false = nenhum aviso até religar. */
  enabled: boolean;
  /** Silenciar até esta data (ISO); null = ativo. */
  mutedUntil: string | null;
  /** Dias desde o último contato para sugerir o próximo toque, por etapa. */
  cadenceDays: Record<CadenceStage, number>;
  /** Contatos na mesma etapa sem avanço antes de parar de sugerir e pedir uma decisão. */
  maxTouches: number;
  /** Nenhum toque sugerido antes disso desde o último contato (vale para cadência e propostas). */
  minIntervalDays: number;
  /** Proposta enviada sem resposta há N dias. */
  proposalNoReplyDays: number;
  kinds: Record<NoticeKind, boolean>;
}

export interface Settings {
  profile: { name: string; email: string; role: string };
  appearance: { motion: MotionPreference; density: Density };
  packages: PackageConfig[];
  currency: "BRL";
  defaultProposalValidityDays: number;
  defaultFollowUpDays: number;
  /** Texto padrão das condições de pagamento em novas propostas. */
  defaultPaymentTerms: string;
  /** Percentual de entrada (0–100) usado ao gerar as parcelas de uma venda. */
  entryPercent: number;
  /** Rodadas de revisão padrão em novas propostas. */
  defaultRevisions: number;
  /** Meta mensal de leads captados; base do eixo "Prospecção" do radar. */
  monthlyLeadTarget: number;
  /**
   * Saldo de caixa informado pelo administrador numa data de referência
   * (ex.: extrato bancário). null = não informado: o Financeiro mostra só a
   * movimentação líquida registrada, nunca presume saldo zero.
   */
  openingBalance: { amount: number; date: string } | null;
  /** Cadência de follow-up e avisos (Configurações › Follow-ups e avisos). */
  followUps: FollowUpRules;
}

export interface Database {
  version: number;
  /** Indica que os registros iniciais são fictícios (modo demonstração). */
  demo: boolean;
  seededAt: string;
  leads: Lead[];
  activities: Activity[];
  clients: Client[];
  projects: Project[];
  proposals: Proposal[];
  transactions: Transaction[];
  settings: Settings;
}
