import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { navigationKind, openUserConfig, parseUserConfig, permissionAllowed, sealUserConfig, SEALED_PREFIX, USER_CONFIG_TEMPLATE } from "../../../desktop/policy.mjs";
it("configuração local do app aceita só chaves conhecidas e ignora vazias", () => {
  expect(parseUserConfig([
    "# comentário", "COOLIFY_API_URL = https://coolify.exemplo.com.br", 'SELLORA_DEMOS_GITHUB_REPO="dono/demos"', "COOLIFY_API_TOKEN=",
    "PATH=C:\\malicioso", "NODE_OPTIONS=--require x", "SELLORA_CLAW3D_DIR=C:\\Users\\x\\.sellora\\claw3d\\app", "linha solta",
    // Conta Claude das demos e limite de imagens são aceitos; CLAUDE_CONFIG_DIR global nunca (mudaria a conta principal).
    "SELLORA_DEMO_CLAUDE_CONFIG_DIR=C:\\Users\\x\\AppData\\Roaming\\sellora\\claude-demos", "SELLORA_DEMO_MAX_IMAGES=1", "CLAUDE_CONFIG_DIR=C:\\Users\\x\\.claude",
  ].join("\r\n"))).toEqual({ COOLIFY_API_URL: "https://coolify.exemplo.com.br", SELLORA_DEMOS_GITHUB_REPO: "dono/demos", SELLORA_CLAW3D_DIR: "C:\\Users\\x\\.sellora\\claw3d\\app", SELLORA_DEMO_CLAUDE_CONFIG_DIR: "C:\\Users\\x\\AppData\\Roaming\\sellora\\claude-demos", SELLORA_DEMO_MAX_IMAGES: "1" });
  // O modelo criado na primeira abertura não traz nenhum segredo preenchido.
  const template = parseUserConfig(USER_CONFIG_TEMPLATE);
  expect(Object.keys(template)).toEqual(["SELLORA_DEMOS_GITHUB_REPO", "SELLORA_DEMO_MAX_IMAGES"]);
  expect(template.SELLORA_DEMO_MAX_IMAGES).toBe("3");
  expect(parseUserConfig("SELLORA_DEMO_VISUAL_REVIEW_ROUNDS=1")).toEqual({ SELLORA_DEMO_VISUAL_REVIEW_ROUNDS: "1" });
});
it("isola o aplicativo e recusa protocolos executáveis", () => {
  expect(navigationKind("http://127.0.0.1:3187/leads", "http://127.0.0.1:3187")).toBe("internal");
  expect(navigationKind("https://wa.me/5519999991234", "http://127.0.0.1:3187")).toBe("external");
  for (const url of ["javascript:alert(1)", "file:///C:/Windows", "https://user:pass@example.com", "http://evil.example"]) expect(navigationKind(url, "http://127.0.0.1:3187")).toBe("deny");
});

// Cifra de teste reversível (o app usa safeStorage: DPAPI no Windows, Keychain no macOS).
const fakeEncrypt = (plain: string) => Buffer.from(`sealed:${plain}`, "utf8");
const fakeDecrypt = (data: Buffer) => {
  const text = data.toString("utf8");
  if (!text.startsWith("sealed:")) throw new Error("cifra de outro computador");
  return text.slice("sealed:".length);
};

it("cifra só os tokens preenchidos e preserva o resto do arquivo", () => {
  const text = ["# comentário", "COOLIFY_API_URL=https://coolify.exemplo.com.br", "COOLIFY_API_TOKEN=tok-123", "SELLORA_DEMOS_GITHUB_TOKEN=", 'SELLORA_DEMOS_GITHUB_BRANCH="main"', "SELLORA_DEMOS_GITHUB_TOKEN = ghp_abc", ""].join("\r\n");
  const { text: sealedText, sealed } = sealUserConfig(text, fakeEncrypt);
  expect(sealed).toEqual(["COOLIFY_API_TOKEN", "SELLORA_DEMOS_GITHUB_TOKEN"]);
  expect(sealedText).not.toContain("tok-123");
  expect(sealedText).not.toContain("ghp_abc");
  expect(sealedText).toContain("# comentário\r\nCOOLIFY_API_URL=https://coolify.exemplo.com.br\r\n");
  expect(sealedText.split("\r\n")).toHaveLength(text.split("\r\n").length);
  expect(sealedText).toContain(`COOLIFY_API_TOKEN=${SEALED_PREFIX}`);
  expect(sealedText).toContain('SELLORA_DEMOS_GITHUB_BRANCH="main"');
  // Segunda passada não cifra de novo.
  expect(sealUserConfig(sealedText, fakeEncrypt).sealed).toEqual([]);
  // Lido com o decifrador, os valores voltam iguais.
  expect(openUserConfig(sealedText, fakeDecrypt)).toEqual({
    values: { COOLIFY_API_URL: "https://coolify.exemplo.com.br", COOLIFY_API_TOKEN: "tok-123", SELLORA_DEMOS_GITHUB_BRANCH: "main", SELLORA_DEMOS_GITHUB_TOKEN: "ghp_abc" },
    unreadable: [],
  });
});

