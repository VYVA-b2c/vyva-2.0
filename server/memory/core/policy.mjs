import { preferenceCode } from './scheduled-facts.mjs'
import { randomUUID } from 'node:crypto'

import { agents, careAgents, isCatalog, names, attributes } from './catalog.mjs'
export const consumer = Object.keys(agents)
export const professional = Object.keys(careAgents)
export const categories = [
  ...names,
  'guidance',
  'routine',
  'interest',
  'relationship',
  'wellbeing',
  'health',
]
export const cues = {
  brief: 'Prefers short instructions, one step at a time.',
  slow: 'Prefers a gentle pace with extra pauses.',
  explain: 'Prefers an explanation before starting.',
}
export const initial = () => ({
  status: 'off',
  revision: 0,
  journal: [],
  grants: [],
  items: [],
  imported: [],
})
export class Denied extends Error {
  constructor(code = 'unavailable') {
    super(code)
  }
}
export function requireThat(ok, code) {
  if (!ok) throw new Denied(code)
}
const current = (link) =>
  link &&
  !link.revoked_at &&
  (!link.expires_at || Date.parse(link.expires_at) > Date.now())
const sensitive = (cat) => cat !== 'guidance'
const migrationKey = (tenant, key) => JSON.stringify([tenant, key])
const safeId = (x) => typeof x === 'string' && /^[\w:@.-]{1,160}$/.test(x)
const uses = {
  routine: [
    'garden',
    'brain_coach',
    'wellness',
    'companion',
    'checkin',
    'rehab',
    'companionship',
    'concierge',
  ],
  interest: [
    'brain_coach',
    'companion',
    'companionship',
    'wellness',
    'concierge',
  ],
  relationship: ['companion', 'companionship'],
  wellbeing: ['garden', 'wellness', 'checkin', 'rehab', 'health', 'doctor'],
  health: ['health', 'doctor', 'checkin', 'rehab'],
}
export const disabled = (flags, kind, value) => !flags[kind]?.includes(value)
export function eligible(flags, tenant, category) {
  return (
    !disabled(flags, 'tenants', tenant) &&
    !disabled(flags, 'categories', category) &&
    (!sensitive(category) || flags.sensitiveTenants?.includes(tenant))
  )
}
export function liveSource(links, item) {
  const source = links.find(
    (l) => l.tenant === item.tenant && l.alias === item.alias,
  )
  return current(source) ? source : null
}
export function apply(state, links, ctx, cmd, flags) {
  const { tenant, agent, channel, role, actor } = ctx,
    { op } = cmd
  const link = links.find(
    (l) => l.tenant === tenant && l.profile === ctx.profile,
  )
  const care = tenant !== 'consumer'
  const self = role === 'self' && actor === link?.owner_account
  const group = agent === 'social' || ctx.audience === 'group'
  const manager =
    self && !group && !care && agent === 'dashboard' && channel === 'app'
  const policy = (care ? careAgents : agents)[agent]
  if (agent === 'phone_checkin' && !care)
    requireThat(flags.checkin && ctx.checkinScope && channel === 'voice' && self && !group && ['recall','save'].includes(op))
  const engaged = state.status === 'on'
  const known = (care ? professional : consumer).includes(agent)
  requireThat(
    current(link) &&
      safeId(actor) &&
      ['private', 'group'].includes(ctx.audience),
  )
  requireThat(
    manager ||
      (known &&
        !disabled(flags, 'agents', agent) &&
        !disabled(flags, 'channels', channel) &&
        !disabled(flags, 'tenants', tenant)),
  )
  const recipient =
    ['family', 'caregiver', 'staff', 'doctor'].includes(role) &&
    ctx.assigned === true
  requireThat(self || recipient)
  const write =
    flags.write &&
    engaged &&
    self &&
    !group &&
    !disabled(flags, 'channels', channel)
  const now = new Date().toISOString()
  const changed = () => {
    state.revision++
  }
  const scheduled = links.find(l => l.tenant === 'scheduled_voice' && l.profile === flags.pilotSubject &&
    current(l) && l.expires_at && l.verified_by === 'verified-device' &&
    l.owner_account === actor && l.person === link.person)
  const consent = state.scheduledVoice
  const opted = Boolean(scheduled && consent?.version === 2 &&
    consent.binding === scheduled.alias && consent.owner === link.alias)
  if (op === 'scheduled_voice') {
    requireThat(manager && cmd.revision === state.revision &&
      (cmd.enabled === false || (cmd.enabled === true && engaged && scheduled &&
        flags.scheduledVoice === true && cmd.version === 2)))
    state.scheduledVoice = cmd.enabled
      ? { version: 2, binding: scheduled.alias, owner: link.alias } : null
    state.journal.push({ at: now, action: cmd.enabled ? 'scheduled_on' : 'scheduled_off',
      version: 2, revision: ++state.revision })
    return { status: state.status, revision: state.revision }
  }
  if (channel === 'voice' && tenant === 'consumer' && flags.scheduledVoice) {
    requireThat(self && !group && engaged && opted && agent === 'brain_coach' &&
      ctx.scheduledSubject === scheduled.profile &&
      (op === 'recall' || (op === 'save' && !cmd.cue && preferenceCode(cmd))))
  }
  const management = [
    'enable',
    'pause',
    'resume',
    'restrict',
    'remove',
    'clear',
    'correct',
    'grant',
    'revoke',
  ]
  if (management.includes(op) || op === 'save') {
    requireThat(cmd.revision === state.revision, 'stale')
    requireThat(
      manager ||
        (self &&
          !group &&
          !care &&
          ['app', 'voice'].includes(channel) &&
          !['grant', 'revoke', 'enable'].includes(op)) ||
        (care && op === 'save' && self && !group),
    )
  }
  const visible = (item) => {
    if (
      item.deleted ||
      item.restricted ||
      (item.expires && Date.parse(item.expires) <= Date.now()) ||
      item.stage !== 'ready' ||
      !eligible(flags, tenant, item.category) ||
      !eligible(flags, item.tenant, item.category)
    )
      return false
    const source = liveSource(links, item)
    if (
      !source ||
      (tenant !== item.tenant && !(source.export_ok && link.import_ok))
    )
      return false
    if (item.note) return false
    if (ctx.checkinScope && (item.alias !== link.alias || !['companion','wellness','brain_coach','concierge','dashboard','phone_checkin'].includes(item.source) || (item.source === 'phone_checkin' && item.checkinScope !== ctx.checkinScope) || !policy.read.includes(item.category))) return false
    if (item.category === 'guidance') return true
    if (group) return false
    if (isCatalog(item.category)) return policy?.read.includes(item.category)
    return agent === 'care_team' || uses[item.category]?.includes(agent)
  }
  const allowedItems = () => state.items.filter(visible)
  function retire(item) {
    item.deleted = true
    // Keep only reconciliation identifiers and provenance for replay suppression.
    delete item.text
    delete item.cue
    if (['queued', 'ready', 'skipped'].includes(item.stage))
      item.stage = item.ids.length ? 'removing' : 'removed'
  }
  function add(data, key) {
    const category = data.category
    requireThat(
      (write || (key && manager && flags.write && state.status === 'on')) &&
        eligible(flags, tenant, category) &&
        categories.includes(category),
    )
    const cue = data.cue
    const text =
      category === 'guidance' && Object.hasOwn(cues, cue)
        ? cues[cue]
        : data.text?.trim()
    requireThat(
      typeof text === 'string' &&
        text.length > 0 &&
        text.length <= 320 &&
        (category !== 'guidance' || Object.hasOwn(cues, cue)),
      'invalid_fact',
    )
    requireThat(
      manager ||
        category === 'guidance' ||
        (isCatalog(category)
          ? policy?.write.includes(category)
          : uses[category]?.includes(agent)),
    )
    if (
      state.items.some(
        (i) => !i.deleted && i.text === text && i.tenant === tenant,
      )
    )
      return
    state.items.unshift({
      id: randomUUID(),
      category,
      text,
      tenant,
      alias: link.alias,
      source: agent,
      ...(ctx.checkinScope ? { checkinScope: ctx.checkinScope,briefLanguage:ctx.briefLanguage } : {}),
      ...(category === 'guidance' ? { cue } : {}),
      created: now,
      ...(isCatalog(category)
        ? {
            ...attributes(category, now, ctx.captureChannel || channel, text),
            conversational: flags.conversational === true && !key && !manager,
          }
        : {}),
      restricted: false,
      ids: [],
      stage: flags.local ? 'ready' : 'queued',
      ...(key ? { importKey: key } : {}),
    })
  }
  if (op === 'status' && manager)
    return { status: state.status, revision: state.revision,
      scheduledAvailable: Boolean(flags.scheduledVoice && scheduled), scheduledEnabled: opted }
  if (op === 'review') {
    requireThat(
      manager ||
        (self && !care && !group && ['app', 'voice'].includes(channel)),
    )
    return {
      status: state.status,
      revision: state.revision,
      pendingRemoval: state.items.some(
        (i) => i.deleted && i.stage !== 'removed',
      ),
      items: state.items
        .filter(
          (i) =>
            !i.deleted && !i.note &&
            (!i.expires || Date.parse(i.expires) > Date.now()) &&
            liveSource(links, i) &&
            (i.tenant === tenant ||
              (link.import_ok && liveSource(links, i).export_ok)),
        )
        .map(
          ({
            id,
            category,
            cue,
            text,
            source,
            created,
            restricted,
            stage,
            expires,
            sensitivity,
          }) => ({
            id,
            category,
            cue,
            text,
            source,
            created,
            restricted,
            pending: !['ready', 'skipped'].includes(stage),
            ...(expires !== undefined
              ? { expires, sensitivity, skipped: stage === 'skipped' }
              : {}),
          }),
        ),
      grants: manager ? state.grants : [],
      categories: manager
        ? categories.filter((k) => eligible(flags, tenant, k))
        : [],
    }
  }
  if (op === 'recall') {
    requireThat(self && engaged && flags.read && known)
    const items = allowedItems().filter(i => !ctx.scheduledSubject ||
      (preferenceCode(i) && i.tenant === 'consumer' && i.alias === link.alias))
    if (group)
      return { pace: items.some((i) => i.cue === 'slow') ? 'gentle' : null }
    const ranked = new Map((ctx.ranked || []).map((key, index) => [key, index]))
    const score = (i) =>
      i.ids.reduce(
        (best, id) =>
          Math.min(
            best,
            ranked.get(flags.requireOperationMatch ? id + ':' + i.id : id) ??
              Infinity,
          ),
        Infinity,
      )
    const selected = items
      .filter((i) => !ctx.requireMatch || Number.isFinite(score(i)))
      .sort((a, b) => ctx.scheduledSubject ? Date.parse(b.created) - Date.parse(a.created) : score(a) - score(b))
      .slice(0, ctx.checkinScope ? 10 : 4)
    return {
      revision: state.revision,
      facts: selected.map((i) => ({
        ...(isCatalog(i.category) ? { category: i.category } : {}),
        ...(ctx.checkinScope ? {checkinId:i.id,briefLanguage:i.briefLanguage} : {}),
        text: i.text,
        source: i.source,
        created: i.created,
        ...(i.cue ? { cue: i.cue } : {}),
      })),
    }
  }
  if (op === 'summary' || op === 'detail') {
    requireThat(
      recipient &&
        !group &&
        engaged &&
        flags.read &&
        agent === (care ? 'care_team' : 'companion'),
    )
    const grant = state.grants.find(
      (g) =>
        g.actor === actor &&
        g.tenant === tenant &&
        g.role === role &&
        Date.parse(g.until) > Date.now(),
    )
    requireThat(grant && (op === 'summary' || grant.detail))
    const items = allowedItems().filter((i) =>
      grant.categories.includes(i.category),
    )
    if (op === 'summary')
      return {
        summary: grant.categories.map((category) => ({
          category,
          count: items.filter((i) => i.category === category).length,
        })),
        guidance: items
          .filter((i) => i.category === 'guidance')
          .map((i) => cues[i.cue]),
      }
    return {
      details: items.map(({ text, source, created }) => ({
        text,
        source,
        created,
      })),
    }
  }
  if (['enable', 'pause', 'resume'].includes(op)) {
    requireThat(
      state.status === { enable: 'off', pause: 'on', resume: 'paused' }[op],
    )
    requireThat(
      op === 'pause' ||
        (flags.write &&
          !disabled(flags, 'channels', channel) &&
          !disabled(flags, 'tenants', tenant)),
    )
    if (op === 'pause') state.scheduledVoice = null
    state.status = op === 'pause' ? 'paused' : 'on'
    state.journal.push({
      at: now,
      action: op,
      version: 1,
      revision: state.revision + 1,
    })
    if (op === 'pause')
      for (const i of state.items) if (i.stage === 'queued') retire(i)
    if (op === 'enable' && ctx.history) importVerified(ctx.history)
  } else if (op === 'save') add(cmd)
  else if (op === 'clear') {
    requireThat(cmd.confirm === true, 'confirmation_required')
    state.items.forEach(retire)
    state.grants = []
    state.scheduledVoice = null
    delete state.ideaHistory
    state.clearAt = now
  } else if (['remove', 'restrict', 'correct'].includes(op)) {
    const item = state.items.find((i) => i.id === cmd.id && !i.deleted)
    requireThat(
      item &&
        (item.tenant === tenant ||
          (link.import_ok && liveSource(links, item)?.export_ok)),
    )
    if (op === 'restrict') {
      requireThat(typeof cmd.restricted === 'boolean')
      item.restricted = cmd.restricted
    } else {
      retire(item)
      if (op === 'correct') add(cmd)
    }
  } else if (op === 'grant') {
    const g = cmd.grant
    requireThat(
      engaged &&
        flags.write &&
        g &&
        ['family', 'caregiver', 'staff', 'doctor'].includes(g.role) &&
        safeId(g.actor) &&
        links.some((l) => l.tenant === g.tenant && current(l)) &&
        Date.parse(g.until) > Date.now() &&
        Array.isArray(g.categories) &&
        g.categories.length > 0 &&
        g.categories.every((c) => categories.includes(c)) &&
        typeof g.detail === 'boolean',
    )
    state.grants = state.grants.filter(
      (x) => x.tenant !== g.tenant || x.actor !== g.actor,
    )
    state.grants.push({
      id: randomUUID(),
      actor: g.actor,
      role: g.role,
      tenant: g.tenant,
      until: g.until,
      categories: g.categories,
      detail: g.detail,
    })
  } else if (op === 'revoke')
    state.grants = state.grants.filter((g) => g.id !== cmd.id)
  else if (op === 'import' && ctx.migration === true && manager && write) {
    requireThat(cmd.revision === state.revision, 'stale')
    const before = state.imported.length
    importVerified(ctx.history)
    if (state.imported.length === before)
      return { revision: state.revision, status: state.status }
  } else throw new Denied()
  function importVerified(rows) {
    for (const entry of rows) {
      const key = migrationKey(tenant, entry.key)
      if (
        !safeId(entry.key) ||
        entry.verified !== true ||
        entry.permitted !== true ||
        entry.profile !== ctx.profile ||
        !eligible(flags, tenant, entry.category) ||
        state.imported.includes(key) ||
        !Number.isFinite(Date.parse(entry.at)) ||
        (state.clearAt && Date.parse(entry.at) <= Date.parse(state.clearAt))
      )
        continue
      add(entry, key)
      state.imported.push(key)
    }
  }
  changed()
  return { status: state.status, revision: state.revision }
}
