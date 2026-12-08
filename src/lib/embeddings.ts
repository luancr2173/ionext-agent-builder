import "server-only";
import OpenAI from "openai";
import { env } from "./env";

/** Embeddings (1536 dimensões). Sem OPENAI_API_KEY a busca cai para texto. */
export async function embed(texts: string[]): Promise<(number[] | null)[]> {
  const key = env.openaiKey();
  if (!key || !texts.length) return texts.map(() => null);
  const openai = new OpenAI({ apiKey: key });
  const out: (number[] | null)[] = [];
  for (let i = 0; i < texts.length; i += 96) {
    const batch = texts.slice(i, i + 96).map((t) => t.slice(0, 8000));
    const res = await openai.embeddings.create({ model: env.embeddingModel(), input: batch });
    res.data.sort((a, b) => a.index - b.index).forEach((d) => out.push(d.embedding as number[]));
  }
  return out;
}

export const toPgVector = (v: number[] | null) => (v ? `[${v.join(",")}]` : null);
