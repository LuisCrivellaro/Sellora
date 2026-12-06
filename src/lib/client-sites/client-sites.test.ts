import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { deflateRawSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeSite } from "../demos/v6/store";
import { crc32, readZip } from "../demos/v6/zip";
import { prepareSiteFiles, safeVersionPath } from "./files";
import { ClientSiteError, createVersionFromDemo, createVersionFromZip, exportVersionZip, getClientSite, readClientSite, readVersionFile, reviewVersion, verifyPublication, type Fetcher } from "./service";
import { readUploadedZip } from "./zip-read";

/** ZIP de teste com "store" ou "deflate" (o leitor do Sellora precisa aceitar os dois, como o Explorador e o Finder geram). */
function makeZip(entries: [string, string | Buffer][], opts: { deflate?: boolean; encrypt?: string; badCrc?: string; fakeSize?: number } = {}): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of entries) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const packed = opts.deflate ? deflateRawSync(data) : data;
    const nameBuf = Buffer.from(name);
    const crc = name === opts.badCrc ? (crc32(data) ^ 1) >>> 0 : crc32(data);
    const size = opts.fakeSize ?? data.length;
    const flags = name === opts.encrypt ? 1 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6); local.writeUInt16LE(opts.deflate ? 8 : 0, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(size, 22); local.writeUInt16LE(nameBuf.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(flags, 8); dir.writeUInt16LE(opts.deflate ? 8 : 0, 10);
    dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(size, 24); dir.writeUInt16LE(nameBuf.length, 28); dir.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, packed);
    central.push(dir, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const HTML = "<!doctype html><html lang=\"pt-BR\"><head><title>Padaria Teste</title><link rel=\"stylesheet\" href=\"css/site.css\"></head><body><h1>Padaria</h1></body></html>";
const CSS = "body{font-family:sans-serif}";
const siteZip = (html = HTML) => makeZip([["Padaria Teste/index.html", html], ["Padaria Teste/css/site.css", CSS], ["Padaria Teste/img/logo.webp", Buffer.from([1, 2, 3])], ["__MACOSX/._index.html", "x"], ["Padaria Teste/.DS_Store", "x"]], { deflate: true });
const OWNER = "demo:local";
const APPROVAL = { on: "2026-12-01", evidence: "WhatsApp em 01/12, print guardado" };

describe("leitura do ZIP e regras dos arquivos", () => {
  it("lê store e deflate, tira a pasta comum e ignora lixo do sistema", () => {
    for (const deflate of [false, true]) {
      const files = readUploadedZip(makeZip([["site/index.html", HTML], ["site/css/site.css", CSS]], { deflate }));
      expect(files.get("site/index.html")?.toString()).toBe(HTML);
    }
    const prepared = prepareSiteFiles(readUploadedZip(siteZip()));
    expect([...prepared.files.keys()].sort()).toEqual(["css/site.css", "img/logo.webp", "index.html"]);
    expect(prepared.ignored).toEqual(expect.arrayContaining(["__MACOSX/._index.html", "Padaria Teste/.DS_Store"]));
  });

  it("recusa caminhos perigosos, tipos que não são de site, ZIP sem index.html, senha, CRC errado e ZIP bomba", () => {
    for (const bad of ["../index.html", "a/../../x.html", "/etc/passwd.html", "C:/x.html", "img/foto 1.jpg", "api.php", ".env", "a//b.css"]) expect(safeVersionPath(bad)).toBeNull();
    expect(safeVersionPath("sobre/index.html")).toBe("sobre/index.html");
    expect(() => prepareSiteFiles(readUploadedZip(makeZip([["index.html", HTML], ["deploy.sh", "rm -rf /"]])))).toThrow(/não podem entrar no site: deploy\.sh/);
    expect(() => prepareSiteFiles(readUploadedZip(makeZip([["pagina.html", HTML]])))).toThrow(/Falta o index\.html/);
    expect(() => readUploadedZip(makeZip([["index.html", HTML]], { encrypt: "index.html" }))).toThrow(/senha/);
    expect(() => readUploadedZip(makeZip([["index.html", HTML]], { deflate: true, badCrc: "index.html" }))).toThrow(/corrompido/);
    expect(() => readUploadedZip(makeZip([["index.html", HTML], ["b.html", HTML]], { fakeSize: 40 * 1024 * 1024 }))).toThrow(/passa de 60 MB/);
    expect(() => readUploadedZip(Buffer.from("isto não é um zip"))).toThrow(/não é um ZIP válido/);
    // Tamanho declarado menor que o real: a descompressão para no limite e o arquivo é recusado.
    expect(() => readUploadedZip(makeZip([["index.html", HTML]], { deflate: true, fakeSize: 10 }))).toThrow(/corrompido/);
  });
});

describe("versões do site final", () => {
  beforeEach(() => { process.env.SELLORA_DATA_DIR = path.join(process.cwd(), "test-results", "client-sites", randomUUID()); });
  afterEach(() => { delete process.env.SELLORA_DATA_DIR; });

  it("importa ZIP como versão numerada, guarda hash de cada arquivo e percebe arquivo alterado no disco", async () => {
    const first = await createVersionFromZip("proj_1", OWNER, siteZip(), "C:\\Users\\x\\Padaria <final>.zip", "primeira entrega");
    expect(first.version).toMatchObject({ number: 1, source: { kind: "zip", fileName: "Padaria final.zip" }, note: "primeira entrega", approval: null });
    expect(first.version.files.map((f) => f.path)).toEqual(["css/site.css", "img/logo.webp", "index.html"]);
    expect(first.ignored.length).toBe(2);
    expect(JSON.stringify(first.view)).not.toContain(OWNER);
    const second = await createVersionFromZip("proj_1", OWNER, siteZip(HTML.replace("Padaria</h1>", "Padaria Nova</h1>")), "v2.zip");
    expect(second.version.number).toBe(2);
    expect(second.view.versions.map((v) => v.number)).toEqual([2, 1]);
    expect((await readVersionFile("proj_1", first.version.id, "index.html"))?.toString()).toBe(HTML);
    // A versão 1 continua igual depois da 2.
    expect((await readVersionFile("proj_1", second.version.id, "index.html"))?.toString()).toContain("Padaria Nova");
    await writeFile(path.join(process.env.SELLORA_DATA_DIR!, "client-sites", "proj_1", "versions", first.version.id, "index.html"), "adulterado");
    expect(await readVersionFile("proj_1", first.version.id, "index.html")).toBeNull();
    expect(await readVersionFile("proj_1", first.version.id, "../site.json")).toBeNull();
    await expect(exportVersionZip("proj_1", OWNER, first.version.id, "Padaria")).rejects.toThrow(/alterado/);
    await expect(getClientSite("proj_1", "user:outro")).rejects.toMatchObject({ code: "forbidden" });
    await expect(createVersionFromZip("proj_1", OWNER, Buffer.from("x"), "x.zip")).rejects.toBeInstanceOf(ClientSiteError);
  });

  it("cria a versão a partir da demo V6 e exporta um ZIP com os mesmos bytes", async () => {
    const demoId = randomUUID();
    await writeSite(demoId, new Map([["index.html", Buffer.from(HTML)], ["styles.css", Buffer.from(CSS)]]), {});
    const { version } = await createVersionFromDemo("proj_2", OWNER, demoId);
    expect(version.source).toEqual({ kind: "demo", siteId: demoId });
    const { zip, fileName } = await exportVersionZip("proj_2", OWNER, version.id, "Padaria São João");
    expect(fileName).toBe("site-padaria-sao-joao-v1.zip");
    const entries = readZip(zip);
    const folder = fileName.slice(0, -4);
    expect(entries.get(`${folder}/index.html`)?.toString()).toBe(HTML);
    expect(entries.get(`${folder}/styles.css`)?.toString()).toBe(CSS);
    await expect(createVersionFromDemo("proj_2", OWNER, randomUUID())).rejects.toMatchObject({ code: "not_found" });
  });

  it("checklist e aprovação: valida evidência e data, e não mexe nos arquivos", async () => {
    const { version } = await createVersionFromZip("proj_3", OWNER, siteZip(), "site.zip");
    await expect(reviewVersion("proj_3", OWNER, version.id, { checklist: {}, approval: { on: "2026-12-01", evidence: "ok" }, note: "" })).rejects.toThrow(/Diga como o cliente aprovou/);
    await expect(reviewVersion("proj_3", OWNER, version.id, { checklist: {}, approval: { on: "2999-01-01", evidence: "WhatsApp, print" }, note: "" })).rejects.toThrow(/futuro/);
    const view = await reviewVersion("proj_3", OWNER, version.id, { checklist: { cta: true, facts: true }, approval: APPROVAL, note: "ok do cliente" });
    expect(view.versions[0]).toMatchObject({ checklist: { cta: true, facts: true }, approval: APPROVAL, note: "ok do cliente", files: version.files });
    await expect(reviewVersion("proj_3", OWNER, randomUUID(), { checklist: {}, approval: null, note: "" })).rejects.toMatchObject({ code: "not_found" });
  });

  it("confere a publicação byte a byte: exige aprovação, separa diferente de fora do ar e guarda a última que deu certo", async () => {
    const { version } = await createVersionFromZip("proj_4", OWNER, siteZip(), "site.zip");
    const served = new Map<string, Buffer>([["https://padaria.exemplo.com.br/", Buffer.from(HTML)], ["https://padaria.exemplo.com.br/css/site.css", Buffer.from(CSS)]]);
    const fetcher: Fetcher = async (url) => {
      const body = served.get(url.toString()) ?? null;
      return { status: body ? 200 : 404, finalUrl: url.toString(), body };
    };
    await expect(verifyPublication("proj_4", OWNER, version.id, "https://padaria.exemplo.com.br", fetcher)).rejects.toMatchObject({ code: "not_approved" });
    await reviewVersion("proj_4", OWNER, version.id, { checklist: {}, approval: APPROVAL, note: "" });
    await expect(verifyPublication("proj_4", OWNER, version.id, "http://localhost:3000", fetcher)).rejects.toThrow(/https|só abre no seu computador/);

    const ok = await verifyPublication("proj_4", OWNER, version.id, "padaria.exemplo.com.br/index.html", fetcher);
    expect(ok.check).toMatchObject({ health: "ok", url: "https://padaria.exemplo.com.br/", versionNumber: 1 });
    expect(ok.check.files.map((f) => f.path)).toEqual(["index.html", "css/site.css"]);
    expect(ok.view.published?.health).toBe("ok");

    served.set("https://padaria.exemplo.com.br/", Buffer.from(HTML.replace("Padaria", "Outra")));
    const changed = await verifyPublication("proj_4", OWNER, version.id, "https://padaria.exemplo.com.br/", fetcher);
    expect(changed.check.health).toBe("mismatch");
    served.clear();
    const down = await verifyPublication("proj_4", OWNER, version.id, "https://padaria.exemplo.com.br/", fetcher);
    expect(down.check.health).toBe("unreachable");
    const record = await readClientSite("proj_4");
    expect(record?.lastCheck?.health).toBe("unreachable");
    expect(record?.published?.health).toBe("ok");
    const thrower: Fetcher = async () => { throw new Error("DNS"); };
    expect((await verifyPublication("proj_4", OWNER, version.id, "https://padaria.exemplo.com.br/", thrower)).check.health).toBe("unreachable");
  });
});
