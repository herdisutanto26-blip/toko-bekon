export type LebarKertasPos = 58 | 80;

export type SetelanPos = {
  lebar: LebarKertasPos;
  marginKiri: number;
  marginKanan: number;
  marginAtas: number;
  marginBawah: number;
};

export const SETELAN_POS_BAWAAN: SetelanPos = {
  lebar: 80,
  marginKiri: 2,
  marginKanan: 2,
  marginAtas: 0.5,
  marginBawah: 1,
};

const KUNCI = "toko-pos-cetak-v3";

function angka(nilai: unknown, cadangan: number, min: number, max: number) {
  const n = Number(nilai);
  if (!Number.isFinite(n)) return cadangan;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
}

/** Lebar halaman = lebar roll driver (80 mm untuk EPPOS 80, 58 untuk roll 58). */
export function lebarHalamanPos(setelan: Pick<SetelanPos, "lebar">) {
  return setelan.lebar <= 58 ? 58 : 80;
}

export function normalisasiSetelanPos(mentah: Partial<SetelanPos> | null | undefined): SetelanPos {
  const lebar = mentah?.lebar === 58 ? 58 : 80;
  const halaman = lebarHalamanPos({ lebar });
  const maxSamping = Math.max(1, Math.floor(halaman / 4));
  return {
    lebar,
    marginKiri: angka(mentah?.marginKiri, SETELAN_POS_BAWAAN.marginKiri, 0, maxSamping),
    marginKanan: angka(mentah?.marginKanan, SETELAN_POS_BAWAAN.marginKanan, 0, maxSamping),
    marginAtas: angka(mentah?.marginAtas, SETELAN_POS_BAWAAN.marginAtas, 0, 10),
    marginBawah: angka(mentah?.marginBawah, SETELAN_POS_BAWAAN.marginBawah, 0, 15),
  };
}

export function bacaSetelanPos(): SetelanPos {
  if (typeof window === "undefined") return SETELAN_POS_BAWAAN;
  try {
    const mentah = JSON.parse(localStorage.getItem(KUNCI) || "null") as Partial<SetelanPos> | null;
    return normalisasiSetelanPos(mentah);
  } catch {
    return SETELAN_POS_BAWAAN;
  }
}

export function simpanSetelanPos(setelan: SetelanPos) {
  const bersih = normalisasiSetelanPos(setelan);
  localStorage.setItem(KUNCI, JSON.stringify(bersih));
  return bersih;
}

/** Lebar area tulis = area cetak dikurangi margin kiri/kanan. */
export function lebarIsiPos(setelan: SetelanPos) {
  const s = normalisasiSetelanPos(setelan);
  return Math.max(40, lebarHalamanPos(s) - s.marginKiri - s.marginKanan);
}

/**
 * Gaya nota + utilitas layout setara Tailwind.
 * Iframe cetak tidak memuat Tailwind, jadi class seperti flex/justify-between
 * harus didefinisikan di sini agar angka tidak nempel dan tinggi benar.
 */
