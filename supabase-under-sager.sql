-- Under-sager: ny sag på samme adresse (genbesøg/ekstra billeder) knyttet til en eksisterende sag
alter table sager add column if not exists parent_sag_id uuid references sager(id) on delete set null;
create index if not exists sager_parent_sag_id_idx on sager(parent_sag_id);
