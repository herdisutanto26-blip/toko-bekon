-- Cara bayar pesanan pembelian.
-- Tunai atau transfer masuk pembelian setelah nota, bukti bayar, dan foto penerimaan lengkap.
-- Hutang masuk pembelian setelah nota atau faktur dan foto penerimaan lengkap.
-- Jalankan sekali di SQL Editor proyek Supabase bekon-pro. Aman dijalankan ulang.

alter table toko.pesanan_pembelian add column if not exists cara_bayar text;
alter table toko.pesanan_pembelian add column if not exists jatuh_tempo date;
alter table toko.pesanan_pembelian add column if not exists akun_kas text;
alter table toko.pesanan_pembelian add column if not exists bayar_status text not null default 'belum';
alter table toko.pesanan_pembelian add column if not exists dibayar_pada date;
alter table toko.pesanan_pembelian add column if not exists diajukan_bayar_oleh text;
alter table toko.pesanan_pembelian add column if not exists disetujui_bayar_oleh text;
alter table toko.pesanan_pembelian add column if not exists alasan_kembali text;

alter table toko.pesanan_pembelian drop constraint if exists pesanan_pembelian_cara_bayar_cek;
alter table toko.pesanan_pembelian add constraint pesanan_pembelian_cara_bayar_cek
  check (cara_bayar is null or cara_bayar in ('tunai', 'transfer', 'tempo'));

alter table toko.pesanan_pembelian drop constraint if exists pesanan_pembelian_bayar_status_cek;
alter table toko.pesanan_pembelian add constraint pesanan_pembelian_bayar_status_cek
  check (bayar_status in ('belum', 'diajukan', 'lunas'));

alter table toko.lampiran_pb add column if not exists jenis text not null default 'stok';
alter table toko.lampiran_pb drop constraint if exists lampiran_pb_jenis_cek;
alter table toko.lampiran_pb add constraint lampiran_pb_jenis_cek
  check (jenis in ('stok', 'nota', 'terima', 'bayar'));

create or replace function toko.simpan_foto_pb(p_pesanan uuid, p_minta uuid, p_produk uuid, p_foto jsonb)
returns void
language plpgsql
as $$
declare
  v_foto jsonb;
  v_isi text;
  v_bytes int;
begin
  if p_produk is null then
    raise exception 'Foto harus mengikuti barangnya';
  end if;
  if p_foto is null or jsonb_typeof(p_foto) <> 'array' or jsonb_array_length(p_foto) < 1 or jsonb_array_length(p_foto) > 3 then
    raise exception 'Lampirkan 1 sampai 3 foto bukti untuk barang ini';
  end if;
  delete from toko.lampiran_pb
  where pesanan_id = p_pesanan and produk_id = p_produk and jenis = 'stok';
  for v_foto in select value from jsonb_array_elements(p_foto)
  loop
    v_isi := v_foto->>'isi';
    if coalesce(split_part(v_isi, ',', 2), '') = '' then
      raise exception 'Foto bukti tidak valid';
    end if;
    v_bytes := octet_length(decode(split_part(v_isi, ',', 2), 'base64'));
    if v_bytes > 102400 then
      raise exception 'Setiap foto maksimal 100 KB';
    end if;
    insert into toko.lampiran_pb (pesanan_id, permintaan_id, produk_id, nama, isi, jenis)
    values (p_pesanan, p_minta, p_produk, nullif(v_foto->>'nama', ''), v_isi, 'stok');
  end loop;
end;
$$;

