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
  marginAtas: 1,
  marginBawah: 2,
};

const KUNCI = "toko-pos-cetak";

function angka(nilai: unknown, cadangan: number, min: number, max: number) {
  const n = Number(nilai);
  if (!Number.isFinite(n)) return cadangan;
  return Math.min(max, Math.max(min, Math.round(n * 10) / 10));
}

export function normalisasiSetelanPos(mentah: Partial<SetelanPos> | null | undefined): SetelanPos {
  const lebar = mentah?.lebar === 58 ? 58 : 80;
  const maxSamping = Math.max(1, Math.floor(lebar / 4));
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

/** Lebar area tulis = lebar kertas dikurangi margin kiri/kanan. */
export function lebarIsiPos(setelan: SetelanPos) {
  return Math.max(40, setelan.lebar - setelan.marginKiri - setelan.marginKanan);
}

export function gayaNotaPos(setelan: SetelanPos, kelas = ".nota-pos") {
  const s = normalisasiSetelanPos(setelan);
  return `
${kelas} {
  width: ${s.lebar}mm !important;
  max-width: ${s.lebar}mm !important;
  margin: 0 !important;
  padding: ${s.marginAtas}mm ${s.marginKanan}mm ${s.marginBawah}mm ${s.marginKiri}mm !important;
  box-sizing: border-box !important;
  border: none !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  background: #fff !important;
  color: #000 !important;
  font-family: Arial, Helvetica, sans-serif !important;
  font-size: ${s.lebar <= 58 ? 10.5 : 11.5}px !important;
  font-weight: 400 !important;
  line-height: 1.15 !important;
  letter-spacing: 0 !important;
  -webkit-font-smoothing: none !important;
  -moz-osx-font-smoothing: unset !important;
  text-rendering: optimizeSpeed !important;
  print-color-adjust: exact !important;
  -webkit-print-color-adjust: exact !important;
}
${kelas} * {
  color: #000 !important;
  border-color: #000 !important;
  font-weight: 400 !important;
  -webkit-font-smoothing: none !important;
  text-rendering: optimizeSpeed !important;
}
${kelas} .font-bold,
${kelas} .font-bold * {
  font-weight: 600 !important;
}
${kelas} svg {
  height: ${s.lebar <= 58 ? 6 : 7}mm !important;
  width: auto !important;
  filter: brightness(0) !important;
}
${kelas} .flex { gap: 0.6mm !important; }
${kelas} .mb-1 { margin-bottom: 0.4mm !important; }
${kelas} .mt-1 { margin-top: 0 !important; }
${kelas} .garis-nota {
  margin: 0.6mm 0 !important;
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
  lebar = SETELAN_POS_BAWAAN.lebar,
) {
  const isi = Math.ceil((tinggiPx * 25.4) / 96) + marginAtas + marginBawah + 1;
  if (isi > 200) return isi <= 210 ? 210 : 297;
  // Tinggi harus >= lebar supaya Chrome/printer tidak memutar jadi landscape.
  const bulat = Math.max(60, Math.ceil(isi / 5) * 5);
  return Math.max(lebar, bulat);
}

/** CSS @page portrait: width x height, tinggi selalu >= lebar. */
export function cssHalamanPos(lebar: number, tinggi: number) {
  const aman = Math.max(lebar, tinggi);
  return `@media print { @page { size: ${lebar}mm ${aman}mm; margin: 0; } }`;
}
