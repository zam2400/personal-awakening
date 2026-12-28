-- The progression engine. All EXP changes pass through apply_xp().
create function level_for(xp int) returns int language plpgsql immutable as $$
declare l int := 1; rest int := xp;
begin
  while rest >= 100 + 50*(l-1) loop rest := rest - (100 + 50*(l-1)); l := l+1; end loop;
  return l;
end $$;

create function user_today(u uuid) returns date language sql stable security definer set search_path=public as $$
  select (now() at time zone coalesce((select timezone from profiles where user_id=u),'UTC'))::date $$;

create function cur_rules() returns rule_versions language sql stable security definer set search_path=public as $$
  select * from rule_versions order by version desc limit 1 $$;

create function attr_name(a attr) returns text language sql immutable as $$
  select case a when 'VIG' then 'Vigor' when 'INT' then 'Intellect' when 'CRA' then 'Craft' when 'RES' then 'Resolve' else 'Stewardship' end $$;

create function notify(u uuid, k text, msg text, d text default null) returns void language sql security definer set search_path=public as $$
  insert into notifications(user_id,kind,message,dedupe) values (u,k,msg,d) on conflict do nothing $$;
create function chronicle(u uuid, k text, t text, d text default null) returns void language sql security definer set search_path=public as $$
  insert into chronicle_events(user_id,kind,title,dedupe) values (u,k,t,d) on conflict do nothing $$;

-- Returns the EXP actually applied (0 if this key was already recorded)
create function apply_xp(u uuid, a attr, amount int, etype text, src text, why text, key text, on_day date)
returns int language plpgsql security definer set search_path=public as $$
declare p attribute_progress; applied int; new_level int; ev bigint;
begin
  select * into p from attribute_progress where user_id=u and attribute=a for update;
  if not found then raise exception 'No character'; end if;
  applied := greatest(amount, -p.total_xp);
  if applied = 0 and amount >= 0 then return 0; end if;
  insert into xp_events(user_id,attribute,delta,event_type,source_id,reason,rule_version,activity_on,idempotency_key)
  values (u,a,applied,etype,src,why,(cur_rules()).version,on_day,key)
  on conflict (user_id,idempotency_key) do nothing returning id into ev;
  if ev is null then return 0; end if;
  new_level := level_for(p.total_xp + applied);
  update attribute_progress set total_xp = total_xp + applied, level = new_level,
    highest_level = greatest(highest_level,new_level) where user_id=u and attribute=a;
  if new_level > p.level then
    perform notify(u,'SYSTEM', attr_name(a)||' has reached level '||new_level||'.');
    perform chronicle(u,'level_up', attr_name(a)||' rose to level '||new_level);
  elsif new_level < p.level then
    perform notify(u,'ATTRIBUTE DETERIORATION', attr_name(a)||' fell to level '||new_level||'.');
    perform chronicle(u,'regression', attr_name(a)||' fell to level '||new_level);
  end if;
  return applied;
end $$;

create function profession_status(u uuid) returns jsonb language plpgsql stable security definer set search_path=public as $$
declare m numeric; lvl int; q int; s int; r text; nx profession_ranks;
begin
  select sum(level * case attribute when 'VIG' then 0.10 when 'INT' then 0.25 when 'CRA' then 0.30 when 'RES' then 0.20 else 0.15 end)
    into m from attribute_progress where user_id=u;
  lvl := greatest(1, floor(coalesce(m,1)));
  select count(*) into q from quest_completions where user_id=u;
  select count(*) into s from unlocked_skills where user_id=u;
  select rank into r from profession_ranks where min_level<=lvl and quests_required<=q and skills_required<=s order by min_level desc limit 1;
  select * into nx from profession_ranks where min_level > (select min_level from profession_ranks where rank=r) order by min_level limit 1;
  return jsonb_build_object('mastery',round(coalesce(m,1),2),'level',lvl,'rank',r,'quests',q,'skills',s,'next',to_jsonb(nx));
end $$;

