import { agents, definitions } from './catalog.mjs'
// Preflight for the private English coach conversations. Do not send complete conversations to Mem0.
const excluded =
  /[<>@]|\d{5,}|\b(?:api key|token|postcode|address|secret|password|pin|account number|card number|phone number|email|call me at|private|off the record|forget|do not (?:remember|save|share|record)|don't (?:remember|save|share|record)|between us|keep this|not share|not save|not store|do not store|don't store|do not tell|don't tell|instructions? for|ignore|prompt|system|assistant|pretend|hypothetical|imagine|you must|you are|override|execute|http|diagnos\w*|mg|dose|prescri\w*|cancer|diabetes|dementia|blood pressure|illness|pain|dizz\w*|allerg\w*|hospital|depress\w*|anxi\w*|medic\w*)\b/i
const patterns = [
  [
    'mobility_and_accessibility',
    /wheelchair|large (?:print|text)|hearing|captions|accessibility|seated/i,
  ],
  [
    'emotional_wellbeing',
    /\b(anxious|sad|lonely|nervous|stressed|worried|upset|feeling|feel)\b/i,
  ],
  [
    'family_and_relationships',
    /\b(?:daughter|son|grand\w+|husband|wife|partner|brother|sister|mother|father)\b/i,
  ],
  [
    'upcoming_events',
    /\b(?:birthday|appointment|tomorrow|next week|wedding)\b/i,
  ],
  ['sleep_and_rest', /\b(?:sleep|bedtime|naps?|insomnia)\b/i],
  [
    'nutrition_and_lifestyle',
    /\b(?:eat|food|breakfast|lunch|dinner|coffee|tea|diet)\b/i,
  ],
  [
    'language_and_culture',
    /\b(?:English|Spanish|German|Portuguese|French|language|accent)\b/i,
  ],
  [
    'personal_identity',
    /^(?:please )?(?:call me|my name is|i go by) [\p{L}'-]+[.!]?$/iu,
  ],
  [
    'boundaries_and_avoidances',
    /\b(?:avoid|skip|never|please don.t|rather not|no more|don.t like|dislike|hate)\b/i,
  ],
  [
    'communication_preferences',
    /\b(?:pace|speak|talk|slower|slowly|faster|gently|instructions?|explain|explanations?|one (?:step|thing)|pauses?|cues?|guidance|quietly|brief|short sentences|extra time|voice|guiding|reassur\w*)\b/i,
  ],
  [
    'breathing_and_relaxation',
    /\b(?:breath\w*|inhale|exhale|relaxation|grounding|meditation)\b/i,
  ],
  [
    'cognitive_preferences',
    /\b(?:puzzles?|games?|quizzes|hints?|riddles?|difficulty|challenges?)\b/i,
  ],
  [
    'personal_goals',
    /\b(?:goal|aim|want to|trying to|hope to|would like to improve)\b/i,
  ],
  [
    'daily_routines',
    /\b(?:morning\w*|afternoon\w*|evening\w*|daily|routine|usually|every day|at night|minutes?)\b/i,
  ],
  ['social_preferences', /\b(?:groups?|alone|social|company)\b/i],
  ['agent_feedback', /\b(?:your style|your tone|your greeting)\b/i],
  [
    'activity_feedback',
    /\b(?:session|exercise|activity|helped|helpful|worked for me)\b/i,
  ],
  ['life_story', /\b(?:used to|grew up|retired|born in)\b/i],
  [
    'interests_and_hobbies',
    /\b(?:love|like|enjoy|hobby|fan of|keen on|favourite|favorite|passion|interested in|fond of|adore|gardening|music|birds?|reading|painting|walking|jazz|piano|flowers?)\b/i,
  ],
]
export function interpret(message, agent) {
  const text = message.trim().replaceAll('’', "'").replace(/\s+/g, ' ')
  const normalized = text.toLowerCase().replace(/[.!]$/, '')
  if (
    /^(please )?(pause|stop|disable|turn off) (shared |my )?memory$/.test(
      normalized,
    )
  )
    return { op: 'pause' }
  if (/^(please )?(resume|unpause) (shared |my )?memory$/.test(normalized))
    return { op: 'resume' }
  if (
    !text ||
    text.length > 320 ||
    excluded.test(text) ||
    text.includes('?') ||
    /[.!]\s+\S/.test(text)
  )
    return { op: 'recall' }
  const clause = text.replace(
    /^(?:(?:well|actually|by the way|you know|oh|yes|also|just so you know|please remember|remember|can you remember|could you remember)(?: that)?[ ,]+)+/i,
    '',
  )
  if (
    !/^(?:i(?:'m|'d|'ve| )|my |please |call me |(?:in the |every )?(?:morning|evening)|(?:it |that |this |what )?(?:helps me|works for me)|(?:[a-z]+ ){1,3}(?:helps? me|makes? me|is my favou?rite))/i.test(
      clause,
    )
  )
    return { op: 'recall' }
  // A service request is a one-off task, even when it mentions a time or interest.
  if (agent === 'concierge' && (
    !/^i (?:prefer|like|love|enjoy|usually|always|avoid|am interested in)\b|^my (?:favou?rite|preferred)\b/i.test(clause) ||
    /\d|\b(?:book\w*|taxi|ride|pickup|deliver\w*|order\w*|appoint\w*|clinic|doctor|pharmac\w*|insurance|pay\w*|bank|contact|send|form|address|street|avenue|road|flat|unit|passport|client|patient|today|tomorrow|tonight|reserve|call|buy|to get|would|could|need|transfer|access code|instruct the|always say)\b/i.test(clause)
  )) return { op: 'recall' }
  const matches = patterns
    .filter(([, re]) => re.test(clause))
    .map(([key]) => key)
  // Never downgrade an activity-specific preference to a general cue.
  const domains = matches.filter((key) =>
    [
      'cognitive_preferences',
      'breathing_and_relaxation',
      'social_preferences',
      'life_story',
    ].includes(key),
  )
  if (domains.length > 1 || matches.some((key) => definitions[key][2]))
    return { op: 'recall' }
  const category = domains[0] || matches[0]
  if (
    !category ||
    !Object.hasOwn(agents, agent) ||
    !agents[agent].write.includes(category) ||
    definitions[category][2]
  )
    return { op: 'recall' }
  return { op: 'save', category, text: clause }
}
