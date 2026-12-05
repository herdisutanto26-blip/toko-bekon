/**
 * Target markup (naik % dari harga beli) untuk saran jual toko material Serang.
 * Bukan harga katalog pasaran per SKU — patokan kompetitif per jenis barang
 * (semen/besi tipis; aksesoris/elektrikal lebih tebal).
 */
export type TargetMargin = {
  kunci: string;
  label: string;
  /** Markup target (mis. 0.2 = +20% dari beli). */
  target: number;
  /** Batas bawah kompetitif. */
  min: number;
  /** Batas atas — di atas ini cenderung mahal vs pasar Serang. */
  max: number;
};

const DEFAULT: TargetMargin = {
  kunci: "umum",
  label: "umum",
  target: 0.25,
  min: 0.15,
  max: 0.4,
};

const ATURAN: { cocok: RegExp; target: TargetMargin }[] = [
  { cocok: /semen|mortar|bata|hebel|pasir|split|abu\s*batu/i, target: { kunci: "volume", label: "semen / bata / volume", target: 0.12, min: 0.08, max: 0.18 } },
  { cocok: /\bbesi\b|besi beton|wiremesh/i, target: { kunci: "besi", label: "besi", target: 0.12, min: 0.08, max: 0.2 } },
  { cocok: /bj\s*ringan|baja\s*ringan|alderon|plafond|triplek|gypsum|grc|plank/i, target: { kunci: "ringan", label: "baja ringan / plafond", target: 0.18, min: 0.12, max: 0.28 } },
  { cocok: /\bcat\b|thinner|dempul|plamir/i, target: { kunci: "cat", label: "cat", target: 0.25, min: 0.18, max: 0.35 } },
  { cocok: /keramik|granit|genteng/i, target: { kunci: "keramik", label: "keramik / genteng", target: 0.25, min: 0.18, max: 0.4 } },
  { cocok: /pipa|pvc|sanitari|kran|closet|floor\s*drain|afur/i, target: { kunci: "sanitari", label: "pipa / sanitari", target: 0.35, min: 0.25, max: 0.55 } },
  { cocok: /elektrikal|kabel|saklar|lampu|mcb|stop\s*kontak|adaptor/i, target: { kunci: "listrik", label: "elektrikal", target: 0.35, min: 0.25, max: 0.55 } },
  { cocok: /pertukangan|skrup|paku|engsel|kunci|grenda|mata\s*bor|gerinda|alat/i, target: { kunci: "alat", label: "alat / aksesoris", target: 0.4, min: 0.28, max: 0.7 } },
  { cocok: /interior|alumun/i, target: { kunci: "interior", label: "interior", target: 0.35, min: 0.25, max: 0.6 } },
];

export function targetMarginKategori(namaKategori?: string | null, namaProduk?: string | null): TargetMargin {
  const teks = `${namaKategori ?? ""} ${namaProduk ?? ""}`.trim();
  if (!teks) return DEFAULT;
  for (const aturan of ATURAN) {
    if (aturan.cocok.test(teks)) return aturan.target;
  }
  return DEFAULT;
}

export function bulatHargaJual(n: number) {
  if (!Number.isFinite(n) || n <= 0) return 0;
  if (n < 1000) return Math.ceil(n / 50) * 50;
  if (n < 20000) return Math.ceil(n / 100) * 100;
  if (n < 100000) return Math.ceil(n / 500) * 500;
  return Math.ceil(n / 1000) * 1000;
}
