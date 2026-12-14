-- =========================================================================
-- OdontOS · esquema de la base (copia fiel de producción al 14/12/2026)
-- Referencia de la estructura actual. Sirve para armar una base nueva igual a la de producción si algún día se separa staging.
-- Se aplica sobre un proyecto Supabase vacío. NO correr en producción.
-- Cada cambio de estructura que se aplique en producción se anota acá.
-- =========================================================================

-- Tablas viejas (v3): la app ya no las usa, pero existen en producción.
create table if not exists public.clinic_workspaces (
  user_id uuid primary key references auth.users(id) on delete cascade,
  clinic_name text not null,
  state_json jsonb not null,
  updated_at timestamptz default now()
);
create table if not exists public.clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null, phone text, plan text default 'trial',
  ai_credits_used integer default 0, created_at timestamptz default now()
);
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  full_name text not null, role text default 'dentist', specialty text,
  commission_pct numeric default 100, created_at timestamptz default now()
);
create table if not exists public.patients (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  full_name text not null, dni text, phone text, insurance_name text, insurance_number text,
  medical_alerts text[], odontogram_state jsonb default '{}'::jsonb, created_at timestamptz default now()
);
create table if not exists public.treatments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  dentist_id uuid references public.profiles(id),
  tooth_number integer, faces text[], code text, description text not null,
  status text default 'planned', price numeric default 0, lab_cost numeric default 0,
  created_at timestamptz default now()
);
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.clinics(id) on delete cascade,
  patient_id uuid not null references public.patients(id) on delete cascade,
  dentist_id uuid references public.profiles(id),
  chair_name text default 'Sillón 1', starts_at timestamptz not null, ends_at timestamptz not null,
  status text default 'pending', notes text, created_at timestamptz default now()
);
alter table public.clinic_workspaces enable row level security;
alter table public.clinics enable row level security;
alter table public.profiles enable row level security;
alter table public.patients enable row level security;
alter table public.treatments enable row level security;
alter table public.appointments enable row level security;
create policy "Cada odontologo solo ve y edita su consultori" on public.clinic_workspaces
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Aislamiento por consultorio en pacientes" on public.patients
  for all using (clinic_id = (select profiles.clinic_id from public.profiles where profiles.id = auth.uid()));
create policy "Aislamiento por consultorio en tratamientos" on public.treatments
  for all using (clinic_id = (select profiles.clinic_id from public.profiles where profiles.id = auth.uid()));
create policy "Aislamiento por consultorio en turnos" on public.appointments
  for all using (clinic_id = (select profiles.clinic_id from public.profiles where profiles.id = auth.uid()));

