import { db } from "@/lib/api";
import { pesanError } from "@/lib/format";

export type BarisKartuStok = {
  kunci: string;
  tanggal: string;
  urut: string;
  jenis: "awal" | "beli" | "jual" | "retur_jual" | "retur_beli" | "masuk" | "keluar";
  nomor: string;
  keterangan: string;
  masuk: number;
  keluar: number;
  sisa: number;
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

async function semuaFilter<T>(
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

export async function muatKartuStok(produkId: string, stokSekarang: number): Promise<BarisKartuStok[]> {
  const [jual, beli, returJual, returBeli, penyesuaian] = await Promise.all([
    semuaFilter<{
      qty: number;
      konversi: number | null;
      satuan: string | null;
      penjualan: Relasi<{ nomor_nota: string; tanggal: string; created_at: string }>;
    }>((dari, sampai) =>
      db()
        .from("penjualan_item")
        .select("qty,konversi,satuan,penjualan(nomor_nota,tanggal,created_at)")
        .eq("produk_id", produkId)
        .order("id")
        .range(dari, sampai)
    ),
    semuaFilter<{
      qty: number;
      konversi: number | null;
      satuan: string | null;
      pembelian: Relasi<{ nomor_po: string; tanggal: string; created_at: string }>;
    }>((dari, sampai) =>
      db()
        .from("pembelian_item")
        .select("qty,konversi,satuan,pembelian(nomor_po,tanggal,created_at)")
        .eq("produk_id", produkId)
        .order("id")
        .range(dari, sampai)
    ),
    semuaFilter<{
      qty: number;
      penjualan_item: Relasi<{ konversi: number | null; satuan: string | null }>;
      retur_penjualan: Relasi<{ nomor_retur: string; tanggal: string; created_at: string }>;
    }>((dari, sampai) =>
      db()
        .from("retur_penjualan_item")
        .select("qty,penjualan_item(konversi,satuan),retur_penjualan(nomor_retur,tanggal,created_at)")
        .eq("produk_id", produkId)
        .order("id")
        .range(dari, sampai)
    ),
    semuaFilter<{
      qty: number;
      pembelian_item: Relasi<{ konversi: number | null; satuan: string | null }>;
      retur_pembelian: Relasi<{ nomor_retur: string; tanggal: string; created_at: string }>;
    }>((dari, sampai) =>
      db()
        .from("retur_pembelian_item")
        .select("qty,pembelian_item(konversi,satuan),retur_pembelian(nomor_retur,tanggal,created_at)")
        .eq("produk_id", produkId)
        .order("id")
        .range(dari, sampai)
    ),
    semuaFilter<{
      qty: number;
      penyesuaian_stok: Relasi<{ nomor: string; tanggal: string; jenis: string; keterangan: string | null; created_at: string }>;
    }>((dari, sampai) =>
      db()
        .from("penyesuaian_stok_item")
        .select("qty,penyesuaian_stok(nomor,tanggal,jenis,keterangan,created_at)")
        .eq("produk_id", produkId)
        .order("id")
        .range(dari, sampai)
    ),
  ]);

  type Mentah = {
    kunci: string;
    tanggal: string;
    urut: string;
    jenis: BarisKartuStok["jenis"];
    nomor: string;
    keterangan: string;
    masuk: number;
    keluar: number;
  };

  const mentah: Mentah[] = [];

  jual.forEach((row, i) => {
    const nota = satu(row.penjualan);
    if (!nota) return;
    const qty = stokBaris(row.qty, row.konversi);
    mentah.push({
      kunci: `jual-${i}-${nota.nomor_nota}`,
      tanggal: nota.tanggal,
      urut: nota.created_at || nota.tanggal,
      jenis: "jual",
      nomor: nota.nomor_nota,
      keterangan: `Penjualan${row.satuan ? ` · ${formatAngka(row.qty)} ${row.satuan}` : ""}`,
      masuk: 0,
      keluar: qty,
    });
  });

  beli.forEach((row, i) => {
    const nota = satu(row.pembelian);
    if (!nota) return;
    const qty = stokBaris(row.qty, row.konversi);
    mentah.push({
      kunci: `beli-${i}-${nota.nomor_po}`,
      tanggal: nota.tanggal,
      urut: nota.created_at || nota.tanggal,
      jenis: "beli",
      nomor: nota.nomor_po,
      keterangan: `Pembelian${row.satuan ? ` · ${formatAngka(row.qty)} ${row.satuan}` : ""}`,
      masuk: qty,
      keluar: 0,
    });
  });

  returJual.forEach((row, i) => {
    const nota = satu(row.retur_penjualan);
    const asal = satu(row.penjualan_item);
    if (!nota) return;
    const qty = stokBaris(row.qty, asal?.konversi ?? 1);
    mentah.push({
      kunci: `rj-${i}-${nota.nomor_retur}`,
      tanggal: nota.tanggal,
      urut: nota.created_at || nota.tanggal,
      jenis: "retur_jual",
      nomor: nota.nomor_retur,
      keterangan: `Retur penjualan${asal?.satuan ? ` · ${formatAngka(row.qty)} ${asal.satuan}` : ""}`,
      masuk: qty,
      keluar: 0,
    });
  });

  returBeli.forEach((row, i) => {
    const nota = satu(row.retur_pembelian);
    const asal = satu(row.pembelian_item);
    if (!nota) return;
    const qty = stokBaris(row.qty, asal?.konversi ?? 1);
    mentah.push({
      kunci: `rb-${i}-${nota.nomor_retur}`,
      tanggal: nota.tanggal,
      urut: nota.created_at || nota.tanggal,
      jenis: "retur_beli",
      nomor: nota.nomor_retur,
      keterangan: `Retur pembelian${asal?.satuan ? ` · ${formatAngka(row.qty)} ${asal.satuan}` : ""}`,
      masuk: 0,
      keluar: qty,
    });
  });

  penyesuaian.forEach((row, i) => {
    const nota = satu(row.penyesuaian_stok);
    if (!nota) return;
    const qty = Math.round(angka(row.qty) * 1e6) / 1e6;
    const masuk = nota.jenis === "masuk";
    mentah.push({
      kunci: `ps-${i}-${nota.nomor}`,
      tanggal: nota.tanggal,
      urut: nota.created_at || nota.tanggal,
      jenis: masuk ? "masuk" : "keluar",
      nomor: nota.nomor,
      keterangan: masuk
        ? `Item masuk${nota.keterangan ? ` · ${nota.keterangan}` : ""}`
        : `Item keluar${nota.keterangan ? ` · ${nota.keterangan}` : ""}`,
      masuk: masuk ? qty : 0,
      keluar: masuk ? 0 : qty,
    });
  });

  mentah.sort((a, b) => a.tanggal.localeCompare(b.tanggal) || a.urut.localeCompare(b.urut) || a.kunci.localeCompare(b.kunci));

  const net = mentah.reduce((s, row) => s + row.masuk - row.keluar, 0);
  let sisa = Math.round((angka(stokSekarang) - net) * 1e6) / 1e6;
  const awalTanggal = mentah[0]?.tanggal ?? new Date().toISOString().slice(0, 10);

  // Saldo awal = selisih stok sekarang vs mutasi tercatat (beli/jual/retur/penyesuaian).
  // Positif: stok yang sudah ada sebelum nota (atau histori belum lengkap). Negatif: rekonsiliasi.
  const hasil: BarisKartuStok[] = [{
    kunci: "awal",
    tanggal: awalTanggal,
    urut: "",
    jenis: "awal",
    nomor: "",
    keterangan: sisa < 0
      ? "Rekonsiliasi (mutasi tercatat lebih besar dari stok sekarang)"
      : "Saldo awal (stok sebelum / di luar mutasi tercatat)",
    masuk: sisa > 0 ? sisa : 0,
    keluar: sisa < 0 ? Math.round((-sisa) * 1e6) / 1e6 : 0,
    sisa,
  }];

  for (const row of mentah) {
    sisa = Math.round((sisa + row.masuk - row.keluar) * 1e6) / 1e6;
    hasil.push({ ...row, sisa });
  }

  return hasil;
}

function formatAngka(n: unknown) {
  const nilai = angka(n);
  return nilai.toLocaleString("id-ID", { maximumFractionDigits: 3 });
}
