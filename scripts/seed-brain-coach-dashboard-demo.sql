-- Brain Coach dashboard — SYNTHETIC DEMONSTRATION DATA. Development only.
-- Every row is owned by profile 'dev-synthetic-dashboard-demo-v1' and tagged
-- metadata.synthetic = 'dashboard_demo_v1', so bc_sessions.is_synthetic = true and the
-- dashboard hides it unless "Synthetic demonstration" is selected. Re-runnable:
-- it deletes its own previous rows first (cascade removes steps, details, events).
do $$
declare
  pid constant text := 'dev-synthetic-dashboard-demo-v1';
  pairs text[][] := array[['reverse_digits','immediate_story_recall'],['target_count','opposites'],['spoken_riddles','number_sequence'],['curious_minds','word_order']];
  langs text[] := array['en-GB','es-ES','de-DE','fr-FR'];
  devs  text[] := array['ios','android','web','phone'];
  bad_item constant text := '00000000-0000-4000-8000-00000000d3a0';
  sid uuid; stid uuid; i int; j int; k int; d int; hh int; act text; lvl int; dev text; r float; st text; nd int; started timestamptz;
  scored boolean; amb boolean;
begin
  delete from public.bc_sessions where profile_id = pid;
  insert into public.profiles(id, full_name, language, role, account_status)
    select pid, 'Synthetic dashboard demonstration', 'en', 'user', 'enabled'
    where not exists (select 1 from public.profiles where id = pid);
  perform setseed(0.42);

  for i in 1..64 loop
    d := 1 + (i % 13);                                  -- days ago 1..13
    hh := 8 + (i % 10);
    started := date_trunc('day', now()) - make_interval(days => d) + make_interval(hours => hh, mins => (i * 7) % 60);
    dev := devs[1 + (i % 4)];
    insert into public.bc_sessions(profile_id, mode, channel, source, language, started_at, device_type, metadata)
      values (pid, 'voice', 'in_app', 'program', langs[1 + (i % 4)], started, dev,
              jsonb_build_object('synthetic','dashboard_demo_v1','program_key','dev_voice_practice_rehearsal_v1'))
      returning id into sid;
    for k in 1..2 loop
      act := pairs[1 + (i % 4)][k]; lvl := 1 + ((i + k) % 4); scored := act <> 'curious_minds';
      insert into public.bc_session_steps(session_id, step_index, activity_key, area, level, completed, duration_seconds, created_at, raw_response)
        values (sid, k - 1, act, 'memory', lvl, true, 60, started + make_interval(mins => k * 2),
                case when act = 'immediate_story_recall' then jsonb_build_object('editorial_item_id', bad_item) else '{}'::jsonb end)
        returning id into stid;
      if scored then
        nd := case when act = 'immediate_story_recall' then 2 else 1 end;
        for j in 1..nd loop
          r := random();
          amb := act = 'immediate_story_recall' and i % 5 <> 0 and j = 2;       -- one item keeps being ambiguous
          st := case when amb then 'pending_review'
                     when dev = 'android' and r < 0.30 then 'technical_failure'
                     when r < 0.08 then 'technical_failure'
                     when r < 0.14 then 'pending_review'
                     when r < 0.18 then 'skipped'
                     else 'confirmed' end;
          perform public.bc_record_step_detail(stid, 'd' || j, st,
            case when st = 'confirmed' and random() < (case when d > 6 then 0.60 else 0.72 end) then 1 else 0 end, 1,
            random() < 0.10, case when random() < 0.08 then 'repeat' when random() < 0.05 then 'assisted' else 'independent_first' end,
            'voice', case when st = 'technical_failure' then 'transcript_unreliable' end);
        end loop;
      else
        -- Curious Minds is participation-only: no points, accuracy not applicable.
        null;
      end if;
    end loop;
    -- completion: most finish; sessions that disconnect on a bad device do not.
    if i % 11 = 0 then
      perform public.bc_emit_event('demo:'||sid||':disc', sid, 'disconnected', null, null, null, started + interval '3 minutes');
    elsif i % 9 = 0 then
      update public.bc_sessions set abandoned = true where id = sid;
    else
      update public.bc_sessions set completed_at = started + interval '5 minutes', duration_seconds = 300 where id = sid;
    end if;
  end loop;

  -- LIVE right now (all synthetic): listening, answering, awaiting review, disconnected, plus one stale from this morning.
  for i in 1..5 loop
    started := now() - make_interval(mins => case i when 1 then 4 when 2 then 7 when 3 then 9 when 4 then 11 else 300 end);
    insert into public.bc_sessions(profile_id, mode, channel, source, language, started_at, device_type, metadata)
      values (pid, 'voice', 'in_app', 'program', langs[i % 4 + 1], started, devs[i % 4 + 1],
              jsonb_build_object('synthetic','dashboard_demo_v1','program_key','dev_voice_practice_rehearsal_v1','live_demo',true))
      returning id into sid;
    insert into public.bc_session_steps(session_id, step_index, activity_key, area, level, completed, created_at)
      values (sid, 0, (array['reverse_digits','target_count','immediate_story_recall','spoken_riddles','opposites'])[i], 'memory', 1 + i % 3, false, started + interval '1 minute')
      returning id into stid;
    if i = 1 then perform public.bc_emit_event('demo:'||sid||':l', sid, 'listening', 0, 'reverse_digits', 1, now() - interval '20 seconds'); end if;
    if i = 2 then perform public.bc_emit_event('demo:'||sid||':a', sid, 'answering', 0, 'target_count', 2, now() - interval '45 seconds'); end if;
    if i = 3 then
      update public.bc_session_steps set completed = true where id = stid;
      perform public.bc_record_step_detail(stid, 'd1', 'pending_review', 0, 1, false, 'independent_first', 'voice', null);
      perform public.bc_record_step_detail(stid, 'd2', 'confirmed', 1, 1, false, 'independent_first', 'voice', null);
    end if;
    if i = 4 then perform public.bc_emit_event('demo:'||sid||':x', sid, 'disconnected', 0, 'spoken_riddles', 2, now() - interval '3 minutes'); end if;
  end loop;

  -- tidy historic timestamps so charts reflect when things "happened" (non-live demo sessions only)
  update public.bc_session_events e set occurred_at = st.created_at + interval '90 seconds'
    from public.bc_session_steps st, public.bc_sessions s
   where s.profile_id = pid and not (s.metadata ? 'live_demo') and st.session_id = s.id and e.session_id = s.id
     and e.step_index = st.step_index and e.event_type in ('step_scored','awaiting_review','transcription_failed');
  update public.bc_sessions s set last_event_at = (select max(occurred_at) from public.bc_session_events e where e.session_id = s.id)
   where profile_id = pid;
end $$;
