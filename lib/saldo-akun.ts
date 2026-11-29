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
];
