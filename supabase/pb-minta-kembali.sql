-- Staf bisa minta pesanan pembelian dikembalikan ke pengisian.
-- Kepala toko ACC permintaan itu, lalu pesanan kembali ke pengisian.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro. Aman dijalankan ulang.

alter table toko.pesanan_pembelian add column if not exists kembali_status text not null default 'belum';
alter table toko.pesanan_pembelian add column if not exists alasan_minta_kembali text;
alter table toko.pesanan_pembelian add column if not exists diminta_kembali_oleh text;
alter table toko.pesanan_pembelian add column if not exists alasan_tolak_kembali text;

alter table toko.pesanan_pembelian drop constraint if exists pesanan_pembelian_kembali_status_cek;
alter table toko.pesanan_pembelian add constraint pesanan_pembelian_kembali_status_cek
  check (kembali_status in ('belum', 'diajukan'));

create or replace function toko.minta_kembali_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_alasan text := btrim(coalesce(payload->>'alasan', ''));
  v_po toko.pesanan_pembelian%rowtype;
begin
  if v_alasan = '' then
    raise exception 'Alasan minta dikembalikan wajib diisi';
  end if;
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.status <> 'menunggu' or v_po.pembelian_id is not null then
    raise exception 'Pesanan ini sudah tidak bisa diminta dikembalikan';
  end if;
  if v_po.persetujuan not in ('diajukan', 'disetujui') then
    raise exception 'Pesanan ini masih di pengisian';
  end if;
  if coalesce(v_po.kembali_status, 'belum') = 'diajukan' then
    return v_id;
  end if;
  update toko.pesanan_pembelian
  set kembali_status = 'diajukan',
      alasan_minta_kembali = v_alasan,
      diminta_kembali_oleh = nullif(payload->>'diminta_oleh', ''),
      alasan_tolak_kembali = null,
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.batal_minta_kembali_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
begin
  update toko.pesanan_pembelian
  set kembali_status = 'belum',
      alasan_minta_kembali = null,
      diminta_kembali_oleh = null,
      updated_at = now()
  where id = v_id
    and status = 'menunggu'
    and pembelian_id is null
    and kembali_status = 'diajukan';
  if not found then
    raise exception 'Permintaan kembali ini sudah tidak menunggu';
  end if;
  return v_id;
end;
$$;

create or replace function toko.setujui_minta_kembali_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
  v_alasan text;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa ACC permintaan kembali';
  end if;
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if coalesce(v_po.kembali_status, 'belum') <> 'diajukan' then
    raise exception 'Permintaan kembali ini tidak menunggu ACC';
  end if;
  v_alasan := btrim(coalesce(nullif(payload->>'alasan', ''), v_po.alasan_minta_kembali, ''));
  if v_alasan = '' then
    raise exception 'Alasan penolakan wajib diisi';
  end if;
  return toko.kembalikan_pesanan_pembelian(jsonb_build_object(
    'id', v_id,
    'peran', 'admin',
    'alasan', v_alasan
  ));
end;
$$;

create or replace function toko.tolak_minta_kembali_pesanan_pembelian(payload jsonb)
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
    raise exception 'Hanya kepala toko yang bisa menolak permintaan kembali';
  end if;
  if v_alasan = '' then
    raise exception 'Alasan penolakan wajib diisi';
  end if;
  update toko.pesanan_pembelian
  set kembali_status = 'belum',
      alasan_minta_kembali = null,
      diminta_kembali_oleh = null,
      alasan_tolak_kembali = v_alasan,
      updated_at = now()
  where id = v_id
    and status = 'menunggu'
    and pembelian_id is null
    and kembali_status = 'diajukan';
  if not found then
    raise exception 'Permintaan kembali ini tidak menunggu ACC';
  end if;
  return v_id;
