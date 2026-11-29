// Posisi natural iPOS pada 1 Januari 2026, sudah dipetakan ke kode akun toko.
// Debit normal (1, 5, 6, 8) bertanda positif di debit. Kredit normal (2, 3, 4, 7) bertanda positif di kredit.
export const saldoAwalIpos: Record<string, number> = {
  "1-1110": 263932,
  "1-1120": 1878633.01,
  "1-1130": 200000,
  "1-1150": 162000,
  "1-1163": 0,
  "1-1171": 40375.5,
  "1-1172": 44000,
  "1-1220": 217000,
  "1-1240": 0,
  "1-1300": 4681110,
  "1-1320": 167903799.96,
  "1-1330": -466.05,
  "1-2310": 36000000,
  "1-2400": 25890000,
  "2-2100": 90911822.92,
  "2-2150": 198000,
  "2-2200": 650000,
  "2-3200": -1756810,
  "2-3300": -1250,
  "2-3400": 5000,
  "3-1000": 205139219.07,
  "3-2000": -58085986.69,
  "3-5000": 31389.08,
  "4-1110": 0,
  "4-1200": 0,
  "4-2000": 0,
  "5-1110": 0,
  "5-1200": 0,
  "5-2300": 0,
  "5-2400": 0,
  "6-1100": 0,
  "6-1150": 0,
  "6-1200": 0,
  "6-1300": 0,
  "6-1400": 0,
  "6-1500": 0,
  "6-1600": 0,
  "6-1800": 0,
  "6-1900": 0,
  "6-1910": 0,
  "6-1920": 0,
  "6-3100": 0,
  "6-3200": 0,
  "6-3300": 0,
  "6-3400": 0,
  "6-3600": 0,
  "7-3000": 0,
  "8-1000": 0,
  "8-2000": 0,
};

export function kreditNormal(kode: string) {
  const kelompok = kode[0];
  return kelompok === "2" || kelompok === "3" || kelompok === "4" || kelompok === "7";
}

export function langkahSaldo(kode: string, debit: number, kredit: number) {
  return kreditNormal(kode) ? kredit - debit : debit - kredit;
}
