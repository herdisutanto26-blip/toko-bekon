export type CaraSerah = "diambil" | "dikirim" | null;
export type StatusSerah = "belum" | "dikirim" | "diterima" | null;

/** Barang sudah keluar dari toko, diambil maupun dikirim. */
export function sudahSerah(status: StatusSerah) {
  return status === "diterima" || status === "dikirim";
}

export function labelSerah(_cara: CaraSerah, status: StatusSerah): string {
  if (sudahSerah(status)) return "Sudah";
  if (status === "belum") return "Belum diambil/kirim";
  return "Belum dicatat";
}

export function kelasSerah(status: StatusSerah): string {
  if (sudahSerah(status)) return "border-green-200 bg-green-50 text-green-800";
  if (status === "belum") return "border-amber-200 bg-amber-50 text-amber-950";
  return "border-gray-200 bg-gray-50 text-gray-600";
}

/** Barang masih di toko. */
export function belumSampai(status: StatusSerah) {
  return status === "belum";
}
