/** Builder struk thermal 58 mm (32 kolom) / 80 mm (48 kolom) — ESC/POS dan cetak gambar browser. */

export type LebarRoll = 58 | 80;

/** Kolom huruf Font A (12x24) per baris: 58 mm = 32, 80 mm = 48. */
export function kolomRoll(lebar: LebarRoll = 80) {
  return lebar === 58 ? 32 : 48;
}

/** Lebar titik cetak @ 203 dpi: 58 mm = 384 (48 mm area cetak), 80 mm = 576 (72 mm). */
export function titikRoll(lebar: LebarRoll = 80) {
  return lebar === 58 ? 384 : 576;
}

/** Lebar area cetak fisik kepala printer (mm). */
export function areaCetakMm(lebar: LebarRoll = 80) {
  return lebar === 58 ? 48 : 72;
}

/** @deprecated pakai titikRoll(80). */
export const LEBAR_TITIK_80MM = 576;

function enc(teks: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < teks.length; i++) {
    const c = teks.charCodeAt(i);
    out.push(c >= 32 && c <= 126 ? c : c === 10 ? 10 : 63);
  }
  return out;
}

function garis(char: string, col: number) {
  return char.repeat(col);
}

function potong(teks: string, max: number): string[] {
  const t = teks.trim();
  if (!t) return [""];
  const hasil: string[] = [];
  let sisa = t;
  while (sisa.length > max) {
    let pot = sisa.slice(0, max);
    const sp = pot.lastIndexOf(" ");
    if (sp > max * 0.5) pot = pot.slice(0, sp);
    hasil.push(pot);
    sisa = sisa.slice(pot.length).trimStart();
  }
  if (sisa) hasil.push(sisa);
  return hasil;
}

function kiriKanan(kiri: string, kanan: string, lebar: number): string {
  const kananAman = kanan.length > lebar ? kanan.slice(kanan.length - lebar) : kanan;
  const ruang = Math.max(0, lebar - kananAman.length);
  const k = kiri.length > ruang ? kiri.slice(0, ruang) : kiri;
  return k + " ".repeat(lebar - k.length - kananAman.length) + kananAman;
}

function tengah(teks: string, lebar: number): string {
  const t = teks.length > lebar ? teks.slice(0, lebar) : teks;
  const pad = Math.floor((lebar - t.length) / 2);
  return " ".repeat(pad) + t + " ".repeat(lebar - pad - t.length);
}

export type IsiNotaEscpos = {
  /** Lebar roll kertas di printer. Bawaan 80. */
  lebar?: LebarRoll;
  namaToko?: string;
  alamat?: string | null;
  telepon?: string | null;
  nomor: string;
  tanggal: string;
  kasir?: string | null;
  pelanggan: string;
  hp?: string | null;
  proyek?: string | null;
  kirimLabel?: string | null;
  kirimNilai?: string | null;
  item: { nama: string; qty: string; harga: string; jumlah: string }[];
  brg: string;
  qty: string;
  subtotal?: string | null;
  diskon?: string | null;
  retur?: string | null;
  total: string;
  bayarLabel?: string | null;
  bayar?: string | null;
  kembali?: string | null;
  jatuhTempo?: string | null;
  sisa?: string | null;
  catatan?: string | null;
  ucapan?: string | null;
  catatanToko?: string | null;
  ig?: string | null;
};

export type BarisNota = { teks: string; tebal?: boolean };

