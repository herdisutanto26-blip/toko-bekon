/**
 * Impor histori pembelian iPOS (tbl_imhd/tbl_imdt) ke toko.pembelian.
 * - Tidak mengubah stok (insert langsung, bukan simpan_pembelian)
 * - Lewati nomor_po yang sudah ada
 * - Catatan diawali "Faktur iPOS" supaya tidak dobel di laporan usaha
 * Jalankan: node tmp-ipos/impor-beli.mjs           (dry-run)
 *          node tmp-ipos/impor-beli.mjs --tulis   (tulis ke DB)
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createClient } from "@supabase/supabase-js";
import { parseCopy } from "./profile.mjs";

const tulis = process.argv.includes("--tulis");
const dir = path.dirname(fileURLToPath(import.meta.url));
const env = {};
for (const line of fs.readFileSync(path.join(dir, "../.env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m) env[m[1]] = m[2];
}
const sb = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
  db: { schema: "toko" },
});

const num = (v) => {
  const n = Number(v || 0);
  return Number.isFinite(n) ? n : 0;
};
const uang = (v) => Math.round(num(v) * 100) / 100;
const bersih = (v) => {
  const t = (v ?? "").trim();
  return t || null;
};
const kunci = (v) => (bersih(v) || "").toLowerCase();
const tanggal = (v) => (bersih(v) || "").slice(0, 10) || "2021-01-01";

async function count(table) {
  const { count: n, error } = await sb.from(table).select("id", { count: "exact", head: true });
  if (error) throw new Error(`${table}: ${error.message}`);
  return n ?? 0;
}

async function ambil(table, kolom) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(kolom).range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function masuk(table, rows) {
  const ukuran = 150;
  for (let i = 0; i < rows.length; i += ukuran) {
    const batch = rows.slice(i, i + ukuran);
    const { error } = await sb.from(table).insert(batch);
    if (error) throw new Error(`${table} offset ${i}: ${error.message}`);
    if (i === 0 || (i + batch.length) % 1500 < ukuran) {
      console.log(table, i + batch.length, "/", rows.length);
    }
  }
}

function status(grand, dibayar, retur) {
  const sisa = grand - retur - dibayar;
  if (sisa <= 1) return "lunas";
  if (dibayar > 1 || retur > 1) return "sebagian";
  return "belum_lunas";
}

function hitung(row) {
  const grand = Math.max(0, uang(row.totalakhir));
  const pot = Math.max(0, uang(row.krd_jml_pot));
  // Potongan kredit sudah mengurangi sisa. Jangan disimpan sebagai retur:
  // retur tidak dibuat, jadi potongan akan muncul lagi sebagai sisa hutang.
  const sisaKredit = Math.max(0, uang(uang(row.jmlkredit) - uang(row.krd_jml_byr) - pot));
  let dibayar = grand - sisaKredit;
  if (dibayar < 0) dibayar = 0;
  if (dibayar > grand) dibayar = grand;
  dibayar = uang(dibayar);
  return { grand, retur: 0, dibayar, status: status(grand, dibayar, 0) };
}

console.log("Mode:", tulis ? "TULIS" : "DRY-RUN");
console.log("Sebelum:", {
  pembelian: await count("pembelian"),
  pembelian_item: await count("pembelian_item"),
});

const im = parseCopy("tbl_imhd");
const imdt = parseCopy("tbl_imdt");
const supel = parseCopy("tbl_supel");
console.log("iPOS:", { imhd: im.length, imdt: imdt.length, supel: supel.length });

const produk = await ambil("produk", "id,kode_sku,satuan:satuan_id(nama)");
const produkId = new Map();
for (const p of produk) {
  if (p.kode_sku) produkId.set(String(p.kode_sku).trim().toLowerCase(), p);
}

const supplierRows = await ambil("supplier", "id,nama,keterangan");
const supplierNama = new Map();
const supplierKode = new Map();
for (const row of supplierRows) {
  if (!supplierNama.has(kunci(row.nama))) supplierNama.set(kunci(row.nama), row.id);
  const kode = (row.keterangan || "").match(/^Kode:\s*(\S+)/i);
  if (kode) supplierKode.set(kode[1].toLowerCase(), row.id);
}
for (const row of supel.filter((r) => r.tipe === "SP" || r.tipe === "SE" || !r.tipe)) {
  const kode = bersih(row.kode);
  const nama = bersih(row.nama);
  if (kode && nama && supplierNama.has(kunci(nama)) && !supplierKode.has(kode.toLowerCase())) {
    supplierKode.set(kode.toLowerCase(), supplierNama.get(kunci(nama)));
  }
}

const adaPo = new Set((await ambil("pembelian", "nomor_po")).map((r) => r.nomor_po));
console.log("Nomor PO sudah ada:", adaPo.size);

let tanpaSupplier = supplierNama.get(kunci("Tanpa supplier"));
const supplierBaru = [];
if (!tanpaSupplier) {
  tanpaSupplier = crypto.randomUUID();
  supplierBaru.push({
    id: tanpaSupplier,
    nama: "Tanpa supplier",
    aktif: true,
    keterangan: "Nota iPOS tanpa supplier",
  });
}

function cariSupplier(kodeSupel) {
  const teks = bersih(kodeSupel);
  if (!teks) return tanpaSupplier;
  return supplierKode.get(teks.toLowerCase())
    || supplierNama.get(kunci(teks))
    || tanpaSupplier;
}

// Hanya nota beli (BL). SA = saldo awal agregat; IM/PN = penyesuaian/cek fisik; RB = retur.
const beliHeader = im.filter((r) => r.tipe === "BL" && num(r.totalakhir) !== 0);
const linesByNo = new Map();
for (const line of imdt) {
  const no = bersih(line.notransaksi);
  if (!no) continue;
  if (!linesByNo.has(no)) linesByNo.set(no, []);
  linesByNo.get(no).push(line);
}

const pembelian = [];
const beliItem = [];
const skip = { ada: 0, tanpaItem: 0, tanpaProduk: 0, qtyNol: 0 };
const skuHilang = new Map();
let itemLewatSku = 0;

for (const row of beliHeader) {
  const nomor = bersih(row.notransaksi);
  if (!nomor) continue;
  if (adaPo.has(nomor)) {
    skip.ada += 1;
    continue;
  }
  const lines = linesByNo.get(nomor) || [];
  const hit = hitung(row);
  const id = crypto.randomUUID();
  const items = [];
  for (const line of lines) {
    const qty = uang(line.jumlah);
    if (qty <= 0) {
      skip.qtyNol += 1;
      continue;
    }
    const kode = bersih(line.kodeitem);
    if (!kode) {
      skip.qtyNol += 1;
      continue;
    }
    const barang = produkId.get(kode.toLowerCase());
    if (!barang) {
      itemLewatSku += 1;
      skuHilang.set(kode, (skuHilang.get(kode) || 0) + 1);
      continue;
    }
    const harga = uang(line.harga);
    const satuan = bersih(line.satuan) || barang.satuan?.nama || null;
    items.push({
      pembelian_id: id,
      produk_id: barang.id,
      qty,
      satuan,
      konversi: 1,
      harga_satuan: harga,
      subtotal: uang(line.total) || uang(qty * harga),
    });
  }
  if (items.length === 0) {
    skip.tanpaItem += 1;
    continue;
  }
  const cara = bersih(row.carabayar) || "kredit";
  const ketAsal = bersih(row.keterangan);
  const statusTeks = hit.status === "lunas"
    ? "Pembayaran lunas, bukan hutang."
    : hit.status === "sebagian"
      ? "Sebagian lunas, sisa hutang."
      : "Sisa hutang.";
  pembelian.push({
    id,
    nomor_po: nomor,
    tanggal: tanggal(row.tanggal),
    supplier_id: cariSupplier(row.kodesupel),
    catatan: `Faktur iPOS ${cara}. ${statusTeks} Stok tidak diubah.${ketAsal ? ` ${ketAsal}` : ""}`,
    total: hit.grand,
    dibayar: hit.dibayar,
    status_bayar: hit.status,
    dicatat_oleh: bersih(row.user1) || "impor-ipos",
    created_at: row.tanggal ? new Date(String(row.tanggal).replace(" ", "T") + "Z").toISOString() : undefined,
  });
  beliItem.push(...items);
}

const ringkasSku = [...skuHilang.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20);
console.log(JSON.stringify({
  kandidatHeader: beliHeader.length,
  akanImpor: pembelian.length,
  item: beliItem.length,
  supplierBaru: supplierBaru.length,
  skip,
  itemLewatSku,
  skuHilangUnik: skuHilang.size,
  skuHilangTop: ringkasSku,
  contoh: pembelian.slice(0, 3).map((p) => ({
    nomor_po: p.nomor_po,
    tanggal: p.tanggal,
    total: p.total,
    status_bayar: p.status_bayar,
    catatan: p.catatan.slice(0, 80),
  })),
  statusHitung: pembelian.reduce((m, p) => {
    m[p.status_bayar] = (m[p.status_bayar] || 0) + 1;
    return m;
  }, {}),
}, null, 2));

if (!tulis) {
  console.log("Dry-run selesai. Jalankan ulang dengan --tulis untuk menyimpan.");
  process.exit(0);
}

if (supplierBaru.length) await masuk("supplier", supplierBaru);
await masuk("pembelian", pembelian);
await masuk("pembelian_item", beliItem);

console.log("Sesudah:", {
  pembelian: await count("pembelian"),
  pembelian_item: await count("pembelian_item"),
});
console.log("Impor pembelian iPOS selesai.");
