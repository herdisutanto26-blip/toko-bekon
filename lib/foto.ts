export type FotoLampiran = { nama: string; isi: string };

export function urlFoto(isi: string) {
  const pecah = isi.split(",");
  if (pecah.length < 2 || !isi.startsWith("data:")) return isi;
  try {
    const mime = isi.match(/^data:(.*?);/)?.[1] || "image/jpeg";
    const biner = atob(pecah.slice(1).join(","));
    const byte = new Uint8Array(biner.length);
    for (let i = 0; i < biner.length; i += 1) byte[i] = biner.charCodeAt(i);
    return URL.createObjectURL(new Blob([byte], { type: mime }));
  } catch {
    return isi;
  }
}

const BATAS = 100 * 1024;

function blobKeData(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const baca = new FileReader();
    baca.onload = () => resolve(String(baca.result));
    baca.onerror = () => reject(new Error("Foto gagal dibaca"));
    baca.readAsDataURL(blob);
  });
}

export async function kompresFoto(file: File): Promise<FotoLampiran> {
  if (!file.type.startsWith("image/")) throw new Error("File harus berupa foto");
  const gambar = await createImageBitmap(file);
  try {
    let lebar = gambar.width;
    let tinggi = gambar.height;
    const sisi = Math.max(lebar, tinggi);
    if (sisi > 1600) {
      const rasio = 1600 / sisi;
      lebar = Math.max(1, Math.round(lebar * rasio));
      tinggi = Math.max(1, Math.round(tinggi * rasio));
    }
    const kanvas = document.createElement("canvas");
    const ctx = kanvas.getContext("2d");
    if (!ctx) throw new Error("Foto gagal diperkecil");
    let kualitas = 0.82;
    for (let langkah = 0; langkah < 12; langkah += 1) {
      kanvas.width = lebar;
      kanvas.height = tinggi;
      ctx.drawImage(gambar, 0, 0, lebar, tinggi);
      const blob = await new Promise<Blob | null>((resolve) => kanvas.toBlob(resolve, "image/jpeg", kualitas));
      if (blob && blob.size <= BATAS) {
        return { nama: file.name.replace(/\.\w+$/, "") + ".jpg", isi: await blobKeData(blob) };
      }
      if (kualitas > 0.45) kualitas = Math.round((kualitas - 0.12) * 100) / 100;
      else {
        lebar = Math.max(1, Math.round(lebar * 0.75));
        tinggi = Math.max(1, Math.round(tinggi * 0.75));
      }
    }
    throw new Error("Foto masih lebih dari 100 KB setelah diperkecil");
  } finally {
    gambar.close();
  }
}
