export type SaldoAkun = { kode: string; nama: string; saldo: number };

// Saldo buku iPOS 4 sampai jurnal terakhir 16 November 2026 (cadangan tobek291126).
export const kasBank: SaldoAkun[] = [
  { kode: "1-1110", nama: "Kas kasir", saldo: -1139295 },
  { kode: "1-1120", nama: "Bank BCA", saldo: 6537024 },
  { kode: "1-1130", nama: "Bank BSI", saldo: 200000 },
  { kode: "1-1150", nama: "Kas kecil", saldo: 400000 },
  { kode: "1-1163", nama: "Kasbon Hilman", saldo: 100000 },
  { kode: "1-1171", nama: "Shopee beli", saldo: 40376 },
  { kode: "1-1172", nama: "Shopee jual", saldo: 44000 },
];

export const asetTetap: SaldoAkun[] = [
  { kode: "1-2310", nama: "Mobil pick up 2009", saldo: 36000000 },
  { kode: "1-2400", nama: "Perlengkapan", saldo: 26380000 },
];

export const kewajibanLain: SaldoAkun[] = [
  { kode: "2-3200", nama: "Pembayaran dimuka Bekon", saldo: 522000000 },
  { kode: "2-3300", nama: "Pembayaran dimuka Dewi", saldo: -1250 },
  { kode: "2-3400", nama: "Pembayaran dimuka David", saldo: 5000 },
];

// Saldo neraca iPOS per 30 November 2026. Daftar faktur terbuka lebih besar dari saldo buku,
// jadi piutang dan persediaan di neraca berangkat dari buku, lalu mengikuti perubahan sesudahnya.
export const piutangBuku = 516045265;
export const sisaPiutangAwal = 564816915;
export const piutangLain: SaldoAkun[] = [
  { kode: "1-1220", nama: "Piutang kartu kredit", saldo: 217000 },
  { kode: "1-1240", nama: "Piutang Lisa", saldo: 312400 },
];
export const persediaanBuku = 245616027;
export const nilaiStokAwal = 215243252;
export const potonganBeli: SaldoAkun = { kode: "1-1330", nama: "Potongan beli dan biaya lain", saldo: -466 };
export const hutangRinci: SaldoAkun[] = [
  { kode: "2-2150", nama: "Hutang JHP Herdi", saldo: 198000 },
  { kode: "2-2200", nama: "Hutang JHP Ita", saldo: 650000 },
];
export const ekuitasBuku: SaldoAkun[] = [
  { kode: "3-1000", nama: "Modal", saldo: 205139219 },
  { kode: "3-2000", nama: "Laba ditahan", saldo: -58085987 },
  { kode: "3-3000", nama: "Laba tahun berjalan", saldo: 27742428 },
  { kode: "3-5000", nama: "Historical balancing", saldo: 31389 },
];
