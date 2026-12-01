"use client";

import { useEffect, useState } from "react";
import { Merek } from "@/components/Merek";
import { FormSetelanPos, useSetelanPos } from "@/components/SetelanPos";
import { db } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { gayaNotaPos, lebarHalamanPos } from "@/lib/pos-cetak";

type Profil = {
  alamat: string;
  telepon: string;
  ucapan: string;
  catatan: string;
  instagram: string;
};

const kosong: Profil = { alamat: "", telepon: "", ucapan: "", catatan: "", instagram: "" };

function Garis() {
  return <div className="garis-nota my-1.5 border-t border-dashed border-gray-500" />;
}

function Meta({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-1">
      <span className="meta-kunci shrink-0 whitespace-nowrap">{k}</span>
      <span className="shrink-0">:</span>
      <span className="min-w-0 flex-1 break-words">{v}</span>
    </div>
  );
}

function Kanan({ k, v, tebal }: { k: string; v: string; tebal?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${tebal ? "font-bold" : ""}`}>
      <span>{k}</span>
      <span className="shrink-0">{v}</span>
    </div>
  );
}

function PratinjauNota({
  setelan,
  profil,
}: {
  setelan: ReturnType<typeof useSetelanPos>["setelan"];
  profil: Profil;
}) {
  const gaya = gayaNotaPos(setelan, ".nota-pratinjau");
  const halaman = lebarHalamanPos(setelan);
  const ucapan = (profil.ucapan.trim() || "Terima kasih telah berbelanja!").trim();
  const ig = profil.instagram.trim();

  return (
    <div>
      <style>{gaya}</style>
      <div
        className="nota-pratinjau mx-auto max-w-full border border-gray-200 bg-white font-mono text-[11px] leading-snug"
        style={{
          width: `${halaman}mm`,
          padding: `${setelan.marginAtas}mm ${setelan.marginKanan}mm ${setelan.marginBawah}mm ${setelan.marginKiri}mm`,
        }}
      >
        <div className="mb-1 flex justify-center">
          <Merek logo="h-8 w-auto" nama="text-sm" />
        </div>
        {profil.alamat.trim() && <p className="whitespace-pre-line break-words text-center">{profil.alamat.trim()}</p>}
        {profil.telepon.trim() && <p className="text-center">WA/Telp: {profil.telepon.trim()}</p>}
        <Garis />
        <Meta k="No. Nota" v="KSR-CONTOH-001" />
        <Meta k="Tanggal" v="01/12/2026 13:20" />
        <Meta k="Kasir" v="Kasir Toko" />
        <Meta k="Pelanggan" v="Umum" />
        <Garis />
        <div className="mb-1">
          <p className="break-words">Bekon slice 250 g</p>
          <div className="flex justify-between gap-2 pl-2">
            <span>2 pcs x 28.000</span>
            <span className="shrink-0">56.000</span>
          </div>
        </div>
        <div className="mb-1">
          <p className="break-words">Telur ayam 1 kg</p>
          <div className="flex justify-between gap-2 pl-2">
            <span>1 kg x 32.000</span>
            <span className="shrink-0">32.000</span>
          </div>
        </div>
        <Garis />
        <p className="flex gap-4">
          <span>brg = 2</span>
          <span>qty = 3</span>
        </p>
        <Garis />
        <Kanan k="TOTAL" v="88.000" tebal />
        <Kanan k="Bayar (Kasir)" v="100.000" />
        <Kanan k="Kembali" v="12.000" />
        <Garis />
        <p className="text-center">{ucapan}</p>
        {profil.catatan.trim() && (
          <p className="mt-1 whitespace-pre-line break-words text-center">{profil.catatan.trim()}</p>
        )}
        {ig && <p className="mt-1 text-center">IG: {ig.startsWith("@") ? ig : `@${ig}`}</p>}
      </div>
    </div>
  );
}

export default function PengaturanTokoPage() {
  const { user } = useAuth();
  const { setelan, setSetelan } = useSetelanPos();
  const [form, setForm] = useState<Profil>(kosong);
  const [memuat, setMemuat] = useState(true);
  const [menyimpan, setMenyimpan] = useState(false);
  const [pesan, setPesan] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    db()
      .from("profil")
      .select("alamat,telepon,ucapan,catatan,instagram")
      .eq("id", 1)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (err) setError(err.message);
        else if (data) {
          const row = data as Profil;
          setForm({
            alamat: row.alamat ?? "",
            telepon: row.telepon ?? "",
            ucapan: row.ucapan ?? "",
            catatan: row.catatan ?? "",
            instagram: row.instagram ?? "",
          });
        }
        setMemuat(false);
      });
  }, []);

  function isi(kunci: keyof Profil, nilai: string) {
    setForm((prev) => ({ ...prev, [kunci]: nilai }));
  }

  async function simpanProfil() {
    setMenyimpan(true);
    setError("");
    setPesan("");
    const { error: err } = await db().from("profil").upsert({
      id: 1,
      alamat: form.alamat.trim() || null,
      telepon: form.telepon.trim() || null,
      ucapan: form.ucapan.trim() || null,
      catatan: form.catatan.trim() || null,
      instagram: form.instagram.trim() || null,
    });
    setMenyimpan(false);
    if (err) setError(err.message);
    else setPesan("Tersimpan. Nota berikutnya memakai data ini.");
  }

  if (memuat) return <p className="text-sm text-gray-500">Memuat data toko...</p>;

  return (
    <div className="max-w-3xl space-y-8">
      <div className="max-w-xl">
        <h1 className="mb-1 text-2xl font-bold text-gray-800">Data toko</h1>
        <p className="mb-4 text-sm text-gray-600">
          Ini yang tercetak di kepala dan kaki nota. Kosongkan kalau belum mau ditampilkan.
        </p>
        <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
          <label className="block text-sm">
            Alamat toko
            <textarea value={form.alamat} onChange={(e) => isi("alamat", e.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            WA / telepon
            <input value={form.telepon} onChange={(e) => isi("telepon", e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            Ucapan
            <input value={form.ucapan} onChange={(e) => isi("ucapan", e.target.value)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            Catatan bawah
            <textarea value={form.catatan} onChange={(e) => isi("catatan", e.target.value)} rows={3} placeholder="Misalnya aturan penukaran barang" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          <label className="block text-sm">
            Instagram
            <input value={form.instagram} onChange={(e) => isi("instagram", e.target.value)} placeholder="@tokobekon" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
          </label>
          {error && <p className="text-sm text-red-600">{error}</p>}
          {pesan && <p className="text-sm text-green-700">{pesan}</p>}
          <button type="button" onClick={simpanProfil} disabled={menyimpan || user?.latihan} className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
            Simpan
          </button>
        </div>
      </div>

      <div>
        <h2 className="mb-1 text-xl font-bold text-gray-800">Printer POS</h2>
        <p className="mb-4 text-sm text-gray-600">
          Pasang{" "}
          <a href="/cetak-eppos.bat" download className="text-orange-700 underline">
            program cetak (cetak-eppos.bat)
          </a>{" "}
          sekali di PC kasir: klik dua kali, tunggu tulisan SIAP. Setelah itu tombol Cetak nota langsung ke printer
          tanpa dialog, panjang kertas pas isi, dan otomatis jalan tiap Windows menyala. Tanpa program, cetak memakai
          dialog Chrome (kertas Nota 60). Penggeser &quot;Sisa kertas di bawah&quot; mengatur dorongan kertas setelah
          tulisan terakhir.
        </p>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]">
          <div className="space-y-3 rounded-xl border border-gray-200 bg-white p-4">
            <FormSetelanPos setelan={setelan} onChange={setSetelan} />
          </div>
          <div className="overflow-x-auto rounded-xl border border-dashed border-gray-300 bg-gray-50 p-4">
            <p className="mb-3 text-sm font-medium text-gray-700">Pratinjau struk</p>
            <PratinjauNota setelan={setelan} profil={form} />
          </div>
        </div>
      </div>
    </div>
  );
}
