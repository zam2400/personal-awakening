-- The Awakening: tables, row level security and catalogs
create type attr as enum ('VIG','INT','CRA','RES','STW');

create table rule_versions(version int primary key, config jsonb not null, created_at timestamptz not null default now());
insert into rule_versions values (1, '{
 "session_vig":10,"set_vig":1,"planned_res":5,"cardio_min":20,"cardio_vig":5,"cardio_per10":1,"cardio_extra_cap":6,
 "training_daily_cap":30,"regress_pct":0.10,
 "difficulty":{"Trivial":5,"Easy":10,"Normal":20,"Hard":40,"Epic":80},
 "inactivity":{"VIG":[14,28],"INT":[21,42],"CRA":[21,42],"RES":[14,28],"STW":[30,60]}}');

create table profiles(
  user_id uuid primary key references auth.users on delete cascade,
  timezone text not null default 'UTC',
  weight_threshold numeric check (weight_threshold > 0),
  activity_factor numeric check (activity_factor between 1 and 2.5),
  created_at timestamptz not null default now());

create table characters(
  user_id uuid primary key references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 40),
  birthday date not null check (birthday > '1900-01-01'),
  created_on date not null default current_date);

create table attribute_progress(
  user_id uuid references auth.users on delete cascade, attribute attr,
  total_xp int not null default 0 check (total_xp >= 0),
  level int not null default 1, highest_level int not null default 1,
  status text not null default 'steady' check (status in ('steady','warning','deteriorating')),
  idle_days int not null default 0,
  primary key (user_id, attribute));

create table xp_events(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  attribute attr not null, delta int not null,
  event_type text not null, source_id text, reason text not null,
  rule_version int not null references rule_versions,
  activity_on date not null, created_at timestamptz not null default now(),
  idempotency_key text not null,
  unique (user_id, idempotency_key));

create table activity_events(
  user_id uuid references auth.users on delete cascade, attribute attr, occurred_on date,
  primary key (user_id, attribute, occurred_on));

create table quests(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (length(name) between 1 and 100), description text,
  category text not null default 'Life' check (category in ('Routine','Progression','Challenge','Recovery','Life')),
  attribute attr not null,
  difficulty text not null default 'Normal' check (difficulty in ('Trivial','Easy','Normal','Hard','Epic')),
  xp_override int check (xp_override between 1 and 100),
  repeat text not null default 'once' check (repeat in ('once','daily','weekly')),
  due_on date, target numeric check (target > 0), unit text,
  previous_quest uuid, archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  foreign key (user_id, previous_quest) references quests(user_id, id));

create table quest_completions(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  quest_id uuid not null, period text not null, value numeric, evidence text,
  xp int not null, completed_on date not null,
  unique (quest_id, period),
  foreign key (user_id, quest_id) references quests(user_id, id) on delete cascade);

create table protection_periods(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  starts_on date not null, ends_on date not null, reason text not null,
  check (ends_on >= starts_on and ends_on - starts_on <= 180));

create table deterioration_rules(
  user_id uuid default auth.uid() references auth.users on delete cascade, attribute attr,
  warn_days int not null check (warn_days between 7 and 60),
  regress_days int not null check (regress_days between 14 and 90),
  primary key (user_id, attribute), check (regress_days > warn_days));

create table exercise_catalog(
  id bigint generated always as identity primary key,
  user_id uuid default auth.uid() references auth.users on delete cascade, -- null = shared
  name text not null, primary_muscle text not null, secondary_muscles text[] not null default '{}');
create unique index on exercise_catalog (coalesce(user_id,'00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create table workout_sessions(
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  source text not null check (source in ('manual','csv','hevy')), external_id text not null,
  title text not null, performed_on date not null, started_at timestamptz,
  cardio_minutes int not null default 0 check (cardio_minutes between 0 and 600),
  planned boolean not null default false,
  unique (user_id, source, external_id));

create table workout_sets(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  workout_id uuid not null references workout_sessions on delete cascade,
  exercise text not null, reps int check (reps between 0 and 1000), weight_kg numeric check (weight_kg between 0 and 1000),
  warmup boolean not null default false, completed boolean not null default true);

create table measurements(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('weight','body_fat','waist','chest','arms','thighs','calves','neck')),
  value numeric not null check (value > 0 and value < 1000),
  measured_on date not null default current_date,
  source text not null default 'manual' check (source in ('manual','hevy')), external_id text,
  unique (user_id, source, external_id));

