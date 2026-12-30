-- Owner's decisions of 30 Dec 2026:
-- 1. An NCF for an MRReg may cover several of its POs (ncf_po), and carry several reasons (ncf_problem_category).
-- 2. The reasons are a Bahasa list, each with its English name for the English print and the Excel workbook.
-- 3. A manual NCF for goods with no MRReg or PO: QC types the supplier (or picks it), the PO/SJ numbers and the items.
-- ncf.po_id and ncf.problem_category_id stay for rows written before 018 but are no longer written: read ncf_po and
-- ncf_problem_category (ncf_po_nos(), ncf_reasons()).

-- Several POs per NCF
create table ncf_po (
  ncf_id  bigint not null references ncf,
  po_id   bigint not null references purchase_order,
  primary key (ncf_id, po_id)
);
create index ncf_po_po_ix on ncf_po (po_id);
insert into ncf_po(ncf_id, po_id) select id, po_id from ncf where po_id is not null;

-- Several reasons per NCF, in Bahasa with an English name
alter table problem_category add column name_en text;
update problem_category set name = 'Rusak / cacat', name_en = 'Damaged / defective' where name = 'Damaged';
update problem_category set name = 'Dimensi tidak sesuai', name_en = 'Wrong dimension' where name = 'Dimension';
update problem_category set name = 'Warna / finishing tidak sesuai', name_en = 'Colour / finish not as specified' where name = 'Printing / finishing';
update problem_category set name = 'Salah barang / spesifikasi', name_en = 'Wrong item / specification' where name = 'Wrong item';
update problem_category set name = 'Jumlah kurang', name_en = 'Quantity short' where name = 'Quantity short';
update problem_category set name = 'Lainnya', name_en = 'Other' where name = 'Other';
insert into problem_category(name, name_en) values
  ('Rusak / cacat', 'Damaged / defective'),
  ('Dimensi tidak sesuai', 'Wrong dimension'),
  ('Warna / finishing tidak sesuai', 'Colour / finish not as specified'),
  ('Salah barang / spesifikasi', 'Wrong item / specification'),
  ('Jumlah kurang', 'Quantity short'),
  ('Kemasan rusak', 'Damaged packaging'),
  ('Lainnya', 'Other')
on conflict (name) do nothing;
update problem_category set name_en = name where name_en is null;
alter table problem_category alter column name_en set not null;

create table ncf_problem_category (
  ncf_id               bigint not null references ncf,
  problem_category_id  bigint not null references problem_category,
  primary key (ncf_id, problem_category_id)
);
insert into ncf_problem_category(ncf_id, problem_category_id) select id, problem_category_id from ncf where problem_category_id is not null;

-- Manual NCFs: no MRReg, PO numbers typed as text, suppliers that SAP may not have
alter table ncf add column source text not null default 'SAP' check (source in ('SAP', 'MANUAL'));
alter table ncf add column manual_po_no text;
alter table supplier alter column sap_vendor_code drop not null;
alter table supplier add column source text not null default 'SAP' check (source in ('SAP', 'MANUAL'));

-- Manual items: typed name, code and unit; quantity received and sample optional, defect quantity required
alter table ncf_item alter column item_id drop not null;
alter table ncf_item alter column qty_received drop not null;
alter table ncf_item alter column qty_sample drop not null;
alter table ncf_item add column item_code text;
alter table ncf_item add column item_name text;
alter table ncf_item add column uom text;
do $$
declare r record;
begin
  for r in select conname from pg_constraint where conrelid = 'ncf_item'::regclass and contype = 'c' loop
    execute format('alter table ncf_item drop constraint %I', r.conname);
  end loop;
end $$;
alter table ncf_item
  add constraint ncf_item_item_ck check (item_id is not null or item_name is not null),
  add constraint ncf_item_defect_ck check (qty_defect >= 1),
  add constraint ncf_item_sample_ck check (qty_sample is null or (qty_sample > 0 and qty_defect <= qty_sample)),
  add constraint ncf_item_received_ck check (qty_received is null or qty_received > 0),
  add constraint ncf_item_sample_received_ck check (qty_received is null or qty_sample is null or qty_sample <= qty_received),
  add constraint ncf_item_return_ck check (qty_return >= 0 and (qty_received is null or qty_return <= qty_received));

-- What the form prints as "No. PO" and "Kategori"
create function ncf_po_nos(p_ncf bigint) returns text language sql stable as $$
  select coalesce(
    (select string_agg(po.po_no, ', ' order by po.po_no) from ncf_po x join purchase_order po on po.id = x.po_id where x.ncf_id = p_ncf),
    (select manual_po_no from ncf where id = p_ncf));
$$;
create function ncf_reasons(p_ncf bigint, p_en boolean default false) returns text language sql stable as $$
  select string_agg(case when p_en then c.name_en else c.name end, '; ' order by c.id)
  from ncf_problem_category x join problem_category c on c.id = x.problem_category_id where x.ncf_id = p_ncf;
$$;