export function gayaNotaPos(setelan: SetelanPos, kelas = ".nota-pos") {
  const s = normalisasiSetelanPos(setelan);
  const halaman = lebarHalamanPos(s);
  return `
${kelas} {
  width: ${halaman}mm !important;
  max-width: ${halaman}mm !important;
  margin: 0 !important;
  padding: ${s.marginAtas}mm ${s.marginKanan}mm ${s.marginBawah}mm ${s.marginKiri}mm !important;
  box-sizing: border-box !important;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  background: #fff !important;
  color: #000 !important;
  font-family: Arial, Helvetica, sans-serif !important;
  font-size: ${s.lebar <= 58 ? 10.5 : 13}px !important;
  font-weight: 400 !important;
  line-height: 1.1 !important;
  letter-spacing: 0 !important;
  -webkit-font-smoothing: none !important;
  -moz-osx-font-smoothing: unset !important;
  text-rendering: optimizeSpeed !important;
  print-color-adjust: exact !important;
  -webkit-print-color-adjust: exact !important;
}
${kelas} *,
${kelas} *::before,
${kelas} *::after {
  box-sizing: border-box !important;
  color: #000 !important;
  border-color: #000 !important;
  -webkit-font-smoothing: none !important;
  text-rendering: optimizeSpeed !important;
}
${kelas} p,
${kelas} div,
${kelas} span {
  margin: 0 !important;
}
${kelas} .font-bold,
${kelas} .font-bold * {
  font-weight: 700 !important;
}
${kelas} svg {
  height: ${s.lebar <= 58 ? 6 : 7}mm !important;
  width: auto !important;
  display: block !important;
  filter: brightness(0) !important;
}
${kelas} .flex {
  display: flex !important;
}
${kelas} .inline-flex {
  display: inline-flex !important;
}
${kelas} .justify-between {
  display: flex !important;
  justify-content: space-between !important;
  width: 100% !important;
  gap: 2mm !important;
}
${kelas} .justify-center {
  justify-content: center !important;
}
${kelas} .items-center {
  align-items: center !important;
}
${kelas} .gap-1 { gap: 1mm !important; }
${kelas} .gap-2 { gap: 2mm !important; }
${kelas} .gap-3 { gap: 3mm !important; }
${kelas} .gap-4 { gap: 4mm !important; }
${kelas} .mb-1 { margin-bottom: 1mm !important; }
${kelas} .mt-1 { margin-top: 1mm !important; }
${kelas} .pl-2 { padding-left: 2mm !important; }
${kelas} .text-center { text-align: center !important; }
${kelas} .text-sm { font-size: ${s.lebar <= 58 ? 9.5 : 12}px !important; }
${kelas} .break-words {
  overflow-wrap: anywhere !important;
  word-break: break-word !important;
}
${kelas} .whitespace-pre-line { white-space: pre-line !important; }
${kelas} .whitespace-nowrap { white-space: nowrap !important; }
${kelas} .shrink-0 { flex-shrink: 0 !important; }
${kelas} .min-w-0 { min-width: 0 !important; }
${kelas} .flex-1 { flex: 1 1 0% !important; }
${kelas} .garis-nota {
  width: 100% !important;
  margin: 0.8mm 0 !important;
  border: none !important;
  border-top: 1px solid #000 !important;
}
${kelas} .meta-kunci {
  width: ${s.lebar <= 58 ? 15 : 18}mm !important;
}
`.trim();
}

export function tinggiKertasPos(
  tinggiPx: number,
  marginAtas: number,
  marginBawah: number,
  lebarHalaman = 80,
) {
  // Buffer kecil (+2) supaya isi tidak terpotong / tidak loncat ke halaman 2.
  const isi = Math.ceil((tinggiPx * 25.4) / 96) + marginAtas + marginBawah + 2;
  if (isi > 200) return isi <= 210 ? 210 : 297;
  // Tinggi harus >= lebar halaman supaya Chrome/printer tidak memutar jadi landscape.
  const bulat = Math.max(50, Math.ceil(isi / 5) * 5);
  return Math.max(lebarHalaman, bulat);
}

/** CSS @page portrait: width x height, tinggi selalu >= lebar halaman. */
export function cssHalamanPos(lebarHalaman: number, tinggi: number) {
  return `@page { size: ${lebarHalaman}mm ${Math.max(lebarHalaman, tinggi)}mm; margin: 0; }`;
}

/** CSS lengkap dokumen cetak/ukur: reset html/body + @page + gaya nota. */
export function cssDokumenCetak(setelan: SetelanPos, tinggiMm: number) {
  const s = normalisasiSetelanPos(setelan);
  const halaman = lebarHalamanPos(s);
  const tinggi = Math.max(halaman, tinggiMm);
  return `
html, body {
  margin: 0 !important;
  padding: 0 !important;
  width: ${halaman}mm !important;
  background: #fff !important;
  color: #000 !important;
}
${cssHalamanPos(halaman, tinggi)}
${gayaNotaPos(s)}
`.trim();
}

/** Dokumen HTML terpisah untuk iframe cetak — tanpa chrome aplikasi. */
export function htmlCetakIframe(setelan: SetelanPos, isiNotaHtml: string, tinggiMm: number) {
  const s = normalisasiSetelanPos(setelan);
  const halaman = lebarHalamanPos(s);
  const tinggi = Math.max(halaman, tinggiMm);
  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Nota</title>
<style>
${cssDokumenCetak(s, tinggi)}
</style>
</head>
<body>
${isiNotaHtml}
</body>
</html>`;
}