create table nutrition_entries(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, serving text, calories int not null check (calories between 0 and 10000),
  category text not null default 'Snack', eaten_at timestamptz not null default now(), eaten_on date not null, notes text);

create table saved_meals(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null, serving text, calories int not null check (calories between 0 and 10000), category text not null default 'Snack');

create table bmr_records(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  recorded_on date not null default current_date, bmr int not null check (bmr between 500 and 6000),
  method text not null, weight_kg numeric, notes text);

create table journal_entries(
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  body text not null, created_at timestamptz not null default now());

create table skill_catalog(
  id text primary key, tree text not null, attribute attr not null, tier int not null,
  name text not null, level_required int not null, quests_required int not null);
insert into skill_catalog
select t.code||tier, t.tree, t.a::attr, tier, t.names[tier], (array[3,7,12])[tier], (array[3,10,25])[tier]
from (values
 ('forge','Forgecraft','CRA',array['Kindled Anvil','Tempered Hand','Masterwork']),
 ('arcana','Arcana','INT',array['First Sigil','Runic Literacy','Deep Theorem']),
 ('aether','Aether Discipline','RES',array['Steady Breath','Unbroken Circle','Still Mind']),
 ('alchemy','Resource Alchemy','STW',array['Careful Ledger','Transmutation','Golden Reserve']),
 ('vital','Vitality Core','VIG',array['Ember Heart','Iron Frame','Titan Core'])
) t(code,tree,a,names), generate_series(1,3) tier;

create table unlocked_skills(
  user_id uuid references auth.users on delete cascade, skill_id text references skill_catalog,
  unlocked_on date not null default current_date, primary key (user_id, skill_id));

create table profession_ranks(rank text primary key, min_level int not null, quests_required int not null, skills_required int not null);
insert into profession_ranks values ('Apprentice',1,0,0),('Journeyman',5,10,3),('Adept',10,40,6),
 ('Expert',15,100,9),('Master',20,200,12),('Grandmaster',30,400,15);

create table chronicle_events(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  kind text not null, title text not null, occurred_at timestamptz not null default now(),
  dedupe text, unique (user_id, dedupe));

create table notifications(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  kind text not null, message text not null, created_at timestamptz not null default now(),
  read boolean not null default false, dedupe text, unique (user_id, dedupe));

create table condition_reviews(
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users on delete cascade,
  triggered_on date not null, average numeric not null, threshold numeric not null,
  quest_id uuid references quests on delete set null);

-- Hevy: tokens are only ever touched by the server (service role)
create table hevy_connections(
  user_id uuid primary key references auth.users on delete cascade,
  hevy_user_id text unique, access_token text not null, refresh_token text not null,
  expires_at timestamptz not null, refresh_lock_until timestamptz not null default '-infinity',
  connected_at timestamptz not null default now(), last_synced_at timestamptz, last_error text);
create table hevy_oauth_states(state text primary key, user_id uuid not null references auth.users on delete cascade, expires_at timestamptz not null);
create table hevy_webhook_events(
  event_key text primary key, user_id uuid not null references auth.users on delete cascade,
  workout_id text not null, status text not null default 'pending', received_at timestamptz not null default now(), error text);

