export type Buku = "kasir" | "umum" | "bekon";

const BAWAAN: { id: Buku; label: string }[] = [
  { id: "umum", label: "Pelanggan umum" },
  { id: "bekon", label: "Bekon" },
];

export function PilihBuku({
  nilai,
  onPilih,
  pilihan = BAWAAN,
}: {
  nilai: Buku;
  onPilih: (buku: Buku) => void;
  pilihan?: { id: Buku; label: string }[];
}) {
  return (
    <div className="mb-4 flex gap-2">
      {pilihan.map((item) => {
        const aktif = nilai === item.id;
        const warna =
          item.id === "bekon"
            ? aktif
              ? "bg-merek-biru-tua text-white"
              : "border border-gray-200 bg-white text-gray-700"
            : item.id === "kasir"
              ? aktif
                ? "bg-orange-600 text-white"
                : "border border-gray-200 bg-white text-gray-700"
              : aktif
                ? "bg-gray-900 text-white"
                : "border border-gray-200 bg-white text-gray-700";
        return (
          <button key={item.id} type="button" onClick={() => onPilih(item.id)} className={`rounded-lg px-3 py-1.5 text-sm font-medium ${warna}`}>
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
