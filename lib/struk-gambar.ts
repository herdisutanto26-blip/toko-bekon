/**
 * Struk thermal sebagai gambar (gaya sama dengan nota layar: huruf Arial, logo di samping nama).
 * Lebar = lebar kepala printer penuh (80 mm → 576 titik, 58 mm → 384 titik), tinggi = pas isi.
 * Dipakai program cetak di PC kasir (ESC/POS raster) dan cadangan dialog Chrome.
 */
import { LOGO_BIRU, LOGO_H, LOGO_ORANYE, LOGO_W } from "@/lib/logo";
import type { IsiNotaEscpos } from "@/lib/escpos-nota";

type LebarRoll = 58 | 80;

const FONT = 'Arial, "Helvetica Neue", Helvetica, sans-serif';

function titik(lebar?: LebarRoll) {
  return lebar === 58 ? 384 : 576;
}

type Ukuran = { pinggir: number; badan: number; judul: number; total: number; baris: number; kunci: number; logo: number };

function ukuran(lebar?: LebarRoll): Ukuran {
  if (lebar === 58) return { pinggir: 4, badan: 20, judul: 26, total: 23, baris: 25, kunci: 112, logo: 38 };
  return { pinggir: 6, badan: 25, judul: 32, total: 28, baris: 31, kunci: 150, logo: 46 };
}

/** Pecah teks per kata supaya muat lebar (piksel). */
function bungkus(ctx: CanvasRenderingContext2D, teks: string, maks: number): string[] {
  const kata = teks.trim().split(/\s+/).filter(Boolean);
  if (!kata.length) return [];
  const hasil: string[] = [];
  let baris = "";
  for (const k of kata) {
    const coba = baris ? `${baris} ${k}` : k;
    if (ctx.measureText(coba).width <= maks || !baris) {
      baris = coba;
    } else {
      hasil.push(baris);
      baris = k;
    }
  }
  if (baris) hasil.push(baris);
  return hasil;
}

type Gambar = (ctx: CanvasRenderingContext2D, y: number) => void;