create or replace function toko.simpan_pesanan_pembelian(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
  v_item jsonb;
  v_produk toko.produk%rowtype;
  v_qty numeric;
  v_konv numeric;
  v_harga numeric;
  v_stok_fisik numeric;
  v_total numeric := 0;
  v_status text;
  v_persetujuan text;
  v_bayar text;
  v_supplier uuid := nullif(payload->>'supplier_id', '')::uuid;
  v_cara text := nullif(payload->>'cara_bayar', '');
  v_tempo date := nullif(payload->>'jatuh_tempo', '')::date;
  v_kas text := nullif(payload->>'akun_kas', '');
begin
  if v_supplier is null then
    raise exception 'Supplier wajib diisi';
  end if;
  if payload->'items' is null or jsonb_array_length(payload->'items') = 0 then
    raise exception 'Pesanan belum punya barang';
  end if;
  if payload ? 'cara_bayar' then
    if v_cara is not null and v_cara not in ('tunai', 'transfer', 'tempo') then
      raise exception 'Cara bayar tidak dikenal';
    end if;
    if v_cara = 'transfer' and v_kas is null then
      raise exception 'Pilih rekening transfer';
    end if;
    if v_cara = 'transfer' and v_kas not in ('1-1120', '1-1130') then
      raise exception 'Rekening transfer tidak dikenal';
    end if;
    if v_cara = 'tunai' then
      v_kas := '1-1110';
      v_tempo := null;
    elsif v_cara is distinct from 'transfer' then
      v_kas := null;
      if v_cara is distinct from 'tempo' then
        v_tempo := null;
      end if;
    else
      v_tempo := null;
    end if;
  end if;

  if v_id is null then
    insert into toko.pesanan_pembelian (
      nomor_pb, tanggal, supplier_id, catatan, dicatat_oleh, status, persetujuan,
      cara_bayar, jatuh_tempo, akun_kas, bayar_status
    )
    values (
      toko.nomor_baru('PB'),
      coalesce((payload->>'tanggal')::date, current_date),
      v_supplier,
      nullif(payload->>'catatan', ''),
      nullif(payload->>'dicatat_oleh', ''),
      'menunggu',
      'belum',
      case when payload ? 'cara_bayar' then v_cara else null end,
      case when payload ? 'cara_bayar' then v_tempo else null end,
      case when payload ? 'cara_bayar' then v_kas else null end,
      'belum'
    )
    returning id into v_id;
  else
    select status, persetujuan, bayar_status into v_status, v_persetujuan, v_bayar
    from toko.pesanan_pembelian where id = v_id for update;
    if not found then
      raise exception 'Pesanan tidak ditemukan';
    end if;
    if v_status <> 'menunggu' then
      raise exception 'Pesanan ini sudah tidak bisa diubah';
    end if;
    if v_persetujuan <> 'belum' and coalesce(payload->>'peran', '') <> 'admin' then
      raise exception 'Pesanan yang sudah diajukan tidak bisa diubah';
    end if;
    update toko.pesanan_pembelian
    set tanggal = coalesce((payload->>'tanggal')::date, tanggal),
        supplier_id = v_supplier,
        catatan = nullif(payload->>'catatan', ''),
        dicatat_oleh = coalesce(nullif(payload->>'dicatat_oleh', ''), dicatat_oleh),
        cara_bayar = case when payload ? 'cara_bayar' and coalesce(v_bayar, 'belum') = 'belum' then v_cara else cara_bayar end,
        jatuh_tempo = case when payload ? 'cara_bayar' and coalesce(v_bayar, 'belum') = 'belum' then v_tempo else jatuh_tempo end,
        akun_kas = case when payload ? 'cara_bayar' and coalesce(v_bayar, 'belum') = 'belum' then v_kas else akun_kas end,
        updated_at = now()
    where id = v_id;
    delete from toko.pesanan_pembelian_item where pesanan_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(payload->'items')
  loop
    v_qty := (v_item->>'qty')::numeric;
    v_konv := coalesce(nullif(v_item->>'konversi', '')::numeric, 1);
    if v_qty is null or v_qty <= 0 then
      raise exception 'Jumlah barang harus lebih dari nol';
    end if;
    if v_konv <= 0 then
      raise exception 'Konversi satuan tidak valid';
    end if;
    v_stok_fisik := nullif(v_item->>'stok_fisik', '')::numeric;
    if v_stok_fisik is not null and v_stok_fisik < 0 then
      raise exception 'Stok fisik tidak boleh minus';
    end if;
    select * into v_produk from toko.produk where id = (v_item->>'produk_id')::uuid;
    if not found then
      raise exception 'Produk tidak ditemukan';
    end if;
    v_harga := coalesce(nullif(v_item->>'harga_satuan', '')::numeric, v_produk.harga_beli);
    insert into toko.pesanan_pembelian_item (
      pesanan_id, produk_id, qty, satuan, konversi, harga_satuan, subtotal, stok_program, stok_fisik
    )
    values (
      v_id,
      v_produk.id,
      v_qty,
      nullif(v_item->>'satuan', ''),
      v_konv,
      v_harga,
      round(v_qty * v_harga, 2),
      round(v_produk.stok / v_konv, 2),
      v_stok_fisik
    );
    v_total := v_total + round(v_qty * v_harga, 2);
  end loop;

  update toko.pesanan_pembelian set total = v_total, updated_at = now() where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.ajukan_bayar_pb(payload jsonb)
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
  if v_po.status <> 'menunggu' or v_po.persetujuan <> 'disetujui' then
    raise exception 'Pembayaran diajukan setelah pesanan disetujui';
  end if;
  if v_po.cara_bayar not in ('tunai', 'transfer') then
    raise exception 'Hutang tidak diajukan bayar di depan';
  end if;
  if v_po.bayar_status = 'lunas' then
    return v_id;
  end if;
  if v_po.bayar_status <> 'belum' then
    raise exception 'Pembayaran ini sudah diajukan';
  end if;
  if not exists (
    select 1 from toko.lampiran_pb
    where pesanan_id = v_id and jenis = 'nota'
  ) then
    raise exception 'Lampirkan nota supplier sebelum ajukan bayar';
  end if;
  update toko.pesanan_pembelian
  set bayar_status = 'diajukan',
      diajukan_bayar_oleh = nullif(payload->>'diajukan_oleh', ''),
      updated_at = now()
  where id = v_id;
  return v_id;
end;
$$;

create or replace function toko.setujui_bayar_pb(payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'id', '')::uuid;
begin
  if coalesce(payload->>'peran', '') <> 'admin' then
    raise exception 'Hanya kepala toko yang bisa menyetujui pembayaran';
  end if;
  update toko.pesanan_pembelian
  set bayar_status = 'lunas',
      dibayar_pada = current_date,
      disetujui_bayar_oleh = nullif(payload->>'disetujui_oleh', ''),
      updated_at = now()
  where id = v_id and status = 'menunggu' and bayar_status = 'diajukan';
  if not found then
    raise exception 'Pembayaran ini tidak menunggu persetujuan';
  end if;
  return v_id;
end;
$$;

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
    'dicatat_oleh', nullif(trim(coalesce(payload->>'dicatat_oleh', v_po.dicatat_oleh)), ''),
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
      'dicatat_oleh', nullif(trim(coalesce(payload->>'dicatat_oleh', v_po.dicatat_oleh)), ''),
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

grant execute on function toko.kembalikan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_pesanan_pembelian(jsonb) to anon, authenticated, service_role;
grant execute on function toko.ajukan_bayar_pb(jsonb) to anon, authenticated, service_role;
grant execute on function toko.setujui_bayar_pb(jsonb) to anon, authenticated, service_role;

create or replace function toko.cek_ukuran_lampiran_pb()
returns trigger
language plpgsql
as $$
declare
  v_isi text := coalesce(split_part(new.isi, ',', 2), '');
begin
  if v_isi = '' or octet_length(decode(v_isi, 'base64')) > 102400 then
    raise exception 'Setiap foto maksimal 100 KB';
  end if;
  return new;
end;
$$;

drop trigger if exists lampiran_pb_ukuran on toko.lampiran_pb;
create trigger lampiran_pb_ukuran
before insert or update on toko.lampiran_pb
for each row execute function toko.cek_ukuran_lampiran_pb();

notify pgrst, 'reload schema';
