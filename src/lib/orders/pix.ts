/** Pix copia e cola (BR Code estático do Banco Central). Sem IA e sem empresa de pagamento: o dinheiro cai direto na chave. */
export const PIX_KEY_TYPES = [
  { id: "cnpj", nome: "CNPJ", exemplo: "12.345.678/0001-95" },
  { id: "cpf", nome: "CPF", exemplo: "529.982.247-25" },
  { id: "telefone", nome: "Celular", exemplo: "(61) 99999-9999" },
  { id: "email", nome: "E-mail", exemplo: "financeiro@empresa.com.br" },
  { id: "aleatoria", nome: "Chave aleatória", exemplo: "123e4567-e12b-12d3-a456-426655440000" },
] as const;
export type PixKeyType = (typeof PIX_KEY_TYPES)[number]["id"];
export const PIX_KEY_IDS = PIX_KEY_TYPES.map((t) => t.id) as [PixKeyType, ...PixKeyType[]];
export type PixConfig = { keyType: PixKeyType; key: string; receiverName: string; city: string };

/** Dígito verificador de CPF e CNPJ. O CNPJ pode ter letras: cada caractere vale o código ASCII menos 48. */
function checkDigits(base: string, maxWeight: number) {
  let s = base;
  for (let i = 0; i < 2; i++) {
    const sum = [...s].reverse().reduce((a, c, j) => a + (c.charCodeAt(0) - 48) * (2 + (j % (maxWeight - 1))), 0);
    s += sum % 11 < 2 ? 0 : 11 - (sum % 11);
  }
  return s;
}

/** A chave no formato em que o Banco Central a registra, ou null se estiver errada. */
export function normalizePixKey(type: PixKeyType, raw: string): string | null {
  const v = raw.trim();
  if (type === "email") return v.length <= 77 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v.toLowerCase() : null;
  if (type === "aleatoria") return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v) ? v.toLowerCase() : null;
  if (type === "telefone") {
    const d = v.replace(/\D/g, "").replace(/^55(?=\d{11}$)/, "");
    return /^[1-9]\d9\d{8}$/.test(d) ? `+55${d}` : null;
  }
  if (/[^\dA-Za-z.\-/\s]/.test(v)) return null;
  const d = v.replace(/[.\-/\s]/g, "").toUpperCase();
  if (/^(.)\1+$/.test(d)) return null;
  if (type === "cpf") return /^\d{11}$/.test(d) && checkDigits(d.slice(0, 9), 11) === d ? d : null;
  return /^[0-9A-Z]{12}\d{2}$/.test(d) && checkDigits(d.slice(0, 12), 9) === d ? d : null;
}

const field = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;
/** Sem acento nem símbolo: é o que todos os bancos leem. */
const ascii = (s: string, max: number) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 .-]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();

export function crc16(s: string) {
  let crc = 0xffff;
  for (const c of s) {
    crc ^= c.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** O que falta para cobrar por Pix; vazio quando está tudo certo. */
export function pixProblems(pix: PixConfig): string[] {
  const nome = PIX_KEY_TYPES.find((t) => t.id === pix.keyType)!.nome;
  return [
    !pix.key.trim() ? "Cobrança por Pix precisa da chave Pix do cliente." : normalizePixKey(pix.keyType, pix.key) ? "" : `A chave Pix não é válida para o tipo ${nome}.`,
    ascii(pix.receiverName, 25) ? "" : "Cobrança por Pix precisa do nome do recebedor.",
    ascii(pix.city, 15) ? "" : "Cobrança por Pix precisa da cidade do recebedor.",
  ].filter(Boolean);
}

/** Código copia e cola. Sem valor, quem paga digita. txid: até 25 letras e números. */
export function pixCode(pix: PixConfig, cents: number | null, txid = "***"): string {
  const key = normalizePixKey(pix.keyType, pix.key);
  if (!key || pixProblems(pix).length) throw new Error("Dados do Pix incompletos.");
  if (cents !== null && (!Number.isSafeInteger(cents) || cents <= 0)) throw new Error("Valor do Pix inválido.");
  if (txid !== "***" && !/^[A-Za-z0-9]{1,25}$/.test(txid)) throw new Error("Identificador do Pix inválido.");
  const body = [
    field("00", "01"),
    field("26", field("00", "br.gov.bcb.pix") + field("01", key)),
    field("52", "0000"),
    field("53", "986"),
    cents === null ? "" : field("54", `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`),
    field("58", "BR"),
    field("59", ascii(pix.receiverName, 25)),
    field("60", ascii(pix.city, 15)),
    field("62", field("05", txid)),
    "6304",
  ].join("");
  return body + crc16(body);
}

/** Pedido com valor fechado? Só assim o Pix sai com o valor certo. */
export function canCharge(o: { total_cents: number; has_pending: boolean; delivery: string; delivery_fee_cents: number | null }) {
  return !o.has_pending && o.total_cents > 0 && (o.delivery === "retirada" || (o.delivery === "entrega" && o.delivery_fee_cents !== null));
}
