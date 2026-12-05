-- CP (contact person) dan pastikan keterangan ada di supplier.
alter table toko.supplier add column if not exists cp text;
alter table toko.supplier add column if not exists keterangan text;
