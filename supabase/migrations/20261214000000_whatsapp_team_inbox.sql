create table if not exists public.whatsapp_canales (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  phone_number_id text unique not null,
  waba_id text,
  verify_token text not null,
  access_token text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table public.whatsapp_canales enable row level security;

create index if not exists conversaciones_empresa_last_message_idx
  on public.conversaciones (empresa_id, last_message_at desc);
create index if not exists mensajes_empresa_conversation_timestamp_idx
  on public.mensajes (empresa_id, conversation_id, timestamp asc);
create index if not exists contactos_empresa_phone_idx
  on public.contactos (empresa_id, phone_number);

create or replace function public.get_my_empresa_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select empresa_id
  from public.miembros_equipo
  where auth_user_id = auth.uid()
  limit 1
$$;

grant execute on function public.get_my_empresa_id() to authenticated;

do $$
declare
  table_name text;
  policy_name text;
begin
  foreach table_name in array array[
    'empresas','miembros_equipo','invitaciones_equipo','contactos','conversaciones',
    'mensajes','notas_internas','registro_actividad','respuestas_rapidas',
    'configuracion_empresa','notificaciones'
  ] loop
    for policy_name in
      select pol.polname
      from pg_policy pol
      join pg_class cls on cls.oid = pol.polrelid
      join pg_namespace ns on ns.oid = cls.relnamespace
      where ns.nspname = 'public' and cls.relname = table_name
    loop
      execute format('drop policy %I on public.%I', policy_name, table_name);
    end loop;
  end loop;
end $$;

create policy empresas_select on public.empresas
  for select to authenticated
  using (id = public.get_my_empresa_id());
create policy empresas_insert on public.empresas
  for insert to authenticated
  with check (auth.uid() is not null and public.get_my_empresa_id() is null);
create policy empresas_update on public.empresas
  for update to authenticated
  using (id = public.get_my_empresa_id())
  with check (id = public.get_my_empresa_id());
create policy empresas_delete on public.empresas
  for delete to authenticated
  using (id = public.get_my_empresa_id());

create policy miembros_select on public.miembros_equipo
  for select to authenticated
  using (empresa_id = public.get_my_empresa_id());
create policy miembros_insert on public.miembros_equipo
  for insert to authenticated
  with check (auth.uid() is not null and auth_user_id = auth.uid());
create policy miembros_update on public.miembros_equipo
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy miembros_delete on public.miembros_equipo
  for delete to authenticated
  using (empresa_id = public.get_my_empresa_id());

create policy invitaciones_select on public.invitaciones_equipo
  for select to authenticated
  using (
    empresa_id = public.get_my_empresa_id()
    or (
      lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and status = 'Pendiente'
    )
  );
create policy invitaciones_insert on public.invitaciones_equipo
  for insert to authenticated
  with check (empresa_id = public.get_my_empresa_id());
create policy invitaciones_delete on public.invitaciones_equipo
  for delete to authenticated
  using (
    empresa_id = public.get_my_empresa_id()
    or (
      lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
      and status = 'Pendiente'
    )
  );
create policy invitaciones_update on public.invitaciones_equipo
  for update to authenticated
  using (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    and status = 'Pendiente'
  )
  with check (
    lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );

create policy contactos_select on public.contactos
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy contactos_insert on public.contactos
  for insert to authenticated with check (empresa_id = public.get_my_empresa_id());
create policy contactos_update on public.contactos
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy contactos_delete on public.contactos
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy conversaciones_select on public.conversaciones
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy conversaciones_insert on public.conversaciones
  for insert to authenticated with check (empresa_id = public.get_my_empresa_id());
create policy conversaciones_update on public.conversaciones
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy conversaciones_delete on public.conversaciones
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy mensajes_select on public.mensajes
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy mensajes_insert on public.mensajes
  for insert to authenticated with check (empresa_id = public.get_my_empresa_id());
create policy mensajes_update on public.mensajes
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy mensajes_delete on public.mensajes
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy notas_select on public.notas_internas
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy notas_insert on public.notas_internas
  for insert to authenticated with check (empresa_id = public.get_my_empresa_id());
create policy notas_update on public.notas_internas
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy notas_delete on public.notas_internas
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy actividad_select on public.registro_actividad
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy actividad_insert on public.registro_actividad
  for insert to authenticated with check (empresa_id = public.get_my_empresa_id());
create policy actividad_update on public.registro_actividad
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy actividad_delete on public.registro_actividad
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy respuestas_select on public.respuestas_rapidas
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy respuestas_insert on public.respuestas_rapidas
  for insert to authenticated
  with check (
    auth.uid() is not null
    and (
      public.get_my_empresa_id() is null
      or empresa_id = public.get_my_empresa_id()
    )
  );
create policy respuestas_update on public.respuestas_rapidas
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy respuestas_delete on public.respuestas_rapidas
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy configuracion_select on public.configuracion_empresa
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy configuracion_insert on public.configuracion_empresa
  for insert to authenticated
  with check (
    auth.uid() is not null
    and (
      public.get_my_empresa_id() is null
      or empresa_id = public.get_my_empresa_id()
    )
  );
create policy configuracion_update on public.configuracion_empresa
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy configuracion_delete on public.configuracion_empresa
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());

create policy notificaciones_select on public.notificaciones
  for select to authenticated using (empresa_id = public.get_my_empresa_id());
create policy notificaciones_insert on public.notificaciones
  for insert to authenticated with check (empresa_id = public.get_my_empresa_id());
create policy notificaciones_update on public.notificaciones
  for update to authenticated
  using (empresa_id = public.get_my_empresa_id())
  with check (empresa_id = public.get_my_empresa_id());
create policy notificaciones_delete on public.notificaciones
  for delete to authenticated using (empresa_id = public.get_my_empresa_id());