end;
$$;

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
      masuk_status = 'belum',
      diajukan_masuk_oleh = null,
      alasan_kembali = v_alasan,
      kembali_status = 'belum',
      alasan_minta_kembali = null,
      diminta_kembali_oleh = null,
      alasan_tolak_kembali = null,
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
      kembali_status = 'belum',
      alasan_minta_kembali = null,
      diminta_kembali_oleh = null,
      alasan_tolak_kembali = null,
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.setujui_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menyetujui';
  end if;
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if coalesce(v_po.kembali_status, 'belum') = 'diajukan' then
    raise exception 'Ada permintaan dikembalikan. ACC atau tolak permintaan itu dulu.';
  end if;
  update toko.pesanan_pembelian
  set persetujuan = 'disetujui',
      disetujui_oleh = nullif(payload->>'disetujui_oleh', ''),
      kembali_status = 'belum',
      alasan_minta_kembali = null,
      diminta_kembali_oleh = null,
      alasan_tolak_kembali = null,
      updated_at = now()
  where id = v_id and status = 'menunggu' and persetujuan = 'diajukan';
  if not found then
    raise exception 'Pengajuan ini tidak menunggu persetujuan';
  end if;
  return v_id;
end;
$$;

create or replace function toko.ajukan_masuk_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
begin
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.pembelian_id is not null or v_po.status <> 'menunggu' then
    raise exception 'Pesanan ini sudah tidak menunggu';
  end if;
  if v_po.persetujuan <> 'disetujui' then
    raise exception 'Pesanan belum disetujui kepala toko';
  end if;
  if coalesce(v_po.kembali_status, 'belum') = 'diajukan' then
    raise exception 'Ada permintaan dikembalikan. Tunggu ACC kepala toko dulu.';
  end if;
  if coalesce(v_po.masuk_status, 'belum') = 'diajukan' then
    return v_id;
  end if;
  if v_po.cara_bayar = 'tempo' and nullif(payload->>'jatuh_tempo', '') is not null then
    v_po.jatuh_tempo := (payload->>'jatuh_tempo')::date;
  end if;
  if v_po.cara_bayar in ('tunai', 'transfer', 'tempo') and not exists (
    select 1 from toko.lampiran_pb where pesanan_id = v_id and jenis = 'nota'
  ) then
    raise exception 'Lampirkan nota atau faktur supplier';
  end if;
  if v_po.cara_bayar in ('tunai', 'transfer') and not exists (
    select 1 from toko.lampiran_pb where pesanan_id = v_id and jenis = 'bayar'
  ) then
    raise exception 'Lampirkan bukti transfer atau bukti bayar tunai';
  end if;
  if v_po.cara_bayar = 'tempo' and v_po.jatuh_tempo is null then
    raise exception 'Jatuh tempo wajib diisi dari nota supplier';
  end if;
  if v_po.cara_bayar is not null and exists (
    select 1 from toko.pesanan_pembelian_item i
    where i.pesanan_id = v_id
      and not exists (
        select 1 from toko.lampiran_pb l
        where l.pesanan_id = v_id and l.produk_id = i.produk_id and l.jenis = 'terima'
      )
  ) then
    raise exception 'Setiap barang perlu foto penerimaan';
  end if;

  update toko.pesanan_pembelian
  set masuk_status = 'diajukan',
      diajukan_masuk_oleh = nullif(payload->>'diajukan_oleh', ''),
      jatuh_tempo = case when cara_bayar = 'tempo' then v_po.jatuh_tempo else jatuh_tempo end,
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.setujui_masuk_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_po toko.pesanan_pembelian%rowtype;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menyetujui masuk pembelian';
  end if;
  select * into v_po from toko.pesanan_pembelian where id = v_id for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if coalesce(v_po.kembali_status, 'belum') = 'diajukan' then
    raise exception 'Ada permintaan dikembalikan. ACC atau tolak permintaan itu dulu.';
  end if;
  if coalesce(v_po.masuk_status, 'belum') <> 'diajukan' or v_po.status <> 'menunggu' then
    raise exception 'Masuk pembelian ini tidak menunggu persetujuan';
  end if;
  return toko.jadi_pembelian_dari_po(payload || jsonb_build_object(
    'peran', 'admin',
    'dicatat_oleh', coalesce(nullif(payload->>'disetujui_oleh', ''), nullif(payload->>'dicatat_oleh', ''), v_po.diajukan_masuk_oleh)
  ));
end;
$$;

grant execute on function toko.minta_kembali_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.batal_minta_kembali_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_minta_kembali_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.tolak_minta_kembali_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.kembalikan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_masuk_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_masuk_pembelian(jsonb) to anon, authenticated, service_role;

notify pgrst, 'reload schema';
