"use client";

import { useEffect, useState } from "react";
import { db, semua } from "@/lib/api";
import { boleh, bolehUbahMaster, useAuth } from "@/lib/auth";
import { pesanError } from "@/lib/format";

type Row = {
  id: string;
  nama: string;
  telepon: string | null;
  alamat: string | null;
  cp?: string | null;
  keterangan?: string | null;
};

export default function PihakPage({ jenis }: { jenis: "pelanggan" | "supplier" }) {
  const { user } = useAuth();
  const judul = jenis === "pelanggan" ? "Pelanggan" : "Supplier";
  const supplier = jenis === "supplier";
  const bolehUbah = bolehUbahMaster(user) || (!!user && boleh(user, supplier ? "/supplier" : "/pelanggan"));
  const [rows, setRows] = useState<Row[]>([]);
  const [cari, setCari] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [nama, setNama] = useState("");
  const [telepon, setTelepon] = useState("");
  const [alamat, setAlamat] = useState("");
  const [cp, setCp] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [menyimpan, setMenyimpan] = useState(false);

  function resetForm() {
    setEditId(null);
    setNama("");
    setTelepon("");
    setAlamat("");
    setCp("");
    setKeterangan("");
  }

  function muat() {
    const kolom = supplier ? "id,nama,telepon,alamat,cp,keterangan" : "id,nama,telepon,alamat";
    semua<Row>((dari, sampai) =>
      db().from(jenis).select(kolom).eq("aktif", true).order("nama").range(dari, sampai)
    )
      .then((data) => setRows(data))
      .catch(async (err: Error) => {
        if (supplier && /cp|keterangan/i.test(err.message)) {
          try {
            const data = await semua<Row>((dari, sampai) =>
              db().from(jenis).select("id,nama,telepon,alamat,keterangan").eq("aktif", true).order("nama").range(dari, sampai)
            );
            setRows(data);
            setError("Kolom CP belum ada di database. Jalankan supabase/supplier-cp.sql");
            return;
          } catch {
            try {
              const data = await semua<Row>((dari, sampai) =>
                db().from(jenis).select("id,nama,telepon,alamat").eq("aktif", true).order("nama").range(dari, sampai)
              );
              setRows(data);
              setError("Kolom CP/keterangan belum ada di database. Jalankan supabase/supplier-cp.sql");
              return;
            } catch (ulang: unknown) {
              setError(ulang instanceof Error ? pesanError(ulang.message) : pesanError(err.message));
              return;
            }
          }
        }
        setError(pesanError(err.message));
      });
  }

  useEffect(() => {
    setCari("");
    setError("");
    setInfo("");
    resetForm();
    muat();
  }, [jenis]);

  const kata = cari.trim().toLowerCase();
  const tampil = kata
    ? rows.filter((r) =>
        r.nama.toLowerCase().includes(kata) ||
        (r.telepon ?? "").toLowerCase().includes(kata) ||
        (r.alamat ?? "").toLowerCase().includes(kata) ||
        (r.cp ?? "").toLowerCase().includes(kata) ||
        (r.keterangan ?? "").toLowerCase().includes(kata)
      )
    : rows;

  function bukaUbah(row: Row) {
    if (!bolehUbah || user?.latihan) return;
    setEditId(row.id);
    setNama(row.nama ?? "");
    setTelepon(row.telepon ?? "");
    setAlamat(row.alamat ?? "");
    setCp(row.cp ?? "");
    setKeterangan(row.keterangan ?? "");
    setError("");
    setInfo("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function simpan() {
    if (!bolehUbah || user?.latihan || !nama.trim()) return;
    if (supplier && (!cp.trim() || !telepon.trim() || !alamat.trim())) {
      setError("Untuk supplier, CP, telepon, dan alamat wajib diisi.");
      return;
    }
    setMenyimpan(true);
    setError("");
    setInfo("");
    const isiSupplier = {
      nama: nama.trim(),
      telepon: telepon.trim(),
      alamat: alamat.trim(),
      cp: cp.trim(),
      keterangan: keterangan.trim() || null,
    };
    const isiPelanggan = {
      nama: nama.trim(),
      telepon: telepon.trim() || null,
      alamat: alamat.trim() || null,
    };
    try {
      let err: { message: string } | null = null;
      if (editId) {
        if (supplier) {
          let hasil = await db().from("supplier").update(isiSupplier).eq("id", editId);
          if (hasil.error && /cp|keterangan/i.test(hasil.error.message)) {
            hasil = await db()
              .from("supplier")
              .update({ nama: isiSupplier.nama, telepon: isiSupplier.telepon, alamat: isiSupplier.alamat })
              .eq("id", editId);
          }
          err = hasil.error;
        } else {
          const hasil = await db().from("pelanggan").update(isiPelanggan).eq("id", editId);
          err = hasil.error;
        }
      } else if (supplier) {
        let hasil = await db().from("supplier").insert(isiSupplier);
        if (hasil.error && /cp|keterangan/i.test(hasil.error.message)) {
          hasil = await db()
            .from("supplier")
            .insert({ nama: isiSupplier.nama, telepon: isiSupplier.telepon, alamat: isiSupplier.alamat });
        }
        err = hasil.error;
      } else {
        const hasil = await db().from("pelanggan").insert(isiPelanggan);
        err = hasil.error;
      }
      if (err) {
        setError(pesanError(err.message));
        return;
      }
      setInfo(editId ? `${judul} berhasil diubah.` : `${judul} baru tersimpan.`);
      resetForm();
      muat();
    } finally {
      setMenyimpan(false);
    }
  }

  const kolomTabel = supplier
    ? ["Nama", "CP", "Telepon", "Alamat", "Keterangan"]
    : ["Nama", "Telepon", "Alamat"];
  if (bolehUbah) kolomTabel.push("");

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-800 mb-6">{judul}</h1>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      {info && <p className="mb-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">{info}</p>}
      {bolehUbah && (
        <div className={`mb-6 grid grid-cols-1 gap-3 rounded-xl border border-gray-200 bg-white p-5 ${supplier ? "md:grid-cols-3 lg:grid-cols-6" : "md:grid-cols-4"}`}>
          {editId && (
            <p className="text-sm font-medium text-orange-800 md:col-span-full">
              Mengubah data {judul.toLowerCase()}. Klik Batal untuk menambah baru.
            </p>
          )}
          <input value={nama} onChange={(e) => setNama(e.target.value)} placeholder="Nama" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          {supplier && (
            <input value={cp} onChange={(e) => setCp(e.target.value)} placeholder="CP (Contact Person)" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          )}
          <input value={telepon} onChange={(e) => setTelepon(e.target.value)} placeholder="Telepon" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <input value={alamat} onChange={(e) => setAlamat(e.target.value)} placeholder="Alamat" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          {supplier && (
            <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} placeholder="Keterangan (mis. elektrikal, besi)" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          )}
          <div className="flex gap-2">
            {editId && (
              <button type="button" onClick={resetForm} disabled={menyimpan} className="rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 disabled:opacity-50">
                Batal
              </button>
            )}
            <button type="button" onClick={() => { void simpan(); }} disabled={menyimpan || user?.latihan || !nama.trim()} className="flex-1 rounded-lg bg-orange-600 px-3 py-2 text-sm text-white disabled:opacity-50">
              {menyimpan ? "Menyimpan..." : editId ? "Simpan perubahan" : "Simpan"}
            </button>
          </div>
        </div>
      )}
      <input
        type="text"
        placeholder={supplier ? "Cari nama, CP, telepon, alamat, atau keterangan..." : "Cari nama, telepon, atau alamat..."}
        value={cari}
        onChange={(e) => setCari(e.target.value)}
        className="mb-4 w-full max-w-md rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      {rows.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-400">Belum ada {judul.toLowerCase()}</div>
      ) : tampil.length === 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white p-8 text-center text-gray-400">Tidak ada yang cocok</div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                {kolomTabel.map((h, i) => (
                  <th key={h || `aksi-${i}`} className="px-4 py-3 text-left font-medium text-gray-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {tampil.map((r) => (
                <tr key={r.id} className={editId === r.id ? "bg-orange-50/60" : ""}>
                  <td className="px-4 py-3">{r.nama}</td>
                  {supplier && <td className="px-4 py-3">{r.cp ?? "-"}</td>}
                  <td className="px-4 py-3">{r.telepon ?? "-"}</td>
                  <td className="px-4 py-3">{r.alamat ?? "-"}</td>
                  {supplier && <td className="px-4 py-3">{r.keterangan ?? "-"}</td>}
                  {bolehUbah && (
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => bukaUbah(r)}
                        disabled={user?.latihan}
                        className="rounded-lg border border-gray-300 px-2.5 py-1 text-xs font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                      >
                        Ubah
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
