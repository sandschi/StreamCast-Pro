-- 0010: karafun_state.link_state - what the relay is doing for this party.
--
--   idle        relay is not serving this party (default, also written on teardown)
--   connecting  an attempt (or a short backoff between attempts) is in progress
--   live        connected and receiving queue/status events from KaraFun
--   gave_up     the relay stopped trying after a few failed attempts and will not
--               contact KaraFun again until the broadcaster clicks "Reconnect"
--               (karafun_commands action 'reconnect') or changes the party ID /
--               re-enables KaraFun.
--
-- Additive and safe to re-run. Apply this BEFORE deploying a relay build that
-- writes the column (the relay falls back to writing without it if the column
-- is missing, but then the dashboard cannot show the paused state).
-- The existing anon/authenticated SELECT grant on karafun_state covers the new
-- column; writes stay service_role only.

alter table public.karafun_state
  add column if not exists link_state text not null default 'idle';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'karafun_state_link_state_check'
      and conrelid = 'public.karafun_state'::regclass
  ) then
    alter table public.karafun_state
      add constraint karafun_state_link_state_check
      check (link_state in ('idle', 'connecting', 'live', 'gave_up'));
  end if;
end $$;
