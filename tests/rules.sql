-- Release-blocking rules from spec section 13. Any failed assert aborts the run.
\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a','a@x'),('00000000-0000-0000-0000-00000000000b','b@x');

create function as_user(c char) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-00000000000'||c)::text, false) $$;
grant execute on function as_user(char) to authenticated;
create function xp(c char, a attr) returns int language sql security definer as $$
  select total_xp from attribute_progress where user_id=('00000000-0000-0000-0000-00000000000'||c)::uuid and attribute=a $$;
grant execute on function xp(char,attr) to authenticated;

set role authenticated;
select as_user('a'); select create_character('Aria','1995-03-01','Asia/Brunei');
select as_user('b'); select create_character('Bram','1990-01-01','UTC');
select as_user('a');

do $$ declare q uuid; n int; w jsonb; begin
  -- quest completed twice: one reward only
  insert into quests(name,attribute,difficulty) values ('Study','INT','Hard') returning id into q;
  assert complete_quest(q) = 40;
  assert complete_quest(q) = 0;
  assert xp('a','INT') = 40;
  -- duplicate workout: no duplicate workout or EXP; warm-ups and unfinished sets ignored
  w := jsonb_build_object('source','manual','external_id','w1','title','Push','sets', jsonb_build_array(
    '{"exercise":"Push Up","reps":10}'::jsonb, '{"exercise":"Push Up","reps":10}'::jsonb,
    '{"exercise":"Push Up","reps":10,"warmup":true}'::jsonb, '{"exercise":"Push Up","reps":10,"completed":false}'::jsonb));
  assert log_workout(w) = 12;
  assert log_workout(w) = 0;
  assert (select count(*) from workout_sessions) = 1;
  -- daily training cap of 30 Vigor
  w := jsonb_set(jsonb_set(w,'{external_id}','"w2"'),'{sets}', (select jsonb_agg('{"exercise":"Push Up","reps":5}'::jsonb) from generate_series(1,50)));
  assert log_workout(w) = 18;
  assert xp('a','VIG') = 30;
  -- user A cannot see or touch user B
  assert (select count(*) from attribute_progress) = 5;
  assert (select count(*) from characters) = 1;
  -- no direct editing of EXP, no calling server-only functions
  begin update attribute_progress set total_xp = 9999; assert false; exception when insufficient_privilege then null; end;
  begin insert into xp_events(user_id,attribute,delta,event_type,reason,rule_version,activity_on,idempotency_key)
    values (auth.uid(),'VIG',999,'x','x',1,current_date,'x'); assert false; exception when insufficient_privilege then null; end;
  begin perform apply_xp(auth.uid(),'VIG',999,'x',null,'x','y',current_date); assert false; exception when insufficient_privilege then null; end;
  begin perform ingest_workout('00000000-0000-0000-0000-00000000000b','{}'); assert false; exception when insufficient_privilege then null; end;
  begin perform 1 from hevy_connections; assert false; exception when insufficient_privilege then null; end;
  begin perform purge_hevy(auth.uid()); assert false; exception when insufficient_privilege then null; end;
end $$;

select as_user('b');
do $$ begin
  assert (select count(*) from quests) = 0;
  assert (select count(*) from workout_sets) = 0;
end $$;
reset role;

-- B: give EXP, then go idle for 36 days: only attributes past their threshold regress
do $$ declare b uuid := '00000000-0000-0000-0000-00000000000b'; a attr; before int; begin
  update characters set created_on = current_date - 60 where user_id=b;
  foreach a in array enum_range(null::attr) loop
    perform apply_xp(b,a,260,'test',null,'seed','seed:'||a,current_date-36);
    insert into activity_events values (b,a,user_today(b) - case when a in ('VIG','INT') then 36 else 1 end);
  end loop;
  assert (select level from attribute_progress where user_id=b and attribute='VIG') = 3;
  perform run_deterioration(b);
  -- VIG idle 36d (limit 28): one week deducted = 10% of 200. INT idle 36d (limit 42): warning only.
  assert xp('b','VIG') = 240, 'vig '||xp('b','VIG');
  assert (select level from attribute_progress where user_id=b and attribute='VIG') = 2;
  assert (select highest_level from attribute_progress where user_id=b and attribute='VIG') = 3;
  assert xp('b','INT') = 260 and xp('b','CRA') = 260 and xp('b','STW') = 260;
  assert (select status from attribute_progress where user_id=b and attribute='INT') = 'warning';
  perform run_deterioration(b);
  assert xp('b','VIG') = 240, 'repeat run must not deduct again';
  assert (select count(*) from quests where user_id=b and category='Recovery') = 1;
  -- history keeps its rule version after a rule change
  insert into rule_versions select 2, jsonb_set(config,'{regress_pct}','0.5') from rule_versions where version=1;
  assert (select bool_and(rule_version=1) from xp_events where user_id=b);
  delete from rule_versions where version=2;
end $$;

-- protection period: nothing deducted
do $$ declare b uuid := '00000000-0000-0000-0000-00000000000b'; begin
  insert into protection_periods(user_id,starts_on,ends_on,reason) values (b,current_date-10,current_date+5,'injury');
  delete from activity_events where user_id=b and attribute='CRA';
  insert into activity_events values (b,'CRA',current_date-55);
  perform run_deterioration(b);
  assert xp('b','CRA') = 260, 'protected';
  delete from protection_periods where user_id=b;
end $$;

-- weight above threshold: review quest, no EXP deduction
do $$ declare b uuid := '00000000-0000-0000-0000-00000000000b'; total int; begin
  delete from activity_events where user_id=b;
  insert into activity_events select b, x, user_today(b) from unnest(enum_range(null::attr)) x;
  update profiles set weight_threshold=80 where user_id=b;
  insert into measurements(user_id,kind,value,measured_on) select b,'weight',85,current_date-g from generate_series(0,34) g;
  select sum(total_xp) into total from attribute_progress where user_id=b;
  perform run_deterioration(b); perform run_deterioration(b);
  assert (select count(*) from condition_reviews where user_id=b) = 1;
  assert (select sum(total_xp) from attribute_progress where user_id=b) = total;
end $$;

-- disconnecting Hevy removes imported data
do $$ declare a uuid := '00000000-0000-0000-0000-00000000000a'; begin
  perform ingest_workout(a, jsonb_build_object('source','hevy','external_id','h1','performed_on',current_date-1,
    'sets','[{"exercise":"Plank","reps":1}]'::jsonb));
  perform purge_hevy(a);
  assert (select count(*) from workout_sessions where user_id=a and source='hevy') = 0;
  assert not exists(select 1 from xp_events where user_id=a and source_id like 'hevy:%');
end $$;
\echo ALL RULE TESTS PASSED
