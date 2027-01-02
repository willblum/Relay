-- Quarantine pre-account data until the configured owner verifies their email.
do $$
begin
 if to_regnamespace('relay_private') is not null and to_regnamespace('relay_legacy') is null then
   alter schema relay_private rename to relay_legacy;
 end if;
end $$;

create schema relay_accounts;
revoke all on schema relay_accounts from public, anon;
grant usage on schema relay_accounts to authenticated;

create table relay_accounts.drafts(
 id uuid not null, updated timestamptz default now(), data text not null,
 owner_id uuid default auth.uid() references auth.users on delete cascade,
 primary key(owner_id,id));
create table relay_accounts.runs(
 id text not null, started bigint not null, data text not null,
 owner_id uuid default auth.uid() references auth.users on delete cascade,
 primary key(owner_id,id));
create table relay_accounts.memory(
 workflow uuid, agent text, notes text[],
 owner_id uuid default auth.uid() references auth.users on delete cascade,
 primary key(owner_id,workflow,agent));
create table relay_accounts.documents(
 id uuid, workflow uuid not null,name text not null,created timestamptz default now(),
 owner_id uuid default auth.uid() references auth.users on delete cascade,
 primary key(owner_id,id));
create table relay_accounts.passages(
 doc uuid,num int,page int,body text,embedding real[],
 owner_id uuid default auth.uid(),
 primary key(owner_id,doc,num),
 foreign key(owner_id,doc) references relay_accounts.documents(owner_id,id) on delete cascade);
create index documents_by_workflow on relay_accounts.documents(owner_id,workflow);
create index runs_by_start on relay_accounts.runs(owner_id,started desc);

do $$
declare t text;
begin
 foreach t in array array['drafts','runs','memory','documents','passages'] loop
    execute format('alter table relay_accounts.%I enable row level security',t);
    execute format('grant select,insert,update,delete on relay_accounts.%I to authenticated',t);
    execute format('create policy own_rows on relay_accounts.%I for all to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))',t);
 end loop;
end $$;

-- Only the server's migration connection can mark a completed import.
create table relay_accounts.imports(source text primary key, imported_at timestamptz default now());
alter table relay_accounts.imports enable row level security;
revoke all on relay_accounts.imports from public, anon, authenticated;