/** Susun struk: kembalikan kanvas hitam-putih murni. */
export function gambarStruk(isi: IsiNotaEscpos): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  const W = titik(isi.lebar);
  const u = ukuran(isi.lebar);
  const kiri = u.pinggir;
  const kanan = W - u.pinggir;
  const isiW = kanan - kiri;

  // Kanvas ukur dulu (tinggi belum diketahui), lalu gambar ke kanvas final.
  const ukur = document.createElement("canvas").getContext("2d");
  if (!ukur) return null;

  const langkah: { tinggi: number; gambar: Gambar }[] = [];
  const font = (px: number, tebal = false) => `${tebal ? "700" : "400"} ${px}px ${FONT}`;

  const teksTengah = (teks: string, px = u.badan, tebal = false) => {
    ukur.font = font(px, tebal);
    for (const l of bungkus(ukur, teks, isiW)) {
      langkah.push({
        tinggi: Math.round(px * 1.25),
        gambar: (ctx, y) => {
          ctx.font = font(px, tebal);
          ctx.textAlign = "center";
          ctx.fillText(l, W / 2, y);
        },
      });
    }
  };

  const teksKiri = (teks: string, indent = 0, px = u.badan) => {
    ukur.font = font(px);
    for (const l of bungkus(ukur, teks, isiW - indent)) {
      langkah.push({
        tinggi: u.baris,
        gambar: (ctx, y) => {
          ctx.font = font(px);
          ctx.textAlign = "left";
          ctx.fillText(l, kiri + indent, y);
        },
      });
    }
  };

  const kiriKanan = (k: string, v: string, tebal = false, indent = 0) => {
    const px = tebal ? u.total : u.badan;
    langkah.push({
      tinggi: tebal ? Math.round(u.total * 1.3) : u.baris,
      gambar: (ctx, y) => {
        ctx.font = font(px, tebal);
        ctx.textAlign = "right";
        ctx.fillText(v, kanan, y);
        const lebarV = ctx.measureText(v).width;
        ctx.textAlign = "left";
        let kk = k;
        while (kk.length > 1 && ctx.measureText(kk).width > isiW - indent - lebarV - 10) kk = kk.slice(0, -1);
        ctx.fillText(kk, kiri + indent, y);
      },
    });
  };

  const meta = (k: string, v: string) => {
    ukur.font = font(u.badan);
    const xNilai = kiri + u.kunci;
    const baris = bungkus(ukur, v, kanan - xNilai - ukur.measureText(": ").width);
    baris.forEach((l, i) => {
      langkah.push({
        tinggi: u.baris,
        gambar: (ctx, y) => {
          ctx.font = font(u.badan);
          ctx.textAlign = "left";
          if (i === 0) {
            ctx.fillText(k, kiri, y);
            ctx.fillText(`: ${l}`, xNilai, y);
          } else {
            ctx.fillText(`  ${l}`, xNilai, y);
          }
        },
      });
    });
  };

  const garis = () => {
    langkah.push({
      tinggi: 12,
      gambar: (ctx, y) => {
        ctx.fillRect(kiri, y + 4, isiW, 2);
      },
    });
  };

  const jarak = (px: number) => langkah.push({ tinggi: px, gambar: () => {} });

  // ---- Kepala: logo + nama toko sejajar ----
  const nama = isi.namaToko || "Toko Bekon";
  ukur.font = font(u.judul, true);
  const lebarNama = ukur.measureText(nama).width;
  const lebarLogo = (LOGO_W / LOGO_H) * u.logo;
  langkah.push({
    tinggi: u.logo + 6,
    gambar: (ctx, y) => {
      const sela = 12;
      const x0 = Math.round((W - (lebarLogo + sela + lebarNama)) / 2);
      ctx.save();
      ctx.translate(x0, y);
      ctx.scale(u.logo / LOGO_H, u.logo / LOGO_H);
      ctx.fill(new Path2D(LOGO_BIRU));
      ctx.fill(new Path2D(LOGO_ORANYE));
      ctx.restore();
      ctx.font = font(u.judul, true);
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(nama, x0 + lebarLogo + sela, y + u.logo / 2 + 1);
      ctx.textBaseline = "top";
    },
  });
  if (isi.alamat?.trim()) teksTengah(isi.alamat.trim());
  if (isi.telepon?.trim()) teksTengah(`WA/Telp: ${isi.telepon.trim()}`);
  garis();

  meta("No. Nota", isi.nomor);
  meta("Tanggal", isi.tanggal);
  if (isi.kasir) meta("Kasir", isi.kasir);
  meta("Pelanggan", isi.pelanggan);
  if (isi.hp) meta("HP", isi.hp);
  if (isi.proyek) meta("Proyek", isi.proyek);
  if (isi.kirimLabel && isi.kirimNilai) meta(isi.kirimLabel, isi.kirimNilai);
  garis();

  for (const it of isi.item) {
    teksKiri(it.nama);
    kiriKanan(`${it.qty} x ${it.harga}`, it.jumlah, false, Math.round(u.badan * 0.7));
  }
  garis();
  teksKiri(`brg = ${isi.brg}   qty = ${isi.qty}`);
  garis();
  if (isi.subtotal) kiriKanan("Subtotal", isi.subtotal);
  if (isi.diskon) kiriKanan("Diskon", isi.diskon);
  if (isi.retur) kiriKanan("Retur", isi.retur);
  kiriKanan("TOTAL", isi.total, true);
  if (isi.bayar) kiriKanan(isi.bayarLabel || "Bayar", isi.bayar);
  if (isi.kembali != null && isi.kembali !== "") kiriKanan("Kembali", isi.kembali);
  if (isi.jatuhTempo) kiriKanan("Jatuh tempo", isi.jatuhTempo);
  if (isi.sisa) kiriKanan("Sisa", isi.sisa);
  if (isi.catatan?.trim()) {
    garis();
    teksKiri(isi.catatan.trim());
  }
  if (isi.ucapan?.trim() || isi.catatanToko?.trim() || isi.ig?.trim()) {
    garis();
    if (isi.ucapan?.trim()) teksTengah(isi.ucapan.trim());
    if (isi.catatanToko?.trim()) teksTengah(isi.catatanToko.trim());
    if (isi.ig?.trim()) teksTengah(`IG: ${isi.ig.trim().startsWith("@") ? isi.ig.trim() : `@${isi.ig.trim()}`}`);
  }
  jarak(4);

  const H = langkah.reduce((s, l) => s + l.tinggi, 0) + 4;
  const kanvas = document.createElement("canvas");
  kanvas.width = W;
  kanvas.height = H;
  const ctx = kanvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "#000";
  ctx.textBaseline = "top";
  let y = 2;
  for (const l of langkah) {
    l.gambar(ctx, y);
    y += l.tinggi;
  }

  // Hitam-putih murni: abu-abu anti-alias jadi bintik/putus di thermal.
  const px = ctx.getImageData(0, 0, W, H);
  const d = px.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 200 ? 0 : 255;
    d[i] = d[i + 1] = d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(px, 0, 0);
  return kanvas;
}

/**
 * ESC/POS: struk sebagai raster selebar kepala printer, lalu dorong kertas
 * secukupnya sampai tulisan terakhir lewat gerigi sobek (tanpa sisa panjang).
 */
export function escposStrukGambar(isi: IsiNotaEscpos, dorongMm = 12): Uint8Array | null {
  const kanvas = gambarStruk(isi);
  if (!kanvas) return null;
  const ctx = kanvas.getContext("2d");
  if (!ctx) return null;
  const w = kanvas.width;
  const h = kanvas.height;
  const d = ctx.getImageData(0, 0, w, h).data;
  const bw = w / 8;
  const out: number[] = [0x1b, 0x40, 0x1b, 0x61, 0x00];

  // Pita 96 baris: printer murah sering kacau kalau satu gambar terlalu tinggi.
  const PITA = 96;
  for (let y0 = 0; y0 < h; y0 += PITA) {
    const tinggi = Math.min(PITA, h - y0);
    out.push(0x1d, 0x76, 0x30, 0x00, bw & 0xff, bw >> 8, tinggi & 0xff, tinggi >> 8);
    for (let y = y0; y < y0 + tinggi; y++) {
      for (let bx = 0; bx < bw; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          if (d[(y * w + bx * 8 + bit) * 4] === 0) byte |= 0x80 >> bit;
        }
        out.push(byte);
      }
    }
  }

  // ESC J n = dorong n titik (8 titik/mm). Lalu potong (diabaikan kalau tanpa pemotong).
  let sisa = Math.round(Math.max(0, dorongMm) * 8);
  while (sisa > 0) {
    const n = Math.min(255, sisa);
    out.push(0x1b, 0x4a, n);
    sisa -= n;
  }
  out.push(0x1d, 0x56, 0x01);
  return Uint8Array.from(out);
}
