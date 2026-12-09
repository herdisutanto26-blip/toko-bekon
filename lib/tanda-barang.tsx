import { db } from "@/lib/api";

/** Bahan dianggap tidak bergerak bila transaksi terakhir sebelum tanggal ini. */
export const BATAS_TIDAK_AKTIF = "2026-01-01";

export type JejakBarang = {
  pernahKeluar: Set<string>;
  terakhir: Map<string, string>;
};

export type SaringTanda = "stok0" | "stokAda";

function tanggalDari(nilai: unknown) {
  if (!nilai || typeof nilai !== "object") return null;
  const satu = Array.isArray(nilai) ? nilai[0] : nilai;
  if (!satu || typeof satu !== "object" || !("tanggal" in satu)) return null;
  const tanggal = (satu as { tanggal?: unknown }).tanggal;
  return typeof tanggal === "string" && tanggal ? tanggal : null;
}

function catat(jejak: JejakBarang, id: unknown, tanggal: string | null, keluar: boolean) {
  if (typeof id !== "string" || !id) return;
  if (keluar) jejak.pernahKeluar.add(id);
  if (!tanggal) return;
  const ada = jejak.terakhir.get(id);
  if (!ada || tanggal > ada) jejak.terakhir.set(id, tanggal);
}

async function susuri(
  ambil: (dari: number, sampai: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
  pakai: (row: Record<string, unknown>) => void,
) {
  const ukuran = 1000;
  for (let dari = 0; ; dari += ukuran) {
    const { data, error } = await ambil(dari, dari + ukuran - 1);
    if (error) throw new Error(error.message);
    const bagian = (data ?? []) as Record<string, unknown>[];
    for (const row of bagian) pakai(row);
    if (bagian.length < ukuran) break;
  }
}

let cacheJejak: Promise<JejakBarang> | null = null;

/** Jejak jual, beli, keluar penyesuaian, dan retur beli untuk semua bahan. */
export function muatJejakBarang() {
  if (!cacheJejak) {
    cacheJejak = (async () => {
      const jejak: JejakBarang = { pernahKeluar: new Set(), terakhir: new Map() };
      await Promise.all([
        susuri(
          (dari, sampai) => db().from("penjualan_item").select("produk_id,penjualan!inner(tanggal)").order("id").range(dari, sampai),
          (row) => catat(jejak, row.produk_id, tanggalDari(row.penjualan), true),
        ),
        susuri(
          (dari, sampai) => db().from("pembelian_item").select("produk_id,pembelian!inner(tanggal)").order("id").range(dari, sampai),
          (row) => catat(jejak, row.produk_id, tanggalDari(row.pembelian), false),
        ),
        susuri(
          (dari, sampai) => db()
            .from("penyesuaian_stok_item")
            .select("produk_id,penyesuaian_stok!inner(jenis,tanggal)")
            .eq("penyesuaian_stok.jenis", "keluar")
            .order("id")
            .range(dari, sampai),
          (row) => catat(jejak, row.produk_id, tanggalDari(row.penyesuaian_stok), true),
        ).catch(() => {}),
        susuri(
          (dari, sampai) => db()
            .from("retur_pembelian_item")
            .select("produk_id,retur_pembelian!inner(tanggal)")
            .order("id")
            .range(dari, sampai),
          (row) => catat(jejak, row.produk_id, tanggalDari(row.retur_pembelian), true),
        ).catch(() => {}),
      ]);
      return jejak;
    })().catch((err) => {
      cacheJejak = null;
      throw err;
    });
  }
  return cacheJejak;
}

/** Stok 0 tidak aktif: kosong dan tidak ada beli/jual sejak 2026. Stok ada tidak aktif: stok masih ada, belum pernah keluar. */
export function tandaBarang(item: { id: string; stok?: number | null }, jejak: JejakBarang | null) {
  const stok = Number(item.stok ?? 0);
  if (!jejak) return { referensi: false, belumKeluar: false };
  const terakhir = jejak.terakhir.get(item.id);
  return {
    referensi: stok <= 0 && (!terakhir || terakhir < BATAS_TIDAK_AKTIF),
    belumKeluar: stok > 0 && !jejak.pernahKeluar.has(item.id),
  };
}

const kelasLencana = "rounded px-1.5 py-0.5 text-[11px] font-bold leading-tight";

export function LencanaBarang({
  referensi,
  belumKeluar,
  onSaring,
}: {
  referensi?: boolean;
  belumKeluar?: boolean;
  onSaring?: (jenis: SaringTanda) => void;
}) {
  if (!referensi && !belumKeluar) return null;
  return (
    <span className="ml-2 inline-flex flex-wrap items-center gap-1 align-middle">
      {referensi && (
        <button
          type="button"
          title="Stok kosong dan tidak ada transaksi sejak 2026. Klik untuk menyaring daftar."
          onClick={() => onSaring?.("stok0")}
          className={`${kelasLencana} bg-amber-200 text-amber-950 hover:bg-amber-300`}
        >
          Stok 0 tidak aktif
        </button>
      )}
      {belumKeluar && (
        <button
          type="button"
          title="Stok masih ada, tetapi belum pernah terjual atau keluar. Klik untuk menyaring daftar."
          onClick={() => onSaring?.("stokAda")}
          className={`${kelasLencana} bg-red-200 text-red-900 hover:bg-red-300`}
        >
          Stok ada tidak aktif
        </button>
      )}
    </span>
  );
}

export function TombolSaringTanda({
  nilai,
  onUbah,
  jumlah,
}: {
  nilai: SaringTanda | null;
  onUbah: (nilai: SaringTanda | null) => void;
  jumlah?: number | null;
}) {
  function klik(jenis: SaringTanda) {
    onUbah(nilai === jenis ? null : jenis);
  }
  const total = nilai && jumlah != null ? jumlah.toLocaleString("id-ID") : null;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 text-xs text-gray-600">
      <button
        type="button"
        aria-pressed={nilai === "stok0"}
        onClick={() => klik("stok0")}
        className={`${kelasLencana} bg-amber-200 text-amber-950 hover:bg-amber-300 ${nilai === "stok0" ? "ring-2 ring-amber-700" : ""}`}
      >
        Stok 0 tidak aktif{nilai === "stok0" && total ? ` · ${total} item` : ""}
      </button>
      <button
        type="button"
        aria-pressed={nilai === "stokAda"}
        onClick={() => klik("stokAda")}
        className={`${kelasLencana} bg-red-200 text-red-900 hover:bg-red-300 ${nilai === "stokAda" ? "ring-2 ring-red-700" : ""}`}
      >
        Stok ada tidak aktif{nilai === "stokAda" && total ? ` · ${total} item` : ""}
      </button>
      <span>
        {total ? `Total ${total} item. Klik tanda yang sama untuk menampilkan semua bahan.` : "Klik tanda untuk menyaring daftar."}
      </span>
    </div>
  );
}
