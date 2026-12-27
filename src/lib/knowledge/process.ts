import "server-only";
import { extractText, getDocumentProxy } from "unpdf";
import { supabaseAdmin } from "../supabase/server";
import { extractCatalogFromPdf, extractCatalogItems, type ExtractedProduct } from "../claude";
import { embed, toPgVector } from "../embeddings";
import { env } from "../env";

type Item = { kind: "product" | "chunk"; title: string | null; content: string; data: Record<string, unknown> };

export const ALLOWED_EXT = ["pdf", "docx", "txt", "md", "csv", "xlsx"] as const;
export const MAX_FILE_MB = 50;

export function chunkText(text: string, size = 1500, overlap = 200): string[] {
  const clean = text.replace(/\r/g, "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (!clean) return [];
  const paras = clean.split(/\n\n/);
  const chunks: string[] = [];
  let cur = "";
  for (const p of paras) {
    if ((cur + "\n\n" + p).length > size && cur) {
      chunks.push(cur.trim());
      cur = cur.slice(-overlap) + "\n\n" + p;
    } else cur = cur ? cur + "\n\n" + p : p;
    while (cur.length > size * 1.5) {
      chunks.push(cur.slice(0, size));
      cur = cur.slice(size - overlap);
    }
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks;
}

export function productToText(p: ExtractedProduct) {
  const attrs = Object.entries(p.attributes ?? {}).map(([k, v]) => `${k}: ${v}`).join("; ");
  return [
    p.name,
    p.category && `Categoria: ${p.category}`,
    p.code && `Código: ${p.code}`,
    p.price ? `Preço: ${p.price}` : "Preço: não informado no catálogo",
    p.description,
    attrs,
  ].filter(Boolean).join("\n");
}

async function fileToText(buf: Buffer, ext: string): Promise<{ text: string; pages?: string[] }> {
  if (ext === "pdf") {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: false });
    const pages = (Array.isArray(text) ? text : [text]).map((t) => String(t));
    return { text: pages.join("\n\n"), pages };
  }
  if (ext === "docx") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: buf });
    return { text: value };
  }
  if (ext === "xlsx") {
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const lines: string[] = [];
    wb.eachSheet((ws) => {
      lines.push(`# ${ws.name}`);
      ws.eachRow((row) => {
        const vals = (row.values as unknown[]).slice(1).map((v) => (v && typeof v === "object" && "text" in (v as object) ? (v as { text: string }).text : v ?? ""));
        lines.push(vals.join(" | "));
      });
    });
    return { text: lines.join("\n") };
  }
  return { text: buf.toString("utf8") };
}

/** Janelas de ~12k caracteres para a extração de produtos */
function windows(pages: string[], max = 12000) {
  const out: string[] = [];
  let cur = "";
  for (const p of pages) {
    if ((cur + p).length > max && cur) {
      out.push(cur);
      cur = "";
    }
    cur += p + "\n\n";
  }
  if (cur.trim()) out.push(cur);
  return out;
}

async function pool<T, R>(items: T[], n: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const res: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      res[idx] = await fn(items[idx], idx);
    }
  }));
  return res;
}