-- v4: clínicas con varios usuarios y guardado por ítem
create table if not exists public.odt_clinics (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists public.odt_members (
  clinic_id uuid not null references public.odt_clinics(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null,
  role text not null check (role = any (array['director','profesional','secretaria'])),
  display_name text,
  created_at timestamptz not null default now(),
  primary key (clinic_id, user_id)
);
create index if not exists odt_members_user_idx on public.odt_members(user_id);
create table if not exists public.odt_invites (
  id uuid primary key default gen_random_uuid(),
  clinic_id uuid not null references public.odt_clinics(id) on delete cascade,
  email text not null,
  role text not null check (role = any (array['director','profesional','secretaria'])),
  display_name text, code text not null,
  invited_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null,
  unique (clinic_id, email)
);
create sequence if not exists public.odt_items_rev_seq;
create table if not exists public.odt_items (
  clinic_id uuid not null references public.odt_clinics(id) on delete cascade,
  kind text not null, item_id text not null, data jsonb,
  version integer not null default 1, deleted boolean not null default false,
  rev bigint not null default nextval('public.odt_items_rev_seq'),
  updated_at timestamptz not null default now(), updated_by uuid,
  primary key (clinic_id, kind, item_id)
);
alter sequence public.odt_items_rev_seq owned by public.odt_items.rev;
create index if not exists odt_items_rev_idx on public.odt_items(clinic_id, rev);

create or replace function public.odt_my_role(p_clinic uuid) returns text
language sql stable security definer set search_path to 'public' as $$
  select role from public.odt_members where clinic_id = p_clinic and user_id = auth.uid()
$$;

alter table public.odt_clinics enable row level security;
alter table public.odt_members enable row level security;
alter table public.odt_invites enable row level security;
alter table public.odt_items enable row level security;
create policy "miembros ven su clinica" on public.odt_clinics for select to authenticated using (public.odt_my_role(id) is not null);
create policy "miembros ven el equipo" on public.odt_members for select to authenticated using (public.odt_my_role(clinic_id) is not null);
create policy "direccion ve invitaciones" on public.odt_invites for select to authenticated using (public.odt_my_role(clinic_id) = 'director');
create policy "miembros leen datos" on public.odt_items for select to authenticated using (public.odt_my_role(clinic_id) is not null);

create or replace function public.odt_my_clinics()
returns table(clinic_id uuid, name text, role text, display_name text)
language sql stable security definer set search_path to 'public' as $$
  select c.id, c.name, m.role, m.display_name
  from public.odt_members m join public.odt_clinics c on c.id = m.clinic_id
  where m.user_id = auth.uid()
  order by c.created_at
$$;

create or replace function public.odt_create_clinic(p_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_id uuid; v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then raise exception 'Sesión no válida'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Falta el nombre de la clínica'; end if;
  insert into public.odt_clinics(name, created_by) values (trim(p_name), auth.uid()) returning id into v_id;
  insert into public.odt_members(clinic_id, user_id, email, role, display_name)
    values (v_id, auth.uid(), v_email, 'director', p_display_name);
  return v_id;
end $$;

create or replace function public.odt_rename_clinic(p_clinic uuid, p_name text) returns void
language plpgsql security definer set search_path to 'public' as $$
begin
  if public.odt_my_role(p_clinic) is distinct from 'director' then raise exception 'Solo Dirección puede hacer esto'; end if;
  update public.odt_clinics set name = trim(p_name) where id = p_clinic and coalesce(trim(p_name), '') <> '';
end $$;

create or replace function public.odt_invite(p_clinic uuid, p_email text, p_role text, p_display_name text) returns text
language plpgsql security definer set search_path to 'public' as $$
declare v_code text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
begin
  if public.odt_my_role(p_clinic) is distinct from 'director' then raise exception 'Solo Dirección puede invitar'; end if;
  if p_role not in ('director','profesional','secretaria') then raise exception 'Rol no válido'; end if;
  if coalesce(trim(p_email), '') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Email no válido'; end if;
  insert into public.odt_invites(clinic_id, email, role, display_name, code, invited_by)
    values (p_clinic, lower(trim(p_email)), p_role, p_display_name, v_code, auth.uid())
  on conflict (clinic_id, email) do update
    set role = excluded.role, display_name = excluded.display_name, code = excluded.code,
        invited_by = excluded.invited_by, created_at = now(), accepted_at = null, accepted_by = null;
  return v_code;
end $$;

create or replace function public.odt_accept_invite(p_code text) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare v_inv public.odt_invites; v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null then raise exception 'Sesión no válida'; end if;
  select * into v_inv from public.odt_invites
    where code = upper(trim(p_code)) and accepted_at is null limit 1;
  if not found then raise exception 'El código no es válido o ya se usó'; end if;
  if v_inv.email <> v_email then raise exception 'Este código es para otro email. Ingresá con el email que te invitaron.'; end if;
  insert into public.odt_members(clinic_id, user_id, email, role, display_name)
    values (v_inv.clinic_id, auth.uid(), v_email, v_inv.role, v_inv.display_name)
  on conflict (clinic_id, user_id) do update set role = excluded.role, display_name = coalesce(excluded.display_name, public.odt_members.display_name);
  update public.odt_invites set accepted_at = now(), accepted_by = auth.uid() where id = v_inv.id;
  return v_inv.clinic_id;
end $$;

create or replace function public.odt_revoke_invite(p_invite uuid) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_clinic uuid;
begin
  select clinic_id into v_clinic from public.odt_invites where id = p_invite;
  if public.odt_my_role(v_clinic) is distinct from 'director' then raise exception 'Solo Dirección puede hacer esto'; end if;
  delete from public.odt_invites where id = p_invite;
end $$;

create or replace function public.odt_update_member(p_clinic uuid, p_user uuid, p_role text, p_remove boolean) returns void
language plpgsql security definer set search_path to 'public' as $$
declare v_directors int;
begin
  if public.odt_my_role(p_clinic) is distinct from 'director' then raise exception 'Solo Dirección puede hacer esto'; end if;
  select count(*) into v_directors from public.odt_members where clinic_id = p_clinic and role = 'director';
  if (p_remove or p_role <> 'director')
     and exists (select 1 from public.odt_members where clinic_id = p_clinic and user_id = p_user and role = 'director')
     and v_directors <= 1 then
    raise exception 'La clínica tiene que quedar con al menos una persona de Dirección';
  end if;
  if p_remove then
    delete from public.odt_members where clinic_id = p_clinic and user_id = p_user;
  else
    if p_role not in ('director','profesional','secretaria') then raise exception 'Rol no válido'; end if;
    update public.odt_members set role = p_role where clinic_id = p_clinic and user_id = p_user;
  end if;
end $$;

create or replace function public.odt_save_items(p_clinic uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare
  it jsonb; v_cur public.odt_items; v_base int; v_kind text; v_id text;
  v_saved jsonb := '[]'::jsonb; v_conflicts jsonb := '[]'::jsonb; v_row public.odt_items;
begin
  if public.odt_my_role(p_clinic) is null then raise exception 'No tenés acceso a esta clínica'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_kind := it ->> 'kind'; v_id := it ->> 'item_id'; v_base := coalesce((it ->> 'base_version')::int, 0);
    if v_kind is null or v_id is null then continue; end if;
    select * into v_cur from public.odt_items where clinic_id = p_clinic and kind = v_kind and item_id = v_id for update;
    if not found then
      insert into public.odt_items(clinic_id, kind, item_id, data, deleted, version, updated_by)
        values (p_clinic, v_kind, v_id, it -> 'data', coalesce((it ->> 'deleted')::boolean, false), 1, auth.uid())
        returning * into v_row;
      v_saved := v_saved || jsonb_build_object('kind', v_kind, 'item_id', v_id, 'version', v_row.version, 'rev', v_row.rev);
    elsif v_cur.version <> v_base then
      v_conflicts := v_conflicts || jsonb_build_object('kind', v_kind, 'item_id', v_id, 'data', v_cur.data,
        'deleted', v_cur.deleted, 'version', v_cur.version, 'rev', v_cur.rev);
    else
      update public.odt_items set data = it -> 'data', deleted = coalesce((it ->> 'deleted')::boolean, false),
        version = v_cur.version + 1, rev = nextval('public.odt_items_rev_seq'), updated_at = now(), updated_by = auth.uid()
        where clinic_id = p_clinic and kind = v_kind and item_id = v_id
        returning * into v_row;
      v_saved := v_saved || jsonb_build_object('kind', v_kind, 'item_id', v_id, 'version', v_row.version, 'rev', v_row.rev);
    end if;
  end loop;
  return jsonb_build_object('saved', v_saved, 'conflicts', v_conflicts);
end $$;

-- Las funciones solo las llaman usuarios con sesión
do $$ declare f text; begin
  foreach f in array array['odt_my_role(uuid)','odt_my_clinics()','odt_create_clinic(text,text)','odt_rename_clinic(uuid,text)',
    'odt_invite(uuid,text,text,text)','odt_accept_invite(text)','odt_revoke_invite(uuid)',
    'odt_update_member(uuid,uuid,text,boolean)','odt_save_items(uuid,jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