/** Baris teks 48 kolom — dipakai ESC/POS dan cetak gambar. */
export function bangunBarisNota(isi: IsiNotaEscpos): BarisNota[] {
  const out: BarisNota[] = [];
  const add = (teks: string, tebal = false) => out.push({ teks, tebal });
  const C = kolomRoll(isi.lebar);

  add(tengah(isi.namaToko || "Toko Bekon", C), true);
  if (isi.alamat?.trim()) potong(isi.alamat.trim(), C).forEach((l) => add(tengah(l, C)));
  if (isi.telepon?.trim()) add(tengah(`WA/Telp: ${isi.telepon.trim()}`, C));
  add(garis("=", C));
  add(kiriKanan("No. Nota", isi.nomor, C));
  add(kiriKanan("Tanggal", isi.tanggal, C));
  if (isi.kasir) add(kiriKanan("Kasir", isi.kasir, C));
  add(kiriKanan("Pelanggan", isi.pelanggan, C));
  if (isi.hp) add(kiriKanan("HP", isi.hp, C));
  if (isi.proyek) {
    potong(`Proyek: ${isi.proyek}`, C).forEach((l, i) => add(i === 0 ? l : `  ${l}`));
  }
  if (isi.kirimLabel && isi.kirimNilai) add(kiriKanan(isi.kirimLabel, isi.kirimNilai, C));
  add(garis("-", C));

  for (const it of isi.item) {
    potong(it.nama, C).forEach((l) => add(l));
    add(kiriKanan(`  ${it.qty} x ${it.harga}`, it.jumlah, C));
  }

  add(garis("-", C));
  add(`brg = ${isi.brg}    qty = ${isi.qty}`);
  if (isi.subtotal) add(kiriKanan("Subtotal", isi.subtotal, C));
  if (isi.diskon) add(kiriKanan("Diskon", isi.diskon, C));
  if (isi.retur) add(kiriKanan("Retur", isi.retur, C));
  add(garis("=", C));
  add(kiriKanan("TOTAL", isi.total, C), true);
  if (isi.bayar) add(kiriKanan(isi.bayarLabel || "Bayar", isi.bayar, C));
  if (isi.kembali != null && isi.kembali !== "") add(kiriKanan("Kembali", isi.kembali, C));
  if (isi.jatuhTempo) add(kiriKanan("Jatuh tempo", isi.jatuhTempo, C));
  if (isi.sisa) add(kiriKanan("Sisa", isi.sisa, C));
  if (isi.catatan?.trim()) {
    add(garis("-", C));
    potong(isi.catatan.trim(), C).forEach((l) => add(l));
  }
  if (isi.ucapan || isi.catatanToko || isi.ig) {
    add(garis("-", C));
    if (isi.ucapan?.trim()) potong(isi.ucapan.trim(), C).forEach((l) => add(tengah(l, C)));
    if (isi.catatanToko?.trim()) potong(isi.catatanToko.trim(), C).forEach((l) => add(tengah(l, C)));
    if (isi.ig?.trim()) {
      const ig = isi.ig.trim().startsWith("@") ? isi.ig.trim() : `@${isi.ig.trim()}`;
      add(tengah(`IG: ${ig}`, C));
    }
  }

  return out;
}

/** Gambar PNG struk penuh selebar area cetak roll — untuk dialog print Chrome biasa. */
export function bangunGambarNota(isi: IsiNotaEscpos): { src: string; tinggiMm: number } | null {
  const baris = bangunBarisNota(isi);
  const col = kolomRoll(isi.lebar);
  const titik = titikRoll(isi.lebar);
  const colW = titik / col; // 12 titik per huruf, sama dengan Font A printer
  // Courier lebar huruf = 0,6 em → 20px = 12 titik: huruf mengisi kolom penuh, tidak renggang.
  const fontPx = Math.round(colW / 0.6);
  const lineH = Math.round(fontPx * 1.3);
  const padY = 8;
  const tinggiPx = padY * 2 + baris.length * lineH + 8;

  const canvas = document.createElement("canvas");
  canvas.width = titik;
  canvas.height = Math.max(tinggiPx, lineH * 4);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";

  let y = padY;
  for (const b of baris) {
    // Selalu tebal: goresan 1 titik Courier biasa terlalu tipis/pudar di kertas thermal.
    ctx.font = `700 ${fontPx}px "Courier New", Courier, monospace`;
    const teks = b.teks.padEnd(col).slice(0, col);
    for (let i = 0; i < col; i++) {
      const ch = teks[i] ?? " ";
      if (ch === " ") continue;
      ctx.fillText(ch, Math.round(i * colW), y);
    }
    y += lineH;
  }

  // Paksa hitam-putih murni: abu-abu anti-alias dicetak thermal jadi bintik buram.
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 170 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(px, 0, 0);

  const area = areaCetakMm(isi.lebar);
  const tinggiMm = Math.max(30, Math.round((canvas.height / titik) * area * 10) / 10);
  return { src: canvas.toDataURL("image/png"), tinggiMm };
}

