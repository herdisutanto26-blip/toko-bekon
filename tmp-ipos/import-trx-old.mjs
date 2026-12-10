import fs from "fs";
import { createClient } from "@supabase/supabase-js";
import { parseCopy } from "./profile.mjs";

const env = {};
for (const line of fs.readFileSync(new URL("../.env.local", import.meta.url), "utf8").split(/\r?\n/)) {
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

async function masuk(table, rows) {
  const ukuran = 200;
  for (let i = 0; i < rows.length; i += ukuran) {
    const batch = rows.slice(i, i + ukuran);
    const { error } = await sb.from(table).insert(batch);
    if (error) throw new Error(`${table} offset ${i}: ${error.message}`);
    if (i % 2000 === 0) console.log(table, i + batch.length, "/", rows.length);
  }
  console.log(table, "selesai", rows.length);
}

async function ambil(table, kolom) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from(table).select(kolom).range(from, from + 999);
    if (error) throw new Error(error.message);
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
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
  const sisaKredit = Math.max(0, uang(uang(row.jmlkredit) - uang(row.krd_jml_byr) - pot));
  let dibayar = grand - sisaKredit;
  if (dibayar < 0) dibayar = 0;
  if (dibayar > grand) dibayar = grand;
  dibayar = uang(dibayar);
  return { grand, retur: 0, dibayar, status: status(grand, dibayar, 0) };
}

if ((await count("penjualan")) > 0) {
  console.log("Penjualan sudah ada, impor transaksi dilewati.");
  process.exit(0);
}

const ik = parseCopy("tbl_ikhd");
const ikdt = parseCopy("tbl_ikdt");
const im = parseCopy("tbl_imhd");
const imdt = parseCopy("tbl_imdt");
const supel = parseCopy("tbl_supel");

const produk = await ambil("produk", "id,kode_sku,harga_beli");
const produkId = new Map(produk.filter((p) => p.kode_sku).map((p) => [p.kode_sku, p]));
const pelangganRows = await ambil("pelanggan", "id,nama");
const supplierRows = await ambil("supplier", "id,nama,keterangan");

const pelangganNama = new Map();
for (const row of pelangganRows) if (!pelangganNama.has(kunci(row.nama))) pelangganNama.set(kunci(row.nama), row.id);
const supplierNama = new Map();
const supplierKode = new Map();
for (const row of supplierRows) {
  if (!supplierNama.has(kunci(row.nama))) supplierNama.set(kunci(row.nama), row.id);
  const kode = (row.keterangan || "").match(/^Kode:\s*(\S+)/);
  if (kode) supplierKode.set(kode[1].toLowerCase(), row.id);
}
for (const row of supel.filter((r) => r.tipe === "PL")) {
  if (!pelangganNama.has(kunci(row.nama)) && bersih(row.kode)) pelangganNama.set(row.kode.toLowerCase(), pelangganNama.get(kunci(row.nama)));
}

function cariPihak(mapNama, mapKode, nilai) {
  const teks = bersih(nilai);
  if (!teks) return null;
  return mapKode?.get(teks.toLowerCase()) || mapNama.get(kunci(teks)) || null;
}

const pelangganBaru = [];
const supplierBaru = [];
const pelangganBaruId = new Map();
const supplierBaruId = new Map();

function pastikanPelanggan(nilai) {
  const teks = bersih(nilai);
  if (!teks) return null;
  const ada = cariPihak(pelangganNama, null, teks);
  if (ada) return ada;
  if (pelangganBaruId.has(kunci(teks))) return pelangganBaruId.get(kunci(teks));
  const id = crypto.randomUUID();
  pelangganBaruId.set(kunci(teks), id);
  pelangganBaru.push({ id, nama: teks, tipe: "umum", aktif: true });
  return id;
}

function pastikanSupplier(nilai) {
  const teks = bersih(nilai);
  if (!teks) return null;
  const ada = cariPihak(supplierNama, supplierKode, teks);
  if (ada) return ada;
  if (supplierBaruId.has(kunci(teks))) return supplierBaruId.get(kunci(teks));
  const id = crypto.randomUUID();
  supplierBaruId.set(kunci(teks), id);
  const kode = /^(PL|SP|SE)\d+/i.test(teks) ? teks : null;
  supplierBaru.push({ id, nama: teks, aktif: true, keterangan: kode ? `Kode: ${kode}` : null });
  return id;
}

let tanpaSupplier = supplierNama.get(kunci("Tanpa supplier"));
if (!tanpaSupplier) {
  tanpaSupplier = crypto.randomUUID();
  supplierBaru.push({ id: tanpaSupplier, nama: "Tanpa supplier", aktif: true, keterangan: "Nota iPos tanpa supplier" });
}

const jualHeader = ik.filter((r) => r.tipe !== "RJ" && num(r.totalakhir) !== 0);
const beliHeader = im.filter((r) => r.tipe !== "RB" && num(r.totalakhir) !== 0);

const penjualan = [];
const jualId = new Map();
for (const row of jualHeader) {
  const id = crypto.randomUUID();
  const hit = hitung(row);
  jualId.set(row.notransaksi, { id, ...hit });
  const sub = uang(row.subtotal);
  penjualan.push({
    id,
    nomor_nota: row.notransaksi,
    tanggal: tanggal(row.tanggal),
    pelanggan_id: pastikanPelanggan(row.kodesupel),
    catatan: bersih(row.keterangan),
    total: sub > 0 ? sub : hit.grand,
    diskon: Math.max(0, uang(row.potnomfaktur)),
    grand_total: hit.grand,
    dibayar: hit.dibayar,
    status_bayar: hit.status,
    dicatat_oleh: bersih(row.user1),
    created_at: row.tanggal ? new Date(row.tanggal.replace(" ", "T") + "Z").toISOString() : undefined,
  });
}

