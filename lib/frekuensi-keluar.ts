import { db } from "@/lib/api";
import { pesanError } from "@/lib/format";

export type FrekuensiKeluar = {
  produkId: string;
  qty30: number;
  qty90: number;
  nota30: number;
  nota90: number;
  terakhir: string | null;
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
