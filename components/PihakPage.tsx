"use client";

import { useEffect, useState } from "react";
import { db, semua } from "@/lib/api";
import { boleh, bolehUbahMaster, useAuth } from "@/lib/auth";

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
  const [nama, setNama] = useState("");
  const [telepon, setTelepon] = useState("");
  const [alamat, setAlamat] = useState("");
  const [cp, setCp] = useState("");
  const [keterangan, setKeterangan] = useState("");
  const [error, setError] = useState("");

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
              setError(ulang instanceof Error ? ulang.message : err.message);
              return;
            }
          }
        }
        setError(err.message);
      });
  }

  useEffect(() => {
    setCari("");
    setError("");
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

  async function simpan() {
    if (!bolehUbah || !nama.trim()) return;
    if (supplier && (!cp.trim() || !telepon.trim() || !alamat.trim())) {
      setError("Untuk supplier, CP, telepon, dan alamat wajib diisi.");
      return;
    }
    const { error: err } = supplier
      ? await db().from("supplier").insert({
          nama: nama.trim(),
          telepon: telepon.trim(),
          alamat: alamat.trim(),
          cp: cp.trim(),
          keterangan: keterangan.trim() || null,
        })
      : await db().from("pelanggan").insert({
          nama: nama.trim(),
          telepon: telepon.trim() || null,
          alamat: alamat.trim() || null,
        });
    if (err) {
      setError(err.message);
      return;
    }
    setNama("");
    setTelepon("");
    setAlamat("");
    setCp("");
    setKeterangan("");
    setError("");
    muat();
  }

  const kolomTabel = supplier
    ? ["Nama", "CP", "Telepon", "Alamat", "Keterangan"]
    : ["Nama", "Telepon", "Alamat"];

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-800 mb-6">{judul}</h1>
      {error && <p className="text-sm text-red-600 mb-3">{error}</p>}
      {bolehUbah && (
        <div className={`bg-white border border-gray-200 rounded-xl p-5 mb-6 grid grid-cols-1 gap-3 ${supplier ? "md:grid-cols-3 lg:grid-cols-6" : "md:grid-cols-4"}`}>
          <input value={nama} onChange={(e) => setNama(e.target.value)} placeholder="Nama" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          {supplier && (
            <input value={cp} onChange={(e) => setCp(e.target.value)} placeholder="CP (Contact Person)" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          )}
          <input value={telepon} onChange={(e) => setTelepon(e.target.value)} placeholder="Telepon" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          <input value={alamat} onChange={(e) => setAlamat(e.target.value)} placeholder="Alamat" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          {supplier && (
            <input value={keterangan} onChange={(e) => setKeterangan(e.target.value)} placeholder="Keterangan (mis. elektrikal, besi)" className="border border-gray-300 rounded-lg px-3 py-2 text-sm" />
          )}
          <button onClick={simpan} className="bg-orange-600 text-white rounded-lg text-sm">Simpan</button>
        </div>
      )}
      <input
        type="text"
        placeholder={supplier ? "Cari nama, CP, telepon, alamat, atau keterangan..." : "Cari nama, telepon, atau alamat..."}
        value={cari}
        onChange={(e) => setCari(e.target.value)}
        className="border border-gray-300 rounded-lg px-3 py-2 text-sm w-full max-w-md mb-4 focus:outline-none focus:ring-2 focus:ring-orange-400"
      />
      {rows.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">Belum ada {judul.toLowerCase()}</div>
      ) : tampil.length === 0 ? (
        <div className="bg-white rounded-xl border border-gray-200 p-8 text-center text-gray-400">Tidak ada yang cocok</div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50">
              <tr>
                {kolomTabel.map((h) => (
                  <th key={h} className="text-left px-4 py-3 font-medium text-gray-600">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {tampil.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-3">{r.nama}</td>
                  {supplier && <td className="px-4 py-3">{r.cp ?? "-"}</td>}
                  <td className="px-4 py-3">{r.telepon ?? "-"}</td>
                  <td className="px-4 py-3">{r.alamat ?? "-"}</td>
                  {supplier && <td className="px-4 py-3">{r.keterangan ?? "-"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
