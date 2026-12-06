/**
 * Permissões do navegador que a janela pode usar: copiar texto (mensagens, fatos da auditoria) e tela cheia.
 * Câmera, microfone, localização, leitura da área de transferência, dispositivos etc. ficam negados.
 */
export const ALLOWED_PERMISSIONS = new Set(["clipboard-sanitized-write", "fullscreen"]);

/**
 * Permissões só da janela principal do Sellora (mesma origem e porta do app), nunca das demos em `/sites/`
 * e `/demo` (HTML gerado, não confiável) nem do escritório 3D em outra porta. Notificações: avisos urgentes
 * do sino, opcionais e desligados por padrão (Configurações → Follow-ups e avisos).
 */
export const APP_ONLY_PERMISSIONS = new Set(["notifications"]);

/**
 * Só páginas servidas neste computador recebem uma permissão da lista: o próprio app e o escritório
 * 3D do Claw3D (outra porta em 127.0.0.1, em iframe, usa tela cheia). Conteúdo de fora (um iframe
 * externo dentro de uma demo, por exemplo) não recebe nenhuma.
 */
export function permissionAllowed(permission, requestingUrl, appOrigin) {
  const appOnly = APP_ONLY_PERMISSIONS.has(permission);
  if (!ALLOWED_PERMISSIONS.has(permission) && !appOnly) return false;
  try {
    const url = new URL(requestingUrl);
    const local = url.protocol === "http:" && (url.hostname === "127.0.0.1" || url.hostname === "localhost") && !url.username && !url.password;
    if (!local) return false;
    if (!appOnly) return true;
    return !!appOrigin && url.origin === new URL(appOrigin).origin && !/^\/(sites|demo)(\/|$)/.test(url.pathname);
  } catch {
    return false;
  }
}

export function navigationKind(value, origin) {
  try {
    const url = new URL(value);
    if (url.username || url.password) return "deny";
    if (url.origin === origin && url.protocol === "http:") return "internal";
    if (url.protocol === "https:") return "external";
  } catch { /* invalid URL */ }
  return "deny";
}

/**
 * Configuração local do usuário para o app empacotado (<userData>/sellora.env, linhas CHAVE=valor).
 * O pacote não leva .env; este arquivo fica no perfil do Windows, fora do Git e do instalador.
 * Só chaves conhecidas são aceitas: nada de PATH, NODE_OPTIONS ou outras variáveis que mudem o runtime.
 */
export const USER_CONFIG_KEYS = /^(COOLIFY_[A-Z_]+|SELLORA_DEMOS_[A-Z_]+|SELLORA_CLAW3D_DIR|SELLORA_CLAUDE_(PATH|MODEL)|SELLORA_CODEX_PATH|SELLORA_DEMO_CLAUDE_CONFIG_DIR|SELLORA_DEMO_MAX_IMAGES|SELLORA_DEMO_VISUAL_REVIEW_ROUNDS|SELLORA_ANTHROPIC_API_KEY)$/;

/** Chaves cujo valor é segredo: ficam cifradas no arquivo (safeStorage do Electron: DPAPI no Windows, Keychain no macOS). */
export const SECRET_KEYS = /(_TOKEN|_SECRET|_PASSWORD|_API_KEY)$/;
/** Prefixo de valor cifrado. A cifra é atrelada ao usuário deste computador: copiar o arquivo para outra máquina não abre os valores. */
export const SEALED_PREFIX = "enc:v1:";

