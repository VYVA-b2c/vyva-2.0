import type { Pool } from 'pg';
import type { CoachFacts } from './studioClient.js';

// Both the programme and its session must belong to the resolved active care profile.
export async function memberCoachFacts(db: Pick<Pool,'query'>, profileId: string, intent: 'programme' | 'result'): Promise<CoachFacts> {
  const {rows:[row]} = await db.query(`
    with enrolled as (
      select mp.id,p.name,p.slots,count(*) over () as enrolments from public.bc_member_programs mp join public.bc_programs p on p.key=mp.program_key
      where mp.profile_id=$1 and mp.state='active' and p.is_active
      order by mp.started_at desc,mp.id desc limit 1
    )
    select e.name, e.slots, e.enrolments, step.activity_key, step.area, step.level, step.step_index, step.score, step.accuracy_pct, step.mode
      from enrolled e left join lateral (
        select st.activity_key,st.area,st.level,st.step_index,st.score,st.accuracy_pct,s.mode
          from public.bc_sessions s join public.bc_session_steps st on st.session_id=s.id
          where s.is_synthetic is false and s.profile_id=$1 and s.member_program_id=e.id and
            case when $2='result' then st.completed else
              not st.completed and not s.abandoned and s.completed_at is null end
          order by s.started_at desc, s.id desc,
            case when $2='result' then -st.step_index else st.step_index end limit 1
      ) step on true`, [profileId, intent]);
  if (!row) return {state:'no_active_enrolment'};
  if (Number(row.enrolments) > 1) return {state:'multiple_active_programmes_select_in_app'};
  const common = {programme:row.name,activity:row.activity_key?.replaceAll('_',' ') || null,mode:row.mode || null,level:row.level ?? null};
  if (intent === 'result') {
    if (!row.activity_key) return {programme:row.name,state:'no_recorded_result'};
    return {...common,state:row.score == null && row.accuracy_pct == null ? 'completed_unscored' : 'completed',
      score:row.score == null ? null : Number(row.score),accuracyPercent:row.accuracy_pct == null ? null : Number(row.accuracy_pct)};
  }
  const slots = Array.isArray(row.slots) ? row.slots : [];
  if (row.activity_key) return {...common,state:'unfinished_activity',slot:row.step_index+1,totalSlots:slots.length};
  const first = slots[0];
  return {programme:row.name,state:first ? 'assigned' : 'no_current_slot',
    mode:first?.deliveryMode ?? null, level: Number.isInteger(first?.level) ? first.level : null,
    activity:(first?.activityKey || first?.activity_key || first?.area)?.replaceAll('_',' ') || null,slot:first ? 1 : null,totalSlots:slots.length};
}