-- skills, achievements and rank changes
create function evaluate_unlocks(u uuid) returns void language plpgsql security definer set search_path=public as $$
declare s record; r text; n int;
begin
  for s in select c.* from skill_catalog c join attribute_progress p on p.user_id=u and p.attribute=c.attribute
    where p.level >= c.level_required
      and (select count(*) from quest_completions qc join quests q on q.id=qc.quest_id where qc.user_id=u and q.attribute=c.attribute) >= c.quests_required
      and not exists(select 1 from unlocked_skills us where us.user_id=u and us.skill_id=c.id)
  loop
    insert into unlocked_skills(user_id,skill_id) values (u,s.id);
    perform notify(u,'SYSTEM','Skill unlocked: '||s.name||' ('||s.tree||').');
    perform chronicle(u,'skill','Skill unlocked: '||s.name,'skill:'||s.id);
  end loop;
  select count(*) into n from quest_completions where user_id=u;
  if n>=1 then perform chronicle(u,'achievement','Achievement: First Oath (first quest completed)','ach:quest1'); end if;
  if n>=50 then perform chronicle(u,'achievement','Achievement: Fifty Oaths Kept','ach:quest50'); end if;
  select count(*) into n from workout_sessions where user_id=u;
  if n>=1 then perform chronicle(u,'training','Achievement: Into the Training Hall','ach:train1'); end if;
  if n>=25 then perform chronicle(u,'training','Training milestone: 25 sessions','ach:train25'); end if;
  if n>=100 then perform chronicle(u,'training','Training milestone: 100 sessions','ach:train100'); end if;
  r := profession_status(u)->>'rank';
  if r <> 'Apprentice' and not exists(select 1 from chronicle_events where user_id=u and dedupe='rank:'||r) then
    perform notify(u,'RANK ADVANCEMENT','Artificer rank attained: '||r||'.');
    perform chronicle(u,'rank','Attained the rank of '||r,'rank:'||r);
  end if;
end $$;

create function create_character(p_name text, p_birthday date, p_timezone text) returns void
language plpgsql security definer set search_path=public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Not signed in'; end if;
  if not exists(select 1 from pg_timezone_names where name=p_timezone) then p_timezone := 'UTC'; end if;
  insert into profiles(user_id,timezone) values (u,p_timezone) on conflict do nothing;
  insert into characters(user_id,name,birthday,created_on) values (u,p_name,p_birthday,user_today(u));
  insert into attribute_progress(user_id,attribute) select u, unnest(enum_range(null::attr));
  perform notify(u,'SYSTEM','Your Awakening has begun.');
  perform chronicle(u,'origin',p_name||' awakened','origin');
end $$;

create function complete_quest(p_quest uuid, p_value numeric default null, p_evidence text default null)
returns int language plpgsql security definer set search_path=public as $$
declare u uuid := auth.uid(); q quests; today date; per text; reward int; got int; cid bigint;
begin
  select * into q from quests where id=p_quest and user_id=u and not archived for update;
  if not found then raise exception 'Quest not found'; end if;
  today := user_today(u);
  per := case q.repeat when 'once' then 'once' when 'daily' then today::text else to_char(today,'IYYY-"W"IW') end;
  if q.previous_quest is not null and not exists(select 1 from quest_completions where quest_id=q.previous_quest) then
    raise exception 'Complete the previous quest in the chain first'; end if;
  if q.target is not null and coalesce(p_value,0) < q.target then
    raise exception 'Target not reached (% required)', q.target; end if;
  reward := coalesce(q.xp_override, ((cur_rules()).config->'difficulty'->>q.difficulty)::int);
  insert into quest_completions(user_id,quest_id,period,value,evidence,xp,completed_on)
  values (u,q.id,per,p_value,p_evidence,reward,today) on conflict (quest_id,period) do nothing returning id into cid;
  if cid is null then return 0; end if;
  got := apply_xp(u,q.attribute,reward,'quest',q.id::text,q.name,'quest:'||q.id||':'||per,today);
  if q.difficulty <> 'Trivial' then
    insert into activity_events values (u,q.attribute,today) on conflict do nothing;
    update attribute_progress set status='steady', idle_days=0 where user_id=u and attribute=q.attribute;
  end if;
  perform notify(u,'QUEST COMPLETE', q.name||' (+'||got||' '||attr_name(q.attribute)||' EXP)');
  if q.difficulty in ('Hard','Epic') then perform chronicle(u,'quest','Completed: '||q.name); end if;
  perform evaluate_unlocks(u);
  return got;
end $$;

-- One entry point for manual, CSV and Hevy workouts. Server only.
create function ingest_workout(u uuid, w jsonb) returns int language plpgsql security definer set search_path=public as $$
declare cfg jsonb := (cur_rules()).config; wid uuid; day date; today date; born date; src text := w->>'source';
  ext text := w->>'external_id'; sets int; cardio int; vig int; used int; total int := 0; is_new boolean;
