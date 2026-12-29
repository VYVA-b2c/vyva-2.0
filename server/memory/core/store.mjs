import { checkinAccess } from './checkin.mjs'
import { scheduledFact, preferenceCode } from './scheduled-facts.mjs'
import { randomUUID } from 'node:crypto'

import {
  initial,
  apply,
  requireThat,
  eligible,
  liveSource,
  Denied,
} from './policy.mjs'
const waiting = (item) => !['removed', 'ready', 'skipped'].includes(item.stage)
function expire(state) {
  for (const i of state.items) {
    if (!i.deleted && i.expires && Date.parse(i.expires) <= Date.now()) {
      i.deleted = true
      delete i.text
      delete i.note
      if (['ready', 'queued', 'skipped'].includes(i.stage))
        i.stage = i.ids.length ? 'removing' : 'removed'
      state.revision++
    }
  }
}
export function service(tx, flags, provider) {
  async function provision(
    q,
    { tenant, profile, actor },
    person,
    options = {},
  ) {
    const id = person || randomUUID()
    if (!person)
      await q(
        'insert into shared_memory.people(id,state) values ($1,$2::jsonb)',
        [id, JSON.stringify(initial())],
      )
    await q(
      `insert into shared_memory.links
      (tenant,profile,person,owner_account,alias,verified_by,expires_at,export_ok,import_ok)
      values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        tenant,
        profile,
        id,
        actor,
        randomUUID(),
        options.method || 'verified-account',
        options.expires || null,
        !!options.outbound,
        !!options.inbound,
      ],
    )
    return id
  }
  async function lookup(q, c, create) {
    const get = async () =>
      (
        await q(
          'select * from shared_memory.links where tenant=$1 and profile=$2',
          [c.tenant, c.profile],
        )
      )[0]
    let link = await get()
    if (!link && create) {
      await provision(q, c)
      link = await get()
    }
    requireThat(
      link &&
        !link.revoked_at &&
        (!link.expires_at || Date.parse(link.expires_at) > Date.now()),
    )
    return link
  }
  const load = async (q, id) =>
    (
      await q('select state from shared_memory.people where id=$1 for update', [
        id,
      ])
    )[0].state
  const linksFor = (q, id) =>
    q('select * from shared_memory.links where person=$1 for share', [id])
  const persist = (q, id, state, delay = 0) =>
    q(
      `update shared_memory.people set state=$2::jsonb,changed_at=now(),
    due_at=least(case when $3::boolean then now()+$4::integer*interval '1 second' else null end,$5::timestamptz) where id=$1`,
      [
        id,
        JSON.stringify(state),
        state.items.some(waiting),
        delay,
        state.items
          .filter((i) => i.expires && !i.deleted)
          .map((i) => i.expires)
          .sort()[0] || null,
      ],
    )
  async function authorize(q, c, link) {
    if (
      c.channel === 'app' &&
      c.tenant === 'consumer' &&
      c.method === 'verified-account'
    )
      return
    const [session] = await q(
      `select id from shared_memory.sessions where id=$1 and tenant=$2 and person=$3
      and actor=$4 and role=$5 and channel=$6 and revoked_at is null and expires_at>now() for share`,
      [c.session, c.tenant, link.person, c.actor, c.role, c.channel],
    )
    requireThat(session)
  }
  async function audit(q, id, c, op, decision, rev) {
    await q(
      'insert into shared_memory.audit(person,operation,agent,decision,revision) values ($1,$2,$3,$4,$5)',
      [id, op, c.agent, decision, rev],
    )
  }
  async function run(c, cmd) {
    requireThat(
      c &&
        cmd &&
        /^[a-z_]{1,32}$/.test(cmd.op) &&
        /^[a-z_]{1,32}$/.test(c.agent) &&
        c.profile &&
        c.actor &&
        c.tenant,
    )
    let target
    async function execute(preview = false, ranked = []) {
      return tx(async (q) => {
        const link = await lookup(
          q,
          c,
          c.agent === 'dashboard' &&
            c.tenant === 'consumer' &&
            c.channel === 'app' &&
            c.method === 'verified-account' &&
            c.role === 'self' &&
            ['review', 'enable'].includes(cmd.op),
        )
        target = link.person
        const state = await load(q, target)
        const links = await linksFor(q, target)
        await authorize(q, c, link)
        if (c.scheduledSubject) {
          const members = await q(`select 1 from users u join profile_memberships m
            on m.user_id=u.id and m.profile_id=u.active_profile_id
            where u.id=$1 and m.profile_id=$2 and m.status='active' and m.role='elder'
            for share of u,m`, [c.actor,c.profile])
          requireThat(members.length === 1)
        }
        const rev = state.revision
        const response = apply(
          state,
          links,
          {
            ...c,
            ranked,
            requireMatch: !preview && flags.requireProviderMatch === true,
          },
          cmd,
          flags,
        )
        if (preview) return { alias: link.alias, has: !!response.facts?.length }
        if (rev !== state.revision) await persist(q, target, state)
        await audit(q, target, c, cmd.op, 'allowed', state.revision)
        return response
      })
    }
    try {
      if (
        cmd.op === 'recall' &&
        provider &&
        c.audience === 'private' &&
        c.agent !== 'social'
      ) {
        const { alias, has } = await execute(true)
        if (has) {
          const ids = flags.requireProviderMatch
            ? await provider.search(alias, c.agent, c.memoryQuery)
            : await provider.search(alias, c.agent).catch(() => [])
          // Re-authorize after the network round trip, never use provider text.
          return await execute(false, ids)
        }
      }
      return await execute()
    } catch (error) {
      if (error instanceof Denied)
        await tx((q) =>
          audit(q, target || null, c, cmd.op, error.message, null),
        )
      throw error
    }
  }
  // Trusted identity bridge only. No HTTP route, cross-tenant import or export.
  async function bindScheduled(owner, subject, proof) {
    requireThat(owner.tenant==='consumer' && owner.role==='self' &&
      proof?.method==='verified-device' && proof.subject===subject &&
      proof.profile===owner.profile && proof.actor===owner.actor &&
      /^[a-f0-9]{64}$/.test(subject) && Date.parse(proof.expires)>Date.now())
    return tx(async q=>{
      const source=await lookup(q,owner,false)
      requireThat(source.owner_account===owner.actor)
      const state=await load(q,source.person)
      await provision(q,{tenant:'scheduled_voice',profile:subject,actor:owner.actor},
        source.person,{method:proof.method,expires:proof.expires})
      state.scheduledVoice=null
      state.revision++
      await persist(q,source.person,state)
      await audit(q,source.person,{agent:'bridge'},'scheduled_link','allowed',state.revision)
    })
  }
  // Private invocation only. A one-use nonce cannot mint a second session.
  async function scheduled(subject, nonce, deadline, cue, revision) {
    requireThat(flags.scheduledVoice === true && flags.pilotSubject === subject && Date.now() < deadline)
    const c = await tx(async q => {
      const binding = await lookup(q, { tenant: 'scheduled_voice', profile: subject }, false)
      const [owner] = await q("select * from shared_memory.links where person=$1 and tenant='consumer'", [binding.person])
      requireThat(owner && binding.owner_account === owner.owner_account &&
        binding.verified_by === 'verified-device' && Date.parse(binding.expires_at) > Date.now())
      await q(`insert into shared_memory.sessions(id,person,tenant,channel,actor,role,method,expires_at)
        values ($1,$2,'consumer','voice',$3,'self','verified-device',to_timestamp($4/1000.0))`,
        [nonce, owner.person, owner.owner_account, deadline])
      return { tenant:'consumer', actor:owner.owner_account, profile:owner.profile,
        role:'self', agent:'brain_coach', channel:'voice', audience:'private',
        session:nonce, scheduledSubject:subject }
    })
    try {
      const fact=cue && scheduledFact(cue)
      requireThat(!cue || fact)
      const result = await run(c, fact ? {...fact, revision} : {op:'recall'})
      return { revision:result.revision, cue:result.facts?.map(preferenceCode).find(Boolean) ?? null }
    } finally { await revokeSession(nonce) }
  }
  // Internal identity bridge only. Never expose link or verify to an end user or a model.
  async function link(owner, care, options) {
    requireThat(
      owner.tenant === 'consumer' &&
        care.tenant !== 'consumer' && care.tenant !== 'scheduled_voice' &&
        options?.method &&
        options.expires &&
        Date.parse(options.expires) > Date.now(),
    )
    return tx(async (q) => {
      const source = await lookup(q, owner, false)
      requireThat(source.owner_account === owner.actor)
      const state = await load(q, source.person)
      await provision(q, care, source.person, options)
      await q(
        'update shared_memory.links set export_ok=true,import_ok=true where person=$1 and tenant=$2',
        [source.person, 'consumer'],
      )
      state.revision++
      await persist(q, source.person, state)
      await audit(
        q,
        source.person,
        { agent: 'bridge' },
        'link',
        'allowed',
        state.revision,
      )
    })
  }
  async function verify(c, method) {
    requireThat(
      ['independent', 'staff-assisted', 'verified-device'].includes(method) &&
        ['voice', 'whatsapp', 'phone', 'tablet', 'care'].includes(c.channel),
    )
    return tx(async (q) => {
      const l = await lookup(q, c, false)
      requireThat(
        c.role === 'self' ? l.owner_account === c.actor : c.assigned === true,
      )
      const id = randomUUID()
      await q(
        `insert into shared_memory.sessions(id,person,tenant,channel,actor,role,method,expires_at)
        values ($1,$2,$3,$4,$5,$6,$7,now()+interval '5 minutes')`,
        [id, l.person, c.tenant, c.channel, c.actor, c.role, method],
      )
      return id
    })
  }
  const revokeSession = (id) =>
    tx((q) =>
      q('update shared_memory.sessions set revoked_at=now() where id=$1', [id]),
    )
  async function unlink(tenant, profile) {
    return tx(async (q) => {
      const link = await lookup(q, { tenant, profile }, false)
      const state = await load(q, link.person)
      await q(
        'update shared_memory.links set revoked_at=now() where tenant=$1 and profile=$2',
        [tenant, profile],
      )
      await q(
        'update shared_memory.sessions set revoked_at=now() where tenant=$1 and person=$2',
        [tenant, link.person],
      )
      if (tenant==='consumer') delete state.ideaHistory
      if (tenant==='scheduled_voice') state.scheduledVoice=null
      state.grants = state.grants.filter((g) => g.tenant !== tenant)
      state.revision++
      await persist(q, link.person, state)
      await audit(
        q,
        link.person,
        { agent: 'bridge' },
        'unlink',
        'allowed',
        state.revision,
      )
    })
  }
  async function work(owner = null) {
    if (!provider) return false
    const job = await tx(async (q) => {
      const [row] = await q(
        `select id,state from shared_memory.people where due_at<=now()
        and ($1::text is null or id in (select person from shared_memory.links where tenant='consumer' and profile=$1 and owner_account=$2 and revoked_at is null))
          order by due_at limit 1 for update skip locked`,
        [owner?.profile || null, owner?.actor || null],
      )
      if (!row) return
      const { id, state } = row,
        links = await linksFor(q, id)
      expire(state)
      const item = state.items
        .filter(
          (i) =>
            waiting(i) &&
            (!i.lease || i.lease < Date.now()) &&
            (!i.retry || i.retry < Date.now()) &&
            (i.stage !== 'queued' ||
              (flags.write &&
                state.status === 'on' &&
                liveSource(links, i) &&
                eligible(flags, i.tenant, i.category) &&
                (i.source === 'dashboard' || flags.agents.includes(i.source)))),
        )
        .sort((a, b) => Number(b.deleted) - Number(a.deleted))[0]
      if (!item) {
        await persist(q, id, state, 5)
        return
      }
      const token = randomUUID()
      item.lease = Date.now() + 60000
      item.token = token
      const stage = item.stage
      if (stage === 'queued') item.stage = 'reconcile'
      await persist(q, id, state)
      return { id, item: { ...item, stage } }
    })
    if (!job) return false
    const result = await provider.sync(job.item).catch(() => null)
    await tx(async (q) => {
      const state = await load(q, job.id)
      const item = state.items.find((i) => i.id === job.item.id)
      if (!item || item.token !== job.item.token) return
      delete item.token
      delete item.lease
      if (result) Object.assign(item, result)
      if (item.deleted && ['ready', 'skipped', 'queued'].includes(item.stage))
        item.stage = item.ids.length ? 'removing' : 'removed'
      if (
        !result ||
        ['event', 'reconcile', 'queued'].includes(item.stage) ||
        (item.stage === 'indexing' && job.item.stage === 'indexing')
      ) {
        item.attempts = (item.attempts || 0) + 1
        item.retry =
          Date.now() + Math.min(300000, 1000 * 2 ** Math.min(9, item.attempts))
      } else delete item.retry
      await persist(q, job.id, state)
      await audit(
        q,
        job.id,
        { agent: 'worker' },
        'sync',
        result ? item.stage : 'failed',
        state.revision,
      )
    })
    return true
  }
  const checkin = checkinAccess({tx,flags,provider,lookup,load,linksFor,persist,audit,expire})
  return { checkin, run, work, link, verify, revokeSession, unlink, scheduled, bindScheduled }
}
