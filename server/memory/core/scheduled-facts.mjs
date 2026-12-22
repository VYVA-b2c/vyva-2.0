import { interpret } from './conversation.mjs'

// Only canonical, reviewed preferences. Apply the same parser as private B2C chat.
// Never send an arbitrary memory, provider response or utterance to the worker.
const phrases = new Map([
  [
    "slow",
    "I prefer a gentle pace"
  ],
  [
    "brief",
    "I prefer short instructions"
  ],
  [
    "explain",
    "I prefer explanations before starting"
  ],
  [
    "music",
    "I enjoy music"
  ],
  [
    "gardening",
    "I enjoy gardening"
  ],
  [
    "reading",
    "I enjoy reading"
  ],
  [
    "puzzles",
    "I enjoy puzzles"
  ],
  [
    "morning",
    "I prefer mornings"
  ],
  [
    "goal",
    "My goal is to practise regularly"
  ],
  [
    "tone",
    "I like your tone"
  ],
  [
    "examples",
    "I find examples helpful"
  ]
])
export function scheduledFact(code) {
  const text = phrases.get(code)
  if (!text) return
  const parsed = interpret(text,'brain_coach')
  return parsed.op === 'save' ? parsed : undefined
}
const normalize = s => String(s).trim().replace(/[.!]$/,'').toLowerCase()
export function preferenceCode(item) {
  if (item.cue && ['slow','brief','explain'].includes(item.cue) &&
      (!item.category || item.category==='guidance')) return item.cue
  for (const [code,text] of phrases) {
    if (normalize(text)!==normalize(item.text)) continue
    const fact=scheduledFact(code)
    if (fact && fact.category===item.category) return code
  }
}
