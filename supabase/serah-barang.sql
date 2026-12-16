-- Status penyerahan barang pada nota penjualan.
-- belum: barang masih di toko. diterima: sudah diambil atau sudah dikirim.
-- Nota kasir yang sudah ada ditandai sudah diambil.
-- Nota Bekon 30 hari terakhir dimulai dari belum, cara mengikuti Bekon Pro.
-- Nota Bekon yang lebih lama tetap belum dicatat sampai ditandai manual.
-- Aman dijalankan ulang.

alter table toko.penjualan add column if not exists cara_serah text;
alter table toko.penjualan add column if not exists status_serah text;
alter table toko.penjualan add column if not exists serah_pada timestamptz;
alter table toko.penjualan add column if not exists serah_oleh text;

alter table toko.penjualan drop constraint if exists penjualan_cara_serah_cek;
alter table toko.penjualan
  add constraint penjualan_cara_serah_cek
  check (cara_serah is null or cara_serah in ('diambil', 'dikirim'));

alter table toko.penjualan drop constraint if exists penjualan_status_serah_cek;
alter table toko.penjualan
  add constraint penjualan_status_serah_cek
  check (status_serah is null or status_serah in ('belum', 'dikirim', 'diterima'));

create index if not exists penjualan_status_serah_idx on toko.penjualan (status_serah);

create or replace function toko.isi_status_serah()
returns trigger
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_cara text;
begin
  if new.status_serah is not null then
    return new;
  end if;
  if new.bekon_po_id is not null then
    select case r.delivery_mode
             when 'delivery' then 'dikirim'
             when 'pickup' then 'diambil'
           end
      into v_cara
    from public.material_purchase_orders o
    left join public.material_requests r on r.id = o.material_request_id
    where o.id = new.bekon_po_id;
    new.cara_serah := coalesce(new.cara_serah, v_cara);
  end if;
  new.status_serah := 'belum';
  return new;
end;
$$;

drop trigger if exists penjualan_isi_status_serah on toko.penjualan;
create trigger penjualan_isi_status_serah
before insert on toko.penjualan
for each row
execute function toko.isi_status_serah();

create or replace function toko.tandai_serah_barang(payload jsonb)
returns void
language plpgsql
security definer
set search_path = toko, public
as $$
declare
  v_id uuid := nullif(payload->>'penjualan_id', '')::uuid;
  v_aksi text := coalesce(payload->>'aksi', '');
  v_cara text := nullif(payload->>'cara', '');
  v_oleh text := nullif(payload->>'dicatat_oleh', '');
  v_row toko.penjualan%rowtype;
begin
  if v_id is null then
    raise exception 'Nota tidak ditemukan';
  end if;
  if v_cara is not null and v_cara not in ('diambil', 'dikirim') then
    raise exception 'Cara serah tidak dikenal';
  end if;
  select * into v_row from toko.penjualan where id = v_id for update;
  if not found then
    raise exception 'Nota tidak ditemukan';
  end if;

  if v_aksi = 'diambil' then
    update toko.penjualan
    set cara_serah = 'diambil',
        status_serah = 'diterima',
        serah_pada = now(),
        serah_oleh = v_oleh
    where id = v_id;
  elsif v_aksi = 'dikirim' or v_aksi = 'diterima' or v_aksi = 'sudah' then
    update toko.penjualan
    set cara_serah = coalesce(v_cara, cara_serah),
        status_serah = 'diterima',
        serah_pada = now(),
        serah_oleh = v_oleh
    where id = v_id;
  elsif v_aksi = 'batal' then
    update toko.penjualan
    set status_serah = 'belum',
        serah_pada = null,
        serah_oleh = null
    where id = v_id;
  elsif v_aksi = 'masih' then
    update toko.penjualan
    set cara_serah = coalesce(v_cara, cara_serah),
        status_serah = 'belum',
        serah_pada = null,
        serah_oleh = null
    where id = v_id;
  else
    raise exception 'Tanda serah tidak dikenal';
  end if;
end;
$$;

grant execute on function toko.tandai_serah_barang(jsonb) to anon, authenticated, service_role;

update toko.penjualan
set cara_serah = 'diambil',
    status_serah = 'diterima',
    serah_pada = coalesce(serah_pada, created_at)
where status_serah is null
  and bekon_po_id is null
  and (nomor_nota like '%/KSR/%' or nomor_nota like 'KSR-%');

update toko.penjualan j
set cara_serah = sub.cara,
    status_serah = 'belum'
from (
  select o.id as po_id,
    case r.delivery_mode
      when 'delivery' then 'dikirim'
      when 'pickup' then 'diambil'
      else null
    end as cara
  from public.material_purchase_orders o
  left join public.material_requests r on r.id = o.material_request_id
) sub
where j.bekon_po_id = sub.po_id
  and j.status_serah is null
  and j.tanggal >= (current_date - 30);

update toko.penjualan
set status_serah = 'belum'
where bekon_po_id is not null
  and status_serah is null
  and tanggal >= (current_date - 30);

update toko.penjualan
set status_serah = 'diterima'
where status_serah = 'dikirim';