begin
  perform pg_advisory_xact_lock(hashtext(u::text));
  today := user_today(u);
  day := coalesce((w->>'performed_on')::date, ((w->>'started_at')::timestamptz at time zone (select timezone from profiles where user_id=u))::date, today);
  if day > today then raise exception 'Workout date is in the future'; end if;
  select created_on into born from characters where user_id=u;
  if born is null then raise exception 'No character'; end if;

  insert into workout_sessions(user_id,source,external_id,title,performed_on,started_at,cardio_minutes,planned)
  values (u,src,ext,coalesce(nullif(w->>'title',''),'Workout'),day,(w->>'started_at')::timestamptz,
          coalesce((w->>'cardio_minutes')::int,0),coalesce((w->>'planned')::boolean,false))
  on conflict (user_id,source,external_id) do update set title=excluded.title, performed_on=excluded.performed_on,
    cardio_minutes=excluded.cardio_minutes
  returning id, (xmax = 0) into wid, is_new;
  delete from workout_sets where workout_id=wid;
  insert into workout_sets(user_id,workout_id,exercise,reps,weight_kg,warmup,completed)
  select u,wid,s->>'exercise',(s->>'reps')::int,(s->>'weight_kg')::numeric,
    coalesce((s->>'warmup')::boolean,false), coalesce((s->>'completed')::boolean,true)
  from jsonb_array_elements(coalesce(w->'sets','[]')) s;

  -- history from before the character existed is kept for graphs but earns nothing
  if not is_new or day < born - 7 then return 0; end if;

  select count(*) into sets from workout_sets where workout_id=wid and completed and not warmup;
  cardio := coalesce((w->>'cardio_minutes')::int,0);
  vig := 0;
  if sets > 0 then vig := (cfg->>'session_vig')::int + sets*(cfg->>'set_vig')::int; end if;
  if cardio >= (cfg->>'cardio_min')::int then
    vig := vig + (cfg->>'cardio_vig')::int
         + least((cfg->>'cardio_extra_cap')::int, ((cardio-(cfg->>'cardio_min')::int)/10)*(cfg->>'cardio_per10')::int);
  end if;
  if vig = 0 then return 0; end if;
  select coalesce(sum(delta),0) into used from xp_events where user_id=u and attribute='VIG' and event_type='training' and activity_on=day;
  vig := least(vig, greatest(0,(cfg->>'training_daily_cap')::int - used));
  total := apply_xp(u,'VIG',vig,'training',src||':'||ext,'Training: '||coalesce(w->>'title','Workout'),'workout:'||src||':'||ext,day);
  insert into activity_events values (u,'VIG',day) on conflict do nothing;
  update attribute_progress set status='steady', idle_days=0 where user_id=u and attribute='VIG' and day > today-14;
  if coalesce((w->>'planned')::boolean,false) then
    total := total + apply_xp(u,'RES',(cfg->>'planned_res')::int,'planned',src||':'||ext,'Planned workout kept','planned:'||day,day);
    insert into activity_events values (u,'RES',day) on conflict do nothing;
  end if;
  perform evaluate_unlocks(u);
  return total;
end $$;

create function log_workout(w jsonb) returns int language plpgsql security definer set search_path=public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if w->>'source' not in ('manual','csv') then raise exception 'Invalid source'; end if;
  if jsonb_array_length(coalesce(w->'sets','[]')) > 200 then raise exception 'Too many sets'; end if;
  return ingest_workout(auth.uid(), w);
end $$;

-- Strict regression, warnings and the weight review. Safe to run any number of times.
create function run_deterioration(u uuid) returns void language plpgsql security definer set search_path=public as $$
declare p attribute_progress; today date; last_on date; born date; idle int; warn int; regress int; periods int; n int;
  cfg jsonb := (cur_rules()).config; cut int; thr numeric; a1 numeric; a2 numeric; c1 int; c2 int; qid uuid;