/** Processa uma fonte enviada: extrai, estrutura, gera embeddings e indexa */
export async function processSource(sourceId: string) {
  const db = supabaseAdmin();
  const { data: source, error } = await db.from("knowledge_sources").select("*, agents(config)").eq("id", sourceId).single();
  if (error || !source) throw new Error("Fonte não encontrada");
  const clientName = (source.agents as { config: { identity?: { clientName?: string } } })?.config?.identity?.clientName ?? "cliente";

  await db.from("knowledge_sources").update({ status: "processing", error: null, updated_at: new Date().toISOString() }).eq("id", sourceId);
  try {
    const { data: file, error: dlErr } = await db.storage.from("knowledge").download(source.storage_path);
    if (dlErr || !file) throw new Error("Arquivo não encontrado no storage (o upload terminou?)");
    const buf = Buffer.from(await file.arrayBuffer());
    const ext = String(source.storage_path).split(".").pop()!.toLowerCase();
    const { text, pages } = await fileToText(buf, ext);

    const items: Item[] = [];
    let mode = "texto";

    if (source.kind === "catalog_pdf" && env.engineerMode() === "claude_chat") {
      // Sem API paga: o catálogo é indexado por trechos (busca por texto/vetor continua funcionando).
      mode = "trechos (sem estruturação de produtos — modo Claude do chat)";
      if (text.replace(/\s/g, "").length < 200) throw new Error("PDF sem texto (escaneado). No modo Claude do chat, envie um PDF com texto selecionável.");
      for (const c of chunkText(text, 1200, 150)) items.push({ kind: "chunk", title: null, content: c, data: {} });
    } else if (source.kind === "catalog_pdf") {
      let results: { products: ExtractedProduct[]; generalInfo: string }[];
      if (text.replace(/\s/g, "").length < 200 && ext === "pdf") {
        mode = "pdf escaneado (leitura visual pelo Claude)";
        if (buf.length > 30 * 1024 * 1024) throw new Error("PDF escaneado acima de 30 MB: divida o arquivo.");
        results = [await extractCatalogFromPdf(buf.toString("base64"), clientName)];
      } else {
        mode = "extração de texto + estruturação pelo Claude";
        results = await pool(windows(pages ?? [text]), 3, (w) => extractCatalogItems(w, clientName));
      }
      const seen = new Set<string>();
      for (const r of results) {
        for (const p of r.products) {
          const key = `${p.code ?? ""}|${p.name}|${p.price ?? ""}`.toLowerCase();
          if (seen.has(key)) continue;
          seen.add(key);
          items.push({ kind: "product", title: p.name, content: productToText(p), data: p as unknown as Record<string, unknown> });
        }
        if (r.generalInfo?.trim()) items.push({ kind: "chunk", title: "Informações gerais do catálogo", content: r.generalInfo.trim(), data: {} });
      }
      // trechos brutos também entram, para perguntas que não são sobre um produto
      for (const c of chunkText(text)) items.push({ kind: "chunk", title: null, content: c, data: { raw: true } });
    } else {
      for (const c of chunkText(text)) items.push({ kind: "chunk", title: null, content: c, data: {} });
    }

    if (!items.length) throw new Error("Nenhum conteúdo legível encontrado no arquivo.");

    const vectors = await embed(items.map((i) => (i.title ? `${i.title}\n${i.content}` : i.content)));
    await db.from("knowledge_items").delete().eq("source_id", sourceId);
    const rows = items.map((it, i) => ({
      source_id: sourceId,
      agent_id: source.agent_id,
      kind: it.kind,
      title: it.title,
      content: it.content,
      data: it.data,
      embedding: toPgVector(vectors[i]),
    }));
    for (let i = 0; i < rows.length; i += 200) {
      const { error: insErr } = await db.from("knowledge_items").insert(rows.slice(i, i + 200));
      if (insErr) throw new Error(`Falha ao gravar a base: ${insErr.message}`);
    }

    const stats = {
      products: items.filter((i) => i.kind === "product").length,
      withPrice: items.filter((i) => i.kind === "product" && (i.data as { price?: string }).price).length,
      chunks: items.filter((i) => i.kind === "chunk").length,
      pages: pages?.length ?? null,
      embeddings: vectors.some(Boolean),
      mode,
    };
    await db.from("knowledge_sources").update({ status: "ready", stats, updated_at: new Date().toISOString() }).eq("id", sourceId);
    return stats;
  } catch (e) {
    await db.from("knowledge_sources").update({ status: "error", error: (e as Error).message, updated_at: new Date().toISOString() }).eq("id", sourceId);
    throw e;
  }
}

/** Uma de cada vez; o erro de cada arquivo fica gravado na própria fonte. */
export async function processarFontes(ids: string[]) {
  for (const id of ids) await processSource(id).catch((e) => console.error("processSource", id, e));
}

/** Grava os produtos que o Claude do chat separou do catálogo (os trechos de texto continuam na base). */
export async function saveCatalogProducts(db: ReturnType<typeof supabaseAdmin>, agentId: string, sourceId: string, products: ExtractedProduct[]) {
  const seen = new Set<string>();
  const unique = products.filter((p) => {
    const key = `${p.code ?? ""}|${p.name}|${p.price ?? ""}`.toLowerCase();
    return !seen.has(key) && !!seen.add(key);
  });
  const texts = unique.map(productToText);
  const vectors = await embed(unique.map((p, i) => `${p.name}\n${texts[i]}`));
  const rows = unique.map((p, i) => ({ source_id: sourceId, agent_id: agentId, kind: "product", title: p.name, content: texts[i], data: p, embedding: toPgVector(vectors[i]) }));
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from("knowledge_items").insert(rows.slice(i, i + 200));
    if (error) throw new Error(`Falha ao gravar os produtos do catálogo: ${error.message}`);
  }
  return { products: unique.length, withPrice: unique.filter((p) => p.price).length };
}
