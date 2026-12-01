/** Builder ESC/POS untuk printer thermal EPPOS 80 mm (Font A = 48 kolom). */

const COL = 48;

function enc(teks: string): number[] {
  // Printer thermal umum: Latin-1 / CP437 subset. Karakter non-Latin diganti '?'.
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

export type IsiNotaEscpos = {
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

/** Byte ESC/POS siap kirim ke printer. */
export function bangunEscposNota(isi: IsiNotaEscpos): Uint8Array {
  const b: number[] = [];
  const push = (...n: number[]) => b.push(...n);
  const teks = (t: string) => push(...enc(t));
  const baris = (t = "") => {
    teks(t);
    push(10);
  };

  // Init
  push(0x1b, 0x40);
  // Code page PC437
  push(0x1b, 0x74, 0x00);
  // Center
  push(0x1b, 0x61, 0x01);
  push(0x1b, 0x45, 0x01); // bold
  baris(isi.namaToko || "Toko Bekon");
  push(0x1b, 0x45, 0x00);
  if (isi.alamat?.trim()) potong(isi.alamat.trim()).forEach((l) => baris(l));
  if (isi.telepon?.trim()) baris(`WA/Telp: ${isi.telepon.trim()}`);
  // Left
  push(0x1b, 0x61, 0x00);
  baris(garis("="));
  baris(kiriKanan("No. Nota", isi.nomor));
  baris(kiriKanan("Tanggal", isi.tanggal));
  if (isi.kasir) baris(kiriKanan("Kasir", isi.kasir));
  baris(kiriKanan("Pelanggan", isi.pelanggan));
  if (isi.hp) baris(kiriKanan("HP", isi.hp));
  if (isi.proyek) {
    potong(`Proyek: ${isi.proyek}`).forEach((l, i) => baris(i === 0 ? l : `  ${l}`));
  }
  if (isi.kirimLabel && isi.kirimNilai) baris(kiriKanan(isi.kirimLabel, isi.kirimNilai));
  baris(garis("-"));

  for (const it of isi.item) {
    potong(it.nama).forEach((l) => baris(l));
    baris(kiriKanan(`  ${it.qty} x ${it.harga}`, it.jumlah));
  }

  baris(garis("-"));
  baris(`brg = ${isi.brg}    qty = ${isi.qty}`);
  if (isi.subtotal) baris(kiriKanan("Subtotal", isi.subtotal));
  if (isi.diskon) baris(kiriKanan("Diskon", isi.diskon));
  if (isi.retur) baris(kiriKanan("Retur", isi.retur));
  baris(garis("="));
  push(0x1b, 0x45, 0x01);
  baris(kiriKanan("TOTAL", isi.total));
  push(0x1b, 0x45, 0x00);
  if (isi.bayar) baris(kiriKanan(isi.bayarLabel || "Bayar", isi.bayar));
  if (isi.kembali != null && isi.kembali !== "") baris(kiriKanan("Kembali", isi.kembali));
  if (isi.jatuhTempo) baris(kiriKanan("Jatuh tempo", isi.jatuhTempo));
  if (isi.sisa) baris(kiriKanan("Sisa", isi.sisa));
  if (isi.catatan?.trim()) {
    baris(garis("-"));
    potong(isi.catatan.trim()).forEach((l) => baris(l));
  }
  if (isi.ucapan || isi.catatanToko || isi.ig) {
    baris(garis("-"));
    push(0x1b, 0x61, 0x01); // center — cukup perintah printer, tanpa padding spasi
    if (isi.ucapan?.trim()) potong(isi.ucapan.trim()).forEach((l) => baris(l));
    if (isi.catatanToko?.trim()) potong(isi.catatanToko.trim()).forEach((l) => baris(l));
    if (isi.ig?.trim()) {
      const ig = isi.ig.trim().startsWith("@") ? isi.ig.trim() : `@${isi.ig.trim()}`;
      baris(`IG: ${ig}`);
    }
    push(0x1b, 0x61, 0x00);
  }

  // Feed singkat + potong sebagian (hindari sisa kosong panjang)
  push(10, 10);
  push(0x1d, 0x56, 0x01);

  return Uint8Array.from(b);
}

export function escposKeBase64(data: Uint8Array): string {
  let s = "";
  for (let i = 0; i < data.length; i++) s += String.fromCharCode(data[i]);
  return btoa(s);
}
