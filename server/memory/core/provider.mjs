import {
  projectSettings,
  metadata,
  isCatalog,
  definitions,
  providerCategory,
} from './catalog.mjs'
import { requireThat } from './policy.mjs'
const valid = (id) =>
  typeof id === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(id)
export function mem0(key, send = fetch) {
  const call = async (path, body, method = 'POST') => {
    requireThat(key)
    const result = await send('https://api.mem0.ai/' + path, {
      method,
      headers: {
        Authorization: 'Token ' + key,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(6000),
      redirect: 'error',
      body: body ? JSON.stringify(body) : undefined,
    })
    if (method === 'DELETE' && (result.ok || result.status === 404)) return
    if (!result.ok) throw Error('provider_unavailable')
    return result.json()
  }
  return providerFromApi((path, method, body) => call(path, body, method))
}
export function providerFromApi(api) {
  const call = (path, body, method = 'POST') =>
    api(path, method, body ?? undefined)
  async function inventory(alias, consume) {
    requireThat(valid(alias))
    for (let page = 1; page <= 1000; page++) {
      const data = await call('v3/memories/?page=' + page + '&page_size=100', {
        filters: { user_id: alias },
      })
      requireThat(Array.isArray(data.results))
      const rows = data.results.filter(
        (r) => valid(r.id) && (!r.user_id || r.user_id === alias),
      )
      await consume(rows)
      if (!data.next) return
    }
    throw Error('inventory_incomplete')
  }
  return {
    inventory,
    async search(alias, agent, query) {
      const data = await call('v3/memories/search/', {
        filters: { user_id: alias },
        query:
          query || agent + ' relevant communication preferences and routines',
        top_k: 10,
      })
      return data.results
        .filter((r) => valid(r.id) && (!r.user_id || r.user_id === alias))
        .map((r) => r.id)
    },
    async sync(job) {
      if (job.stage === 'removing') {
        let targets = job.ids
        if (job.conversational) {
          const current = new Set()
          await inventory(job.alias, (rows) =>
            rows.forEach((row) => {
              if (row.metadata?.vyva_operation === job.id) current.add(row.id)
            }),
          )
          targets = [...current]
        }
        for (const id of targets) {
          requireThat(valid(id))
          await call('v1/memories/' + id + '/', null, 'DELETE')
        }
        return { stage: 'removed', ids: [] }
      }
      // Ambiguous timeout after sending: reconcile by operation ID instead of resending.
      if (job.stage === 'reconcile' || job.stage === 'indexing') {
        const ids = []
        await inventory(job.alias, (rows) =>
          ids.push(
            ...rows
              .filter((r) => r.metadata?.vyva_operation === job.id)
              .map((r) => r.id),
          ),
        )
        if (ids.length) return { stage: 'ready', ids }
        if (job.stage === 'indexing')
          return { stage: (job.attempts || 0) >= 6 ? 'skipped' : 'indexing' }
        return { stage: 'reconcile' }
      }
      const result = job.event
        ? await call('v1/event/' + job.event + '/', null, 'GET')
        : await call('v3/memories/add/', {
            user_id: job.alias,
            infer: job.conversational === true,
            ...(job.expires
              ? {
                  expiration_date: new Date(Date.parse(job.expires) + 86399999)
                    .toISOString()
                    .slice(0, 10),
                }
              : {}),
            ...(job.conversational
              ? {
                  custom_instructions: projectSettings.custom_instructions,
                  custom_categories: [
                    {
                      [providerCategory(job.category)]:
                        definitions[job.category][0],
                    },
                  ],
                }
              : {}),
            messages: [{ role: 'user', content: job.text }],
            metadata: isCatalog(job.category)
              ? metadata(job)
              : { vyva_operation: job.id },
          })
      if (['PENDING', 'RUNNING', 'PROCESSING'].includes(result.status)) {
        const event = result.event_id || job.event
        requireThat(valid(event))
        return { stage: 'event', event }
      }
      if (job.conversational && result.status === 'FAILED')
        return { stage: 'skipped' }
      // Never associate a deduplicated or updated ID with a different source operation.
      if (job.conversational) return { stage: 'indexing' }
      if (result.status === 'FAILED') return { stage: 'reconcile' }
      const entries = Array.isArray(result) ? result : result.results
      const ids = entries?.map((r) => r.id ?? r.memory_id)
      if (!ids?.length || !ids.every(valid)) return { stage: 'reconcile' }
      return { stage: 'ready', ids: [...new Set(ids)] }
    },
  }
}