function readLine(raw) {
  const line = raw.trim();
  if (!line || line.startsWith("#")) return null;
  const match = /^([A-Z][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
  if (!match || !USER_CONFIG_KEYS.test(match[1])) return null;
  let value = match[2].trim();
  if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
  return { key: match[1], value };
}

/**
 * Lê o arquivo. Valores cifrados só são devolvidos se `decrypt` conseguir abri-los; os que não abrem
 * vão para `unreadable` (nunca o texto cifrado no lugar do token).
 */
export function openUserConfig(text, decrypt) {
  const values = {};
  const unreadable = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const entry = readLine(raw);
    if (!entry || !entry.value) continue;
    if (entry.value.startsWith(SEALED_PREFIX)) {
      try {
        if (!decrypt) throw new Error("sem decifrador");
        const plain = decrypt(Buffer.from(entry.value.slice(SEALED_PREFIX.length), "base64"));
        if (plain) values[entry.key] = plain;
      } catch {
        unreadable.push(entry.key);
      }
      continue;
    }
    values[entry.key] = entry.value;
  }
  return { values, unreadable };
}

export function parseUserConfig(text, decrypt) {
  return openUserConfig(text, decrypt).values;
}

/**
 * Cifra os segredos ainda em texto puro, preservando comentários, ordem e quebras de linha.
 * Devolve o novo texto e os nomes das chaves cifradas agora (vazio = arquivo não muda).
 */
export function sealUserConfig(text, encrypt) {
  const sealed = [];
  const parts = String(text).split(/(\r?\n)/);
  for (let i = 0; i < parts.length; i += 2) {
    const entry = readLine(parts[i]);
    if (!entry || !entry.value || !SECRET_KEYS.test(entry.key) || entry.value.startsWith(SEALED_PREFIX)) continue;
    parts[i] = `${entry.key}=${SEALED_PREFIX}${Buffer.from(encrypt(entry.value)).toString("base64")}`;
    sealed.push(entry.key);
  }
  return { text: parts.join(""), sealed };
}

export const USER_CONFIG_TEMPLATE = `# Configuração local da Sellora (só neste computador; nunca envie este arquivo a ninguém).
# Preencha e reabra o app. Guia: docs/COOLIFY_INTEGRATION.md no repositório.
# Tokens (*_TOKEN, *_SECRET, *_PASSWORD, *_API_KEY) são cifrados ao abrir o app e passam a aparecer como enc:v1:…
# A cifra vale só para este usuário neste computador. Para trocar um token, apague o valor cifrado e cole o novo.

# Publicação das demos (Coolify). Sem as obrigatórias, publicar fica desligado.
COOLIFY_API_URL=
COOLIFY_API_TOKEN=
COOLIFY_PROJECT_UUID=
COOLIFY_SERVER_UUID=
# COOLIFY_ENVIRONMENT_NAME=production
# COOLIFY_DESTINATION_UUID=
# Repositório privado: cadastre o GitHub App no Coolify (Sources) e informe o uuid dele.
COOLIFY_GITHUB_APP_UUID=
SELLORA_DEMOS_GITHUB_REPO=LuisCrivellaro/sellora-demos
SELLORA_DEMOS_GITHUB_TOKEN=
# SELLORA_DEMOS_GITHUB_BRANCH=main
# Domínio principal das demos (ex.: demos.seudominio.com.br), com DNS curinga para a VPS. Opcional.
SELLORA_DEMOS_BASE_DOMAIN=

# Cloud 3D: pasta do Claw3D já preparado (deixe vazio para usar a pasta padrão do app).
SELLORA_CLAW3D_DIR=

# Gerador de demos: conta Claude separada só para as demos (ex.: C:\Users\voce\AppData\Roaming\sellora\claude-demos).
# Vazio = perfil padrão do Claude Code. Com a pasta definida, faça o login uma vez nela (o app mostra o comando);
# sem login, a geração para e nunca usa a conta principal no lugar.
SELLORA_DEMO_CLAUDE_CONFIG_DIR=
# Imagens geradas pelo Codex por demo (1 a 3; padrão 3, cada uma com papel próprio). Menos imagens = menos cota do ChatGPT.
SELLORA_DEMO_MAX_IMAGES=3
# Rodadas da revisão de impacto visual (0 a 3; padrão 2; 0 desliga). Cada rodada = 1 correção + 1 avaliação no Claude.
# SELLORA_DEMO_VISUAL_REVIEW_ROUNDS=2

# Opcional e PAGO POR USO: chave da API da Anthropic para gerar textos das demos na nuvem.
# Vazio = só o Claude Code local (padrão). Com a chave, a nuvem continua desligada até você definir os tetos de gasto
# em Configurações › Provedores de IA, ligar a nuvem e confirmar cada geração. A chave é cifrada ao abrir o app.
# SELLORA_ANTHROPIC_API_KEY=
`;