begin
  perform pg_advisory_xact_lock(hashtext(u::text));
  today := user_today(u);
  select created_on into born from characters where user_id=u;
  if born is null then return; end if;
  for p in select * from attribute_progress where user_id=u loop
    select coalesce(max(occurred_on),born) into last_on from activity_events where user_id=u and attribute=p.attribute;
    -- idle days, not counting protected ones
    select count(*) into idle from generate_series(last_on+1, today, interval '1 day') d
      where not exists(select 1 from protection_periods pp where pp.user_id=u and d::date between pp.starts_on and pp.ends_on);
    select warn_days, regress_days into warn, regress from deterioration_rules where user_id=u and attribute=p.attribute;
    if warn is null then
      warn := (cfg->'inactivity'->(p.attribute::text)->>0)::int;
      regress := (cfg->'inactivity'->(p.attribute::text)->>1)::int;
    end if;
    update attribute_progress set idle_days=idle,
      status = case when idle>=regress then 'deteriorating' when idle>=warn then 'warning' else 'steady' end
      where user_id=u and attribute=p.attribute;
    if exists(select 1 from protection_periods where user_id=u and today between starts_on and ends_on) then continue; end if;
    if idle >= warn then
      perform notify(u,'DORMANCY WARNING', attr_name(p.attribute)||' has had no qualifying activity for '||idle||' days.','warn:'||p.attribute||':'||last_on);
    end if;
    if idle >= regress then
      periods := (idle - regress) / 7;
      for n in 1..periods loop
        select ceil((100 + 50*(level-1)) * (cfg->>'regress_pct')::numeric) into cut
          from attribute_progress where user_id=u and attribute=p.attribute;
        perform apply_xp(u,p.attribute,-cut,'deterioration',null,'Inactivity: week '||n,'decay:'||p.attribute||':'||last_on||':'||n,today);
      end loop;
      if not exists(select 1 from chronicle_events where user_id=u and dedupe='recovery:'||p.attribute||':'||last_on) then
        perform chronicle(u,'dormancy',attr_name(p.attribute)||' fell dormant','recovery:'||p.attribute||':'||last_on);
        insert into quests(user_id,name,description,category,attribute,difficulty)
        values (u,'The Return: '||attr_name(p.attribute),'Complete a meaningful activity in this dormant attribute.','Recovery',p.attribute,'Normal');
      end if;
    end if;
  end loop;

  select weight_threshold into thr from profiles where user_id=u;
  if thr is null then return; end if;
  select avg(value), count(*) into a1, c1 from measurements where user_id=u and kind='weight' and measured_on > today-28 and measured_on <= today;
  select avg(value), count(*) into a2, c2 from measurements where user_id=u and kind='weight' and measured_on > today-35 and measured_on <= today-7;
  if c1>=12 and c2>=12 and a1>thr and a2>thr
     and not exists(select 1 from condition_reviews where user_id=u and triggered_on > today-28) then
    insert into quests(user_id,name,description,category,attribute,difficulty)
    values (u,'Body Condition Review','Review your measurements, training, food records and plan.','Recovery','RES','Normal') returning id into qid;
    insert into condition_reviews(user_id,triggered_on,average,threshold,quest_id) values (u,today,round(a1,1),thr,qid);
    perform notify(u,'BODY CONDITION REVIEW','Your configured threshold has been exceeded persistently.');
  end if;
end $$;

-- called by the site when it loads
create function sync_me() returns jsonb language plpgsql security definer set search_path=public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Not signed in'; end if;
  if not exists(select 1 from characters where user_id=u) then return null; end if;
  perform run_deterioration(u);
  perform evaluate_unlocks(u);
  return profession_status(u);
end $$;

create function run_all_deterioration() returns void language plpgsql security definer set search_path=public as $$
declare u uuid;
begin
  for u in select user_id from characters loop perform run_deterioration(u); end loop;
end $$;

create function hevy_status() returns jsonb language sql stable security definer set search_path=public as $$
  select jsonb_build_object('connected', count(*)>0, 'last_synced_at', max(last_synced_at), 'last_error', max(last_error))
  from hevy_connections where user_id=auth.uid() $$;

-- Disconnect: remove the connection and everything imported from Hevy. EXP totals stay, source ids are scrubbed.
create function purge_hevy(u uuid) returns void language plpgsql security definer set search_path=public as $$
begin
  delete from workout_sessions where user_id=u and source='hevy';
  delete from measurements where user_id=u and source='hevy';
  update xp_events set source_id=null, reason='Training (imported data removed)',
    idempotency_key='purged:'||id where user_id=u and source_id like 'hevy:%';
  delete from hevy_webhook_events where user_id=u;
  delete from hevy_oauth_states where user_id=u;
  delete from hevy_connections where user_id=u;
end $$;

-- Only these can be called from the browser
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function create_character(text,date,text), complete_quest(uuid,numeric,text), log_workout(jsonb),
  sync_me(), hevy_status() to authenticated;
grant execute on function ingest_workout(uuid,jsonb), purge_hevy(uuid), run_all_deterioration() to service_role;
-- trigger function runs as the inserting user
grant execute on function check_protection() to authenticated;
