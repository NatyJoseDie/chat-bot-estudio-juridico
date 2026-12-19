alter table public.conversaciones
  add column if not exists current_state text not null default 'MENU';

alter table public.conversaciones
  add column if not exists temp_data jsonb not null default '{}'::jsonb;
