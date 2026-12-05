import { db } from "@/lib/api";
import { pesanError } from "@/lib/format";
import { bulatHargaJual, targetMarginKategori, type TargetMargin } from "@/lib/margin-kategori";

export type FrekuensiKeluar = {
  produkId: string;
  qty30: number;
  qty90: number;
  nota30: number;
  nota90: number;
  terakhir: string | null;
};

/** Harga beli per satuan dasar (harga_satuan / konversi). */
export type RingkasHargaBeli = {
  produkId: string;
  min: number | null;
  max: number | null;
  terakhir: number | null;
  tanggalTerakhir: string | null;
  nota: number;
};

type Relasi<T> = T | T[] | null | undefined;

function satu<T>(nilai: Relasi<T>): T | null {
  if (!nilai) return null;
  return Array.isArray(nilai) ? nilai[0] ?? null : nilai;
}

function angka(nilai: unknown, bawaan = 0) {
  const n = Number(nilai);
  return Number.isFinite(n) ? n : bawaan;
}

function stokBaris(qty: unknown, konversi: unknown) {
  const konv = angka(konversi, 1);
  return Math.round(angka(qty) * (konv > 0 ? konv : 1) * 1e6) / 1e6;
}

function geserHari(hari: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - hari);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

async function semuaHalaman<T>(
  ambil: (dari: number, sampai: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<T[]> {
  const ukuran = 1000;
  const rows: T[] = [];
  for (let dari = 0; ; dari += ukuran) {
    const { data, error } = await ambil(dari, dari + ukuran - 1);
    if (error) throw new Error(pesanError(error.message));
    const bagian = (data ?? []) as T[];
    rows.push(...bagian);
    if (bagian.length < ukuran) break;
  }
  return rows;
}

/** Ringkasan penjualan keluar 30/90 hari terakhir, satuan dasar produk. */
export async function muatFrekuensiKeluar(produkIds: string[]): Promise<Record<string, FrekuensiKeluar>> {
  const unik = [...new Set(produkIds.filter(Boolean))];
  const kosong: Record<string, FrekuensiKeluar> = {};
  for (const id of unik) {
    kosong[id] = { produkId: id, qty30: 0, qty90: 0, nota30: 0, nota90: 0, terakhir: null };
  }
  if (unik.length === 0) return kosong;

  const dari90 = geserHari(90);
  const dari30 = geserHari(30);
  type Baris = {
    produk_id: string;
    qty: number;
    konversi: number | null;
    penjualan: Relasi<{ tanggal: string; nomor_nota: string }>;
  };

  const rows = await semuaHalaman<Baris>((dari, sampai) =>
    db()
      .from("penjualan_item")
      .select("produk_id,qty,konversi,penjualan!inner(tanggal,nomor_nota)")
      .in("produk_id", unik)
      .gte("penjualan.tanggal", dari90)
      .order("id")
      .range(dari, sampai)
  );

  const nota30 = new Map<string, Set<string>>();
  const nota90 = new Map<string, Set<string>>();

  for (const row of rows) {
    const nota = satu(row.penjualan);
    if (!nota) continue;
    const ringkas = kosong[row.produk_id];
    if (!ringkas) continue;
    const qty = stokBaris(row.qty, row.konversi);
    ringkas.qty90 += qty;
    if (!nota90.has(row.produk_id)) nota90.set(row.produk_id, new Set());
    nota90.get(row.produk_id)!.add(nota.nomor_nota);
    if (!ringkas.terakhir || nota.tanggal > ringkas.terakhir) ringkas.terakhir = nota.tanggal;
    if (nota.tanggal >= dari30) {
      ringkas.qty30 += qty;
      if (!nota30.has(row.produk_id)) nota30.set(row.produk_id, new Set());
      nota30.get(row.produk_id)!.add(nota.nomor_nota);
    }
  }

  for (const id of unik) {
    kosong[id].nota30 = nota30.get(id)?.size ?? 0;
    kosong[id].nota90 = nota90.get(id)?.size ?? 0;
    kosong[id].qty30 = Math.round(kosong[id].qty30 * 1e6) / 1e6;
    kosong[id].qty90 = Math.round(kosong[id].qty90 * 1e6) / 1e6;
  }
  return kosong;
}

export function formatFrekuensi(nilai: number, satuan?: string) {
  const teks = nilai.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  return satuan ? `${teks} ${satuan}` : teks;
}

function hargaPerDasar(hargaSatuan: unknown, konversi: unknown) {
  const harga = angka(hargaSatuan);
  const konv = angka(konversi, 1);
  if (harga <= 0) return null;
  const dasar = harga / (konv > 0 ? konv : 1);
  return Math.round(dasar * 100) / 100;
}

/** Min/max/terakhir harga beli dari nota pembelian (satuan dasar produk). */
export async function muatRingkasHargaBeli(produkIds: string[]): Promise<Record<string, RingkasHargaBeli>> {
  const unik = [...new Set(produkIds.filter(Boolean))];
  const kosong: Record<string, RingkasHargaBeli> = {};
  for (const id of unik) {
    kosong[id] = { produkId: id, min: null, max: null, terakhir: null, tanggalTerakhir: null, nota: 0 };
  }
  if (unik.length === 0) return kosong;

  type Baris = {
    produk_id: string;
    harga_satuan: number;
    konversi: number | null;
    pembelian: Relasi<{ tanggal: string; nomor_po: string }>;
  };

  const rows = await semuaHalaman<Baris>((dari, sampai) =>
    db()
      .from("pembelian_item")
      .select("produk_id,harga_satuan,konversi,pembelian!inner(tanggal,nomor_po)")
      .in("produk_id", unik)
      .order("id")
      .range(dari, sampai)
  );

  const nota = new Map<string, Set<string>>();
  for (const row of rows) {
    const head = satu(row.pembelian);
    const harga = hargaPerDasar(row.harga_satuan, row.konversi);
    const ringkas = kosong[row.produk_id];
    if (!head || harga == null || !ringkas) continue;
    if (!nota.has(row.produk_id)) nota.set(row.produk_id, new Set());
    nota.get(row.produk_id)!.add(head.nomor_po);
    ringkas.min = ringkas.min == null ? harga : Math.min(ringkas.min, harga);
    ringkas.max = ringkas.max == null ? harga : Math.max(ringkas.max, harga);
    if (!ringkas.tanggalTerakhir || head.tanggal > ringkas.tanggalTerakhir) {
      ringkas.tanggalTerakhir = head.tanggal;
      ringkas.terakhir = harga;
    }
  }

  for (const id of unik) {
    kosong[id].nota = nota.get(id)?.size ?? 0;
  }
  return kosong;
}

/** Saran harga jual kompetitif Serang: margin per kategori, tidak menyarankan turun di bawah jual sekarang. */
export function saranHargaJual(opsi: {
  hargaPb: number;
  beliMin: number | null;
  beliMax: number | null;
  beliTerakhir: number | null;
  hargaJualSekarang: number;
  namaKategori?: string | null;
  namaProduk?: string | null;
  margin?: number;
}) {
  const band: TargetMargin = targetMarginKategori(opsi.namaKategori, opsi.namaProduk);
  const margin = opsi.margin ?? band.target;
  const acuan = Math.max(
    0,
    opsi.hargaPb || 0,
    opsi.beliMax ?? 0,
    opsi.beliTerakhir ?? 0
  );
  const jual = opsi.hargaJualSekarang;
  if (acuan <= 0) {
    return {
      acuan: null as number | null,
      saran: jual > 0 ? jual : null,
      margin,
      band,
      lantai: null as number | null,
      atap: null as number | null,
      catatan: jual > 0 ? "pakai harga jual sekarang" : "belum ada acuan beli",
    };
  }
  const lantai = bulatHargaJual(acuan * (1 + band.min));
  const target = bulatHargaJual(acuan * (1 + margin));
  const atap = bulatHargaJual(acuan * (1 + band.max));
  // Jangan sarankan lebih murah dari jual sekarang; naikkan jika modal baru bikin margin tipis.
  const saran = Math.max(jual > 0 ? jual : 0, target);
  const markupJual = jual > 0 ? (jual - acuan) / acuan : null;
  let catatan = `${band.label} · target +${Math.round(margin * 100)}% (kisaran kompetitif +${Math.round(band.min * 100)}–${Math.round(band.max * 100)}%)`;
  if (opsi.hargaPb > 0 && opsi.beliMax != null && opsi.hargaPb > opsi.beliMax * 1.15) {
    catatan += " · harga PB naik vs riwayat, cek ulang jual";
  }
  if (markupJual != null && markupJual < band.min) catatan += " · jual sekarang di bawah kisaran (terlalu murah)";
  else if (markupJual != null && markupJual > band.max) catatan += " · jual sekarang di atas kisaran (bisa kurang kompetitif)";
  else if (jual > 0 && jual >= target && markupJual != null && markupJual >= band.min && markupJual <= band.max) {
    catatan += " · jual sekarang sudah di kisaran pas";
  } else if (saran > jual && jual > 0) {
    catatan += " · saran naikkan jual agar margin aman";
  }
  return { acuan, saran, margin, band, lantai, atap, catatan };
}