-- Food entries need a real example set of exercises
insert into exercise_catalog(user_id,name,primary_muscle,secondary_muscles)
select null, split_part(x,'|',1), split_part(x,'|',2), coalesce(string_to_array(nullif(split_part(x,'|',3),''),','),'{}')
from unnest(array[
 'Bench Press (Barbell)|Chest|Shoulders,Triceps','Bench Press (Dumbbell)|Chest|Shoulders,Triceps',
 'Incline Bench Press (Barbell)|Chest|Shoulders,Triceps','Incline Bench Press (Dumbbell)|Chest|Shoulders,Triceps',
 'Chest Press (Machine)|Chest|Shoulders,Triceps','Chest Fly (Machine)|Chest|','Push Up|Chest|Shoulders,Triceps,Core',
 'Chest Dip|Chest|Triceps,Shoulders','Pull Up|Back|Biceps','Chin Up|Back|Biceps','Lat Pulldown (Cable)|Back|Biceps',
 'Seated Cable Row - V Grip (Cable)|Back|Biceps','Bent Over Row (Barbell)|Back|Biceps','Dumbbell Row|Back|Biceps',
 'Deadlift (Barbell)|Back|Glutes,Hamstrings,Core','Overhead Press (Barbell)|Shoulders|Triceps',
 'Shoulder Press (Dumbbell)|Shoulders|Triceps','Lateral Raise (Dumbbell)|Shoulders|','Face Pull|Shoulders|Back',
 'Bicep Curl (Barbell)|Biceps|','Bicep Curl (Dumbbell)|Biceps|','Hammer Curl (Dumbbell)|Biceps|',
 'Triceps Pushdown|Triceps|','Triceps Extension (Cable)|Triceps|','Skullcrusher (Barbell)|Triceps|',
 'Squat (Barbell)|Quadriceps|Glutes,Core','Front Squat|Quadriceps|Glutes,Core','Leg Press (Machine)|Quadriceps|Glutes',
 'Leg Extension (Machine)|Quadriceps|','Lunge (Dumbbell)|Quadriceps|Glutes','Bulgarian Split Squat|Quadriceps|Glutes',
 'Romanian Deadlift (Barbell)|Hamstrings|Glutes,Back','Lying Leg Curl (Machine)|Hamstrings|',
 'Seated Leg Curl (Machine)|Hamstrings|','Hip Thrust (Barbell)|Glutes|Hamstrings','Standing Calf Raise|Calves|',
 'Seated Calf Raise|Calves|','Plank|Core|','Crunch|Core|','Hanging Leg Raise|Core|','Cable Crunch|Core|']) x;

-- Row level security ------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' loop
    execute format('alter table %I enable row level security', t);
  end loop;
  -- read own rows; only server functions write
  foreach t in array array['attribute_progress','xp_events','activity_events','quest_completions','workout_sessions',
    'workout_sets','unlocked_skills','chronicle_events','notifications','condition_reviews','characters','profiles'] loop
    execute format('create policy own_read on %I for select to authenticated using (user_id = auth.uid())', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
  -- user-managed records
  foreach t in array array['quests','protection_periods','deterioration_rules','nutrition_entries','saved_meals','bmr_records','journal_entries'] loop
    execute format('create policy own_all on %I to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('grant select, insert, update, delete on %I to authenticated', t);
  end loop;
  foreach t in array array['rule_versions','skill_catalog','profession_ranks'] loop
    execute format('create policy shared_read on %I for select to authenticated using (true)', t);
    execute format('grant select on %I to authenticated', t);
  end loop;
end $$;

-- quests are archived, never deleted, so completion history survives
revoke delete on quests from authenticated;
-- protection can be added or ended, not rewritten after the fact
revoke update on protection_periods from authenticated;

create policy own_read on measurements for select to authenticated using (user_id = auth.uid());
create policy own_add on measurements for insert to authenticated with check (user_id = auth.uid() and source = 'manual');
create policy own_edit on measurements for update to authenticated using (user_id = auth.uid() and source = 'manual') with check (user_id = auth.uid() and source = 'manual');
create policy own_del on measurements for delete to authenticated using (user_id = auth.uid() and source = 'manual');
grant select, insert, update, delete on measurements to authenticated;

create policy ex_read on exercise_catalog for select to authenticated using (user_id is null or user_id = auth.uid());
create policy ex_write on exercise_catalog for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on exercise_catalog to authenticated;

grant update (name, birthday) on characters to authenticated;
create policy own_edit on characters for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant update (timezone, weight_threshold, activity_factor) on profiles to authenticated;
create policy own_edit on profiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant update (read) on notifications to authenticated;
create policy own_edit on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- backdated protection is limited to 14 days
create function check_protection() returns trigger language plpgsql as $$
begin
  if new.starts_on < current_date - 14 then raise exception 'Protection can be backdated at most 14 days'; end if;
  return new;
end $$;
create trigger protection_guard before insert on protection_periods for each row execute function check_protection();