/**
 * Cadangan dialog Chrome. Halaman = lebar roll (58/80 mm), tinggi = tinggi struk,
 * gambar = lebar area cetak (48/72 mm) di tengah — sisa 5 mm kiri/kanan adalah
 * tepi kertas yang memang tidak tersentuh kepala printer.
 */
export function cetakGambarNota(isi: IsiNotaEscpos) {
  const gambar = bangunGambarNota(isi);
  if (!gambar) return false;
  const { src, tinggiMm } = gambar;
  const lebar: LebarRoll = isi.lebar === 58 ? 58 : 80;
  const area = areaCetakMm(lebar);
  const halamanW = lebar;
  // 80 mm: 210 mm = form driver "ZPrinter Paper (80 x 210mm)". 58 mm: setinggi struk.
  const halamanH = lebar === 80 && tinggiMm + 8 <= 210 ? 210 : Math.ceil(tinggiMm + 8);
  const tepi = (lebar - area) / 2;

  const lama = document.getElementById("iframe-cetak-nota");
  if (lama) lama.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "iframe-cetak-nota";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = `position:fixed;left:0;top:0;width:${halamanW}mm;height:${halamanH}mm;border:0;opacity:0;pointer-events:none;z-index:-1;`;
  document.body.appendChild(iframe);

  const dok = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!dok || !win) {
    iframe.remove();
    return false;
  }

  dok.open();
  dok.write(`<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Nota</title>
<style>
@page { size: ${halamanW}mm ${halamanH}mm; margin: 0; }
* { margin: 0; padding: 0; box-sizing: border-box; }
html, body {
  width: ${halamanW}mm !important;
  min-height: ${halamanH}mm !important;
  background: #fff !important;
}
.wrap {
  padding: 3mm ${tepi}mm 5mm ${tepi}mm;
}
img {
  display: block;
  width: ${area}mm !important;
  max-width: ${area}mm !important;
  height: auto !important;
  image-rendering: pixelated;
}
</style>
</head>
<body>
<div class="wrap"><img id="struk" src="${src}" width="${titikRoll(lebar)}" alt="Nota" /></div>
</body>
</html>`);
  dok.close();

  const jalankan = () => {
    try {
      win.focus();
      win.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 2000);
    }
  };

  const img = dok.getElementById("struk") as HTMLImageElement | null;
  if (img && !img.complete) img.onload = jalankan;
  else if (dok.readyState === "complete") jalankan();
  else iframe.onload = jalankan;

  return true;
}

/** Byte ESC/POS siap kirim ke printer (opsional / advanced). */
export function bangunEscposNota(isi: IsiNotaEscpos): Uint8Array {
  const b: number[] = [];
  const push = (...n: number[]) => b.push(...n);
  const teks = (t: string) => push(...enc(t));
  const baris = (t = "") => {
    teks(t);
    push(10);
  };

  push(0x1b, 0x40);
  push(0x1b, 0x74, 0x00);

  for (const row of bangunBarisNota(isi)) {
    if (row.tebal) push(0x1b, 0x45, 0x01);
    baris(row.teks);
    if (row.tebal) push(0x1b, 0x45, 0x00);
  }

  push(10, 10);
  push(0x1d, 0x56, 0x01);
  return Uint8Array.from(b);
}

export function escposKeBase64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i++) s += String.fromCharCode(data[i]);
  return btoa(s);
}
