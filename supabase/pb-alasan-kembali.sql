-- Alasan wajib saat kepala toko mengembalikan pesanan pembelian ke pengisian.
-- Jalankan di SQL Editor proyek bekon-pro (schema toko).

alter table toko.pesanan_pembelian add column if not exists alasan_kembali text;

create or replace function toko.kembalikan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_alasan text := btrim(coalesce(payload->>'alasan', ''));
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa mengembalikan';
  end if;
  if v_alasan = '' then
    raise exception 'Alasan penolakan wajib diisi';
  end if;
  update toko.pesanan_pembelian
  set persetujuan = 'belum',
      disetujui_oleh = null,
      bayar_status = 'belum',
      dibayar_pada = null,
      diajukan_bayar_oleh = null,
      disetujui_bayar_oleh = null,
      alasan_kembali = v_alasan,
      updated_at = now()
  where id = v_id
    and status = 'menunggu'
    and pembelian_id is null
    and persetujuan in ('diajukan', 'disetujui');
  if not found then
    raise exception 'Pesanan ini tidak bisa dikembalikan';
  end if;
  return v_id;
end;
$$;

create or replace function toko.ajukan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
  v_item record;
  v_program numeric;
  v_foto jsonb;
begin
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.status <> 'menunggu' or v_po.persetujuan <> 'belum' then
    raise exception 'Pesanan ini tidak bisa diajukan';
  end if;
  if v_po.cara_bayar is null then
    raise exception 'Pilih metode bayar sebelum mengajukan';
  end if;
  if exists (
    select 1 from toko.permintaan_stok where pesanan_id = v_id and status = 'menunggu'
  ) then
    raise exception 'Perubahan stok masih menunggu persetujuan kepala toko';
  end if;

  for v_item in
    select i.id, i.produk_id, i.stok_fisik, i.konversi, p.stok, p.nama
    from toko.pesanan_pembelian_item i
    join toko.produk p on p.id = i.produk_id
    where i.pesanan_id = v_id
  loop
    if v_item.stok_fisik is null then
      raise exception 'Stok fisik wajib diisi dari cek barang';
    end if;
    v_program := round(v_item.stok / coalesce(nullif(v_item.konversi, 0), 1), 2);
    if round(v_item.stok_fisik, 2) <> v_program then
      raise exception 'Stok fisik % belum sama dengan stok program. Minta perubahan stok dulu.', v_item.nama;
    end if;
    update toko.pesanan_pembelian_item set stok_program = v_program where id = v_item.id;

    select coalesce(jsonb_agg(elemen), '[]'::jsonb) into v_foto
    from jsonb_array_elements(coalesce(payload->'foto', '[]'::jsonb)) elemen
    where elemen->>'produk_id' = v_item.produk_id::text;
    if jsonb_array_length(v_foto) > 0 then
      perform toko.simpan_foto_pb(v_id, null, v_item.produk_id, v_foto);
    end if;
    if (
      select count(*) from toko.lampiran_pb
      where pesanan_id = v_id and produk_id = v_item.produk_id and jenis = 'stok'
    ) not between 1 and 3 then
      raise exception 'Lampirkan 1 sampai 3 foto bukti untuk %', v_item.nama;
    end if;
  end loop;

  update toko.pesanan_pembelian
  set persetujuan = 'diajukan',
      diajukan_oleh = nullif(payload->>'diajukan_oleh', ''),
      alasan_kembali = null,
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

grant execute on function toko.kembalikan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