const produkBaru = [];
function pastikanProduk(kode) {
  const ada = produkId.get(kode);
  if (ada) return ada;
  const id = crypto.randomUUID();
  const dibuat = { id, kode_sku: kode, harga_beli: 0, nama: kode };
  produkId.set(kode, dibuat);
  produkBaru.push({ id, kode_sku: kode, nama: kode, harga_beli: 0, harga_jual: 0, stok: 0, aktif: true });
  return dibuat;
}

const jualItem = [];
let jualLewat = 0;
for (const line of ikdt) {
  const head = jualId.get(line.notransaksi);
  if (!head) continue;
  const qty = uang(line.jumlah);
  if (qty <= 0) {
    jualLewat += 1;
    continue;
  }
  const kode = bersih(line.kodeitem);
  if (!kode) {
    jualLewat += 1;
    continue;
  }
  const barang = pastikanProduk(kode);
  const harga = uang(line.harga);
  const subtotal = uang(line.total) || uang(qty * harga);
  jualItem.push({
    penjualan_id: head.id,
    produk_id: barang.id,
    qty,
    harga_satuan: harga,
    harga_beli: uang(barang.harga_beli),
    subtotal,
  });
}

const returJual = [];
for (const row of jualHeader) {
  const head = jualId.get(row.notransaksi);
  if (!head || head.retur <= 1) continue;
  returJual.push({
    nomor_retur: `R-${row.notransaksi}`,
    penjualan_id: head.id,
    tanggal: tanggal(row.tanggal),
    total: head.retur,
    catatan: "Potongan retur dari iPos",
    dicatat_oleh: bersih(row.user1),
  });
}

const pembelian = [];
const beliId = new Map();
for (const row of beliHeader) {
  const id = crypto.randomUUID();
  const hit = hitung(row);
  beliId.set(row.notransaksi, { id, ...hit });
  pembelian.push({
    id,
    nomor_po: row.notransaksi,
    tanggal: tanggal(row.tanggal),
    supplier_id: pastikanSupplier(row.kodesupel) || tanpaSupplier,
    catatan: bersih(row.keterangan),
    total: hit.grand,
    dibayar: hit.dibayar,
    status_bayar: hit.status,
    dicatat_oleh: bersih(row.user1),
    created_at: row.tanggal ? new Date(row.tanggal.replace(" ", "T") + "Z").toISOString() : undefined,
  });
}

const beliItem = [];
let beliLewat = 0;
for (const line of imdt) {
  const head = beliId.get(line.notransaksi);
  if (!head) continue;
  const qty = uang(line.jumlah);
  if (qty <= 0 || !bersih(line.kodeitem)) {
    beliLewat += 1;
    continue;
  }
  const barang = pastikanProduk(line.kodeitem.trim());
  const harga = uang(line.harga);
  beliItem.push({
    pembelian_id: head.id,
    produk_id: barang.id,
    qty,
    harga_satuan: harga,
    subtotal: uang(line.total) || uang(qty * harga),
  });
}

const returBeli = [];
for (const row of beliHeader) {
  const head = beliId.get(row.notransaksi);
  if (!head || head.retur <= 1) continue;
  returBeli.push({
    nomor_retur: `R-${row.notransaksi}`,
    pembelian_id: head.id,
    tanggal: tanggal(row.tanggal),
    total: head.retur,
    catatan: "Potongan retur dari iPos",
    dicatat_oleh: bersih(row.user1),
  });
}

const openJual = penjualan.filter((r) => r.status_bayar !== "lunas");
const openBeli = pembelian.filter((r) => r.status_bayar !== "lunas");
const sisaJual = openJual.reduce((s, r) => s + r.grand_total - r.dibayar, 0) - returJual.reduce((s, r) => s + r.total, 0);
const sisaBeli = openBeli.reduce((s, r) => s + r.total - r.dibayar, 0) - returBeli.reduce((s, r) => s + r.total, 0);
console.log(JSON.stringify({
  penjualan: penjualan.length,
  jualItem: jualItem.length,
  returJual: returJual.length,
  pembelian: pembelian.length,
  beliItem: beliItem.length,
  returBeli: returBeli.length,
  pelangganBaru: pelangganBaru.length,
  supplierBaru: supplierBaru.length,
  produkBaru: produkBaru.length,
  jualLewat,
  beliLewat,
  openJual: openJual.length,
  openBeli: openBeli.length,
  sisaJual: Math.round(sisaJual),
  sisaBeli: Math.round(sisaBeli),
}, null, 2));

await masuk("pelanggan", pelangganBaru);
await masuk("supplier", supplierBaru);
await masuk("produk", produkBaru);
await masuk("penjualan", penjualan);
await masuk("penjualan_item", jualItem);
await masuk("retur_penjualan", returJual);
await masuk("pembelian", pembelian);
await masuk("pembelian_item", beliItem);
await masuk("retur_pembelian", returBeli);

console.log(JSON.stringify({
  cek: {
    penjualan: await count("penjualan"),
    penjualan_item: await count("penjualan_item"),
    pembelian: await count("pembelian"),
    pembelian_item: await count("pembelian_item"),
    retur_penjualan: await count("retur_penjualan"),
    retur_pembelian: await count("retur_pembelian"),
  },
}, null, 2));

