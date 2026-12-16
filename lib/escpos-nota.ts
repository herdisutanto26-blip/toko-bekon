import { gambarStruk } from "@/lib/struk-gambar";

/** Builder struk 80 mm (48 kolom) — ESC/POS dan cetak gambar browser. */

const COL = 48;

/** Lebar titik printer thermal 80 mm @ 203 dpi. */
export const LEBAR_TITIK_80MM = 576;

function enc(teks: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < teks.length; i++) {
    const c = teks.charCodeAt(i);
    out.push(c >= 32 && c <= 126 ? c : c === 10 ? 10 : 63);
  }
  return out;
}

function garis(char = "-") {
  return char.repeat(COL);
}

function potong(teks: string, max = COL): string[] {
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

function kiriKanan(kiri: string, kanan: string, lebar = COL): string {
  const kananAman = kanan.length > lebar ? kanan.slice(kanan.length - lebar) : kanan;
  const ruang = Math.max(0, lebar - kananAman.length);
  const k = kiri.length > ruang ? kiri.slice(0, ruang) : kiri;
  return k + " ".repeat(lebar - k.length - kananAman.length) + kananAman;
}

function tengah(teks: string, lebar = COL): string {
  const t = teks.length > lebar ? teks.slice(0, lebar) : teks;
  const pad = Math.floor((lebar - t.length) / 2);
  return " ".repeat(pad) + t + " ".repeat(lebar - pad - t.length);
}

export type IsiNotaEscpos = {
  /** Lebar roll kertas. Bawaan 80. */
  lebar?: 58 | 80;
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
  /** Tampil bila barang belum sampai ke pelanggan. */
  serah?: string | null;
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

  add(tengah(isi.namaToko || "Toko Bekon"), true);
  if (isi.alamat?.trim()) potong(isi.alamat.trim()).forEach((l) => add(tengah(l)));
  if (isi.telepon?.trim()) add(tengah(`WA/Telp: ${isi.telepon.trim()}`));
  add(garis("="));
  add(kiriKanan("No. Nota", isi.nomor));
  add(kiriKanan("Tanggal", isi.tanggal));
  if (isi.kasir) add(kiriKanan("Kasir", isi.kasir));
  add(kiriKanan("Pelanggan", isi.pelanggan));
  if (isi.hp) add(kiriKanan("HP", isi.hp));
  if (isi.proyek) {
    potong(`Proyek: ${isi.proyek}`).forEach((l, i) => add(i === 0 ? l : `  ${l}`));
  }
  if (isi.kirimLabel && isi.kirimNilai) add(kiriKanan(isi.kirimLabel, isi.kirimNilai));
  if (isi.serah?.trim()) potong(isi.serah.trim()).forEach((l) => add(l));
  add(garis("-"));

  for (const it of isi.item) {
    potong(it.nama).forEach((l) => add(l));
    add(kiriKanan(`  ${it.qty} x ${it.harga}`, it.jumlah));
  }

  add(garis("-"));
  add(`brg = ${isi.brg}    qty = ${isi.qty}`);
  if (isi.subtotal) add(kiriKanan("Subtotal", isi.subtotal));
  if (isi.diskon) add(kiriKanan("Diskon", isi.diskon));
  if (isi.retur) add(kiriKanan("Retur", isi.retur));
  add(garis("="));
  add(kiriKanan("TOTAL", isi.total), true);
  if (isi.bayar) add(kiriKanan(isi.bayarLabel || "Bayar", isi.bayar));
  if (isi.kembali != null && isi.kembali !== "") add(kiriKanan("Kembali", isi.kembali));
  if (isi.jatuhTempo) add(kiriKanan("Jatuh tempo", isi.jatuhTempo));
  if (isi.sisa) add(kiriKanan("Sisa", isi.sisa));
  if (isi.catatan?.trim()) {
    add(garis("-"));
    potong(isi.catatan.trim()).forEach((l) => add(l));
  }
  if (isi.ucapan || isi.catatanToko || isi.ig) {
    add(garis("-"));
    if (isi.ucapan?.trim()) potong(isi.ucapan.trim()).forEach((l) => add(tengah(l)));
    if (isi.catatanToko?.trim()) potong(isi.catatanToko.trim()).forEach((l) => add(tengah(l)));
    if (isi.ig?.trim()) {
      const ig = isi.ig.trim().startsWith("@") ? isi.ig.trim() : `@${isi.ig.trim()}`;
      add(tengah(`IG: ${ig}`));
    }
  }

  return out;
}

/** Gambar PNG struk 80 mm (48 kolom penuh). */
export function bangunGambarNota(isi: IsiNotaEscpos): { src: string; tinggiMm: number } | null {
  const baris = bangunBarisNota(isi);
  const colW = LEBAR_TITIK_80MM / COL;
  const lineH = 19;
  const padY = 4;
  const tinggiPx = padY * 2 + baris.length * lineH + 6;

  const canvas = document.createElement("canvas");
  canvas.width = LEBAR_TITIK_80MM;
  canvas.height = Math.max(tinggiPx, lineH * 4);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "top";

  let y = padY;
  for (const b of baris) {
    const size = b.tebal ? 16 : 14;
    ctx.font = `${b.tebal ? "700" : "400"} ${size}px "Courier New", Courier, monospace`;
    const teks = b.teks.padEnd(COL).slice(0, COL);
    for (let i = 0; i < COL; i++) {
      const ch = teks[i] ?? " ";
      if (ch !== " ") ctx.fillText(ch, Math.round(i * colW), y);
    }
    y += lineH;
  }

  const tinggiMm = Math.max(40, Math.round((canvas.height / LEBAR_TITIK_80MM) * 80 * 10) / 10);
  return { src: canvas.toDataURL("image/png"), tinggiMm };
}

/** Tinggi form kertas "Nota NN" (80 x NN mm) yang sudah dibuat di driver Windows. */
/** Kertas tetap untuk kasir: form driver "Nota 60" (80 x 60 mm). Pilih sekali, Chrome mengingatnya. */
export const FORM_KASIR = { nama: "Nota 60", tinggiMm: 60 };

/** Siapkan struk: gambar + potongan per halaman 60 mm (dipotong di sela baris). */
export function siapkanStruk(isi: IsiNotaEscpos) {
  const kanvas = gambarStruk(isi);
  if (!kanvas) return null;
  const lebar = isi.lebar === 58 ? 58 : 80;
  const area = lebar === 58 ? 48 : 72; // lebar kepala cetak (mm)
  const titikPerMm = kanvas.width / area;
  const tinggiHalaman = Math.floor(FORM_KASIR.tinggiMm * titikPerMm);

  // Potong di baris piksel yang putih semua, supaya tidak memotong huruf.
  const ctx = kanvas.getContext("2d");
  const data = ctx?.getImageData(0, 0, kanvas.width, kanvas.height).data;
  const putih = (y: number) => {
    if (!data) return true;
    const awal = y * kanvas.width * 4;
    for (let i = awal; i < awal + kanvas.width * 4; i += 4) if (data[i] === 0) return false;
    return true;
  };
  const potongan: { y: number; h: number }[] = [];
  let y = 0;
  while (y < kanvas.height) {
    let akhir = Math.min(kanvas.height, y + tinggiHalaman);
    if (akhir < kanvas.height) {
      let cari = akhir;
      while (cari > akhir - 48 && !putih(cari)) cari--;
      if (cari > akhir - 48) akhir = cari;
    }
    potongan.push({ y, h: akhir - y });
    y = akhir;
  }
  const halaman = potongan.map(({ y: y0, h }) => {
    const c = document.createElement("canvas");
    c.width = kanvas.width;
    c.height = h;
    c.getContext("2d")?.drawImage(kanvas, 0, y0, kanvas.width, h, 0, 0, kanvas.width, h);
    return { src: c.toDataURL("image/png"), tinggiMm: h / titikPerMm };
  });
  return { kanvas, lebar, area, halaman, namaForm: FORM_KASIR.nama };
}

/**
 * Cetak live via dialog Chrome — tanpa program lokal, tanpa ganti setelan tiap nota.
 * Kertas selalu "Nota 60" (80 x 60 mm). Struk panjang dipecah jadi beberapa halaman 60 mm
 * yang tercetak bersambung di gulungan, jadi panjang total mengikuti jumlah barang
 * dan sisa kosong di bawah < 6 cm.
 */
export function cetakGambarNota(isi: IsiNotaEscpos) {
  const siap = siapkanStruk(isi);
  if (!siap) return false;
  const { lebar, area, halaman } = siap;
  const W = lebar;
  const H = FORM_KASIR.tinggiMm;
  const tepi = (W - area) / 2;

  const lama = document.getElementById("iframe-cetak-nota");
  if (lama) lama.remove();

  const iframe = document.createElement("iframe");
  iframe.id = "iframe-cetak-nota";
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.cssText = `position:fixed;left:0;top:0;width:${W}mm;height:${H}mm;border:0;opacity:0;pointer-events:none;z-index:-1;`;
  document.body.appendChild(iframe);

  const dok = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!dok || !win) {
    iframe.remove();
    return false;
  }

  const isiHalaman = halaman
    .map(
      (h) =>
        `<div class="hal"><img class="struk" src="${h.src}" style="height:${h.tinggiMm.toFixed(3)}mm" alt="" /></div>`,
    )
    .join("");

  dok.open();
  dok.write(`<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<title>Nota</title>
<style>
@page { size: ${W}mm ${H}mm; margin: 0 !important; }
html, body {
  margin: 0 !important;
  padding: 0 !important;
  width: ${W}mm !important;
  background: #fff !important;
  -webkit-print-color-adjust: exact !important;
  print-color-adjust: exact !important;
}
.hal {
  width: ${W}mm;
  height: ${H}mm;
  overflow: hidden;
  break-after: page;
  page-break-after: always;
}
.hal:last-child { break-after: auto; page-break-after: auto; }
.struk {
  display: block;
  width: ${area}mm !important;
  max-width: ${area}mm !important;
  margin: 0 ${tepi}mm !important;
  padding: 0 !important;
  image-rendering: pixelated;
}
</style>
</head>
<body>
${isiHalaman}
</body>
</html>`);
  dok.close();

  const jalankan = () => {
    try {
      win.focus();
      win.print();
    } finally {
      window.setTimeout(() => iframe.remove(), 2500);
    }
  };

  // Tunggu semua potongan gambar termuat sebelum print.
  const gambar = Array.from(dok.images);
  let sisa = gambar.filter((g) => !g.complete).length;
  if (sisa === 0) jalankan();
  else
    gambar.forEach((g) => {
      if (g.complete) return;
      const selesai = () => {
        sisa -= 1;
        if (sisa === 0) jalankan();
      };
      g.onload = selesai;
      g.onerror = selesai;
    });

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
