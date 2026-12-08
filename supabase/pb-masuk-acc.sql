-- Masuk pembelian menunggu persetujuan kepala toko.
-- Klik Masuk pembelian hanya mengajukan. Setujui di menu keputusan langsung menjadi nota.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro. Aman dijalankan ulang.

alter table toko.pesanan_pembelian add column if not exists masuk_status text not null default 'belum';
alter table toko.pesanan_pembelian add column if not exists diajukan_masuk_oleh text;

alter table toko.pesanan_pembelian drop constraint if exists pesanan_pembelian_masuk_status_cek;
alter table toko.pesanan_pembelian add constraint pesanan_pembelian_masuk_status_cek
  check (masuk_status in ('belum', 'diajukan'));

create or replace function toko.jadi_pembelian_dari_po(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_po toko.pesanan_pembelian%rowtype;
  v_items jsonb;
  v_id uuid;
  v_total numeric;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menyelesaikan masuk pembelian';
  end if;
  select * into v_po
  from toko.pesanan_pembelian
  where id = nullif(payload->>'id', '')::uuid
  for update;
  if not found then
    raise exception 'Pesanan tidak ditemukan';
  end if;
  if v_po.pembelian_id is not null then
    return v_po.pembelian_id;
  end if;
  if v_po.status <> 'menunggu' then
    raise exception 'Pesanan ini sudah tidak menunggu';
  end if;
  if v_po.persetujuan <> 'disetujui' then
    raise exception 'Pesanan belum disetujui kepala toko';
  end if;
  if coalesce(v_po.masuk_status, 'belum') <> 'diajukan' then
    raise exception 'Klik Masuk pembelian dulu, lalu tunggu persetujuan kepala toko';
  end if;
  if v_po.cara_bayar in ('tunai', 'transfer', 'tempo') and not exists (
    select 1 from toko.lampiran_pb
    where pesanan_id = v_po.id and jenis = 'nota'
  ) then
    raise exception 'Lampirkan nota atau faktur supplier';
  end if;
  if v_po.cara_bayar in ('tunai', 'transfer') and not exists (
    select 1 from toko.lampiran_pb
    where pesanan_id = v_po.id and jenis = 'bayar'
  ) then
    raise exception 'Lampirkan bukti transfer atau bukti bayar tunai';
  end if;
  if v_po.cara_bayar = 'tempo' and nullif(payload->>'jatuh_tempo', '') is not null then
    v_po.jatuh_tempo := (payload->>'jatuh_tempo')::date;
    update toko.pesanan_pembelian
    set jatuh_tempo = v_po.jatuh_tempo, updated_at = now()
    where id = v_po.id;
  end if;
  if v_po.cara_bayar = 'tempo' and v_po.jatuh_tempo is null then
    raise exception 'Jatuh tempo wajib diisi dari nota supplier';
  end if;
  if v_po.cara_bayar is not null and exists (
    select 1 from toko.pesanan_pembelian_item i
    where i.pesanan_id = v_po.id
      and not exists (
        select 1 from toko.lampiran_pb l
        where l.pesanan_id = v_po.id and l.produk_id = i.produk_id and l.jenis = 'terima'
      )
  ) then
    raise exception 'Setiap barang perlu foto penerimaan';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'produk_id', produk_id,
    'qty', qty,
    'satuan', satuan,
    'konversi', konversi,
    'harga_satuan', harga_satuan
  )), '[]'::jsonb)
  into v_items
  from toko.pesanan_pembelian_item
  where pesanan_id = v_po.id;

  if v_items = '[]'::jsonb then
    raise exception 'Pesanan belum punya barang';
  end if;

  v_id := toko.simpan_pembelian(jsonb_build_object(
    'supplier_id', v_po.supplier_id,
    'tanggal', current_date,
    'catatan', nullif(trim(concat_ws(' · ', 'PB ' || v_po.nomor_pb, nullif(v_po.catatan, ''))), ''),
    'dicatat_oleh', nullif(trim(coalesce(payload->>'dicatat_oleh', v_po.dicatat_oleh, v_po.diajukan_masuk_oleh)), ''),
    'dibayar', 0,
    'items', v_items
  ));

  select total into v_total from toko.pembelian where id = v_id;
  if v_po.cara_bayar = 'tempo' then
    update toko.pembelian set jatuh_tempo = v_po.jatuh_tempo where id = v_id;
  elsif v_po.cara_bayar in ('tunai', 'transfer') then
    perform toko.catat_pelunasan_banyak(jsonb_build_object(
      'jenis', 'hutang',
      'tanggal', coalesce(v_po.dibayar_pada, current_date),
      'akun_kas', coalesce(v_po.akun_kas, '1-1110'),
      'dicatat_oleh', nullif(trim(coalesce(payload->>'dicatat_oleh', v_po.dicatat_oleh, v_po.diajukan_masuk_oleh)), ''),
      'catatan', 'Bayar pesanan ' || v_po.nomor_pb,
      'baris', jsonb_build_array(jsonb_build_object('id', v_id, 'jumlah', v_total))
    ));
  end if;

  update toko.pesanan_pembelian
  set status = 'jadi_nota', pembelian_id = v_id, updated_at = now()
  where id = v_po.id;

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
  if coalesce(v_po.masuk_status, 'belum') <> 'diajukan' or v_po.status <> 'menunggu' then
    raise exception 'Masuk pembelian ini tidak menunggu persetujuan';
  end if;
  return toko.jadi_pembelian_dari_po(payload || jsonb_build_object(
    'peran', 'admin',
    'dicatat_oleh', coalesce(nullif(payload->>'disetujui_oleh', ''), nullif(payload->>'dicatat_oleh', ''), v_po.diajukan_masuk_oleh)
  ));
end;
$$;

create or replace function toko.kembalikan_masuk_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa mengembalikan';
  end if;
  update toko.pesanan_pembelian
  set masuk_status = 'belum',
      diajukan_masuk_oleh = null,
      updated_at = now()
  where id = v_id
    and status = 'menunggu'
    and pembelian_id is null
    and masuk_status = 'diajukan';
  if not found then
    raise exception 'Masuk pembelian ini tidak menunggu persetujuan';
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

grant execute on function toko.jadi_pembelian_dari_po(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_masuk_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_masuk_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.kembalikan_masuk_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.kembalikan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