it("valor cifrado que não abre nunca vira token", () => {
  const foreign = `COOLIFY_API_TOKEN=${SEALED_PREFIX}${Buffer.from("de-outra-maquina").toString("base64")}\nCOOLIFY_API_URL=https://x.example`;
  expect(openUserConfig(foreign, fakeDecrypt)).toEqual({ values: { COOLIFY_API_URL: "https://x.example" }, unreadable: ["COOLIFY_API_TOKEN"] });
  // Sem decifrador (cifra indisponível), o texto cifrado também não é usado.
  expect(parseUserConfig(foreign)).toEqual({ COOLIFY_API_URL: "https://x.example" });
});

it("permissões só da lista e só para páginas deste computador", () => {
  expect(permissionAllowed("clipboard-sanitized-write", "http://127.0.0.1:3187/leads")).toBe(true);
  // Escritório 3D (Claw3D) em outra porta local, dentro de iframe: tela cheia continua liberada.
  expect(permissionAllowed("fullscreen", "http://127.0.0.1:3290/office")).toBe(true);
  for (const permission of ["media", "geolocation", "clipboard-read", "camera", "microphone", "midi", "openExternal", "hid", "serial", "usb"]) {
    expect(permissionAllowed(permission, "http://127.0.0.1:3187/leads")).toBe(false);
  }
  // Conteúdo de fora (iframe externo numa demo) não recebe nada, nem da lista.
  for (const url of ["https://www.youtube.com/embed/x", "http://evil.example", "http://user:pass@127.0.0.1:3187", "file:///C:/x.html", "", "não é url"]) {
    expect(permissionAllowed("fullscreen", url)).toBe(false);
  }
});

it("pacote desliga NODE_OPTIONS, --inspect e ELECTRON_RUN_AS_NODE; a Cloud 3D usa utilityProcess", () => {
  const builder = JSON.parse(readFileSync(new URL("../../../desktop/builder.json", import.meta.url), "utf8")) as { electronFuses: Record<string, boolean> };
  expect(builder.electronFuses).toMatchObject({
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    onlyLoadAppFromAsar: true,
    grantFileProtocolExtraPrivileges: false,
    // O Claw3D roda por utilityProcess (desktop/main.mjs → forkNode), sem ELECTRON_RUN_AS_NODE.
    runAsNode: false,
  });
  const main = readFileSync(new URL("../../../desktop/main.mjs", import.meta.url), "utf8");
  expect(main).toContain("fork: forkNode");
  expect(main).toContain("utilityProcess.fork(script");
});

it("Windows sai como instalador por usuário, sem administrador e sem apagar dados ao desinstalar", () => {
  const builder = JSON.parse(readFileSync(new URL("../../../desktop/builder.json", import.meta.url), "utf8")) as { win: { target: string }; nsis: Record<string, unknown>; portable?: unknown };
  // O portátil se descompactava no %TEMP% a cada abertura (28–122 s); instalado, abre em segundos.
  expect(builder.win.target).toBe("nsis");
  expect(builder.portable).toBeUndefined();
  expect(builder.nsis).toMatchObject({ oneClick: true, perMachine: false, allowElevation: false, deleteAppDataOnUninstall: false, shortcutName: "Sellora" });
  const build = readFileSync(new URL("../../../desktop/build.mjs", import.meta.url), "utf8");
  expect(build).toContain('"--win", "nsis"');
  expect(build).toContain("-Windows-x64-Instalador.exe");
});

it("notificações só da janela principal do app, nunca das demos, do escritório 3D ou sem origem do app", () => {
  const app = "http://127.0.0.1:3187";
  expect(permissionAllowed("notifications", "http://127.0.0.1:3187/leads", app)).toBe(true);
  expect(permissionAllowed("notifications", "http://127.0.0.1:3187", app)).toBe(true);
  for (const url of ["http://127.0.0.1:3187/sites/abc/index.html", "http://127.0.0.1:3187/demo#x", "http://127.0.0.1:3290/office", "https://evil.example", "null", ""]) {
    expect(permissionAllowed("notifications", url, app), url).toBe(false);
  }
  expect(permissionAllowed("notifications", "http://127.0.0.1:3187/leads")).toBe(false);
});
