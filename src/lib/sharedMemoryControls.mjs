// Shared by the pilot and authenticated app. No transcript storage or LLM action parsing.
const copy = {
  en: 'My Memories|Off|On|Paused|VYVA can save preferences and routines you share in private coach conversations using Mem0. Voice calls use ElevenLabs. Pause or delete memories at any time.|Turn on shared memory|Pause memory|Resume memory|Forget all|Permanently delete all shared memories? Your care records and activity history will stay.|Short instructions|Gentle pace|Explain first|Forget|Keep private|Allow sharing|Change|Pending|Removal pending|Memory unavailable. You can continue without it.|No shared memories yet.|Save a preference|Try Brain Coach|One step at a time. Ready to play?|Welcome. Shall we try a matching game together?|Your agent can use these preferences in private sessions.|Close|Shared memory updated.|Permissions|Revoke|Confirm|Forget this memory?|Only use fictional information in this test.|Review what VYVA remembers|Saved|Show details',
  de: 'Meine Erinnerungen|Aus|An|Pausiert|VYVA kann Vorlieben und Routinen aus privaten Gesprächen mit Ihren Coaches bei Mem0 speichern. Sprachanrufe nutzen ElevenLabs. Sie können jederzeit pausieren oder Erinnerungen löschen.|Erinnerungen aktivieren|Pausieren|Fortsetzen|Alles vergessen|Alle geteilten Erinnerungen löschen? Pflegeakten und Aktivitäten bleiben erhalten.|Kurze Anleitungen|Sanftes Tempo|Zuerst erklären|Vergessen|Privat halten|Teilen erlauben|Ändern|Ausstehend|Löschung ausstehend|Derzeit nicht verfügbar. Sie können ohne Erinnerungen fortfahren.|Noch keine Erinnerungen.|Vorliebe speichern|Brain Coach testen|Schritt für Schritt. Bereit?|Willkommen. Wollen wir ein Zuordnungsspiel versuchen?|Diese Vorlieben gelten für private Gespräche.|Schließen|Erinnerungen aktualisiert.|Berechtigungen|Widerrufen|Bestätigen|Diese Erinnerung löschen?|Bitte nur erfundene Angaben verwenden.|Erinnerungen prüfen|Gespeichert|Details anzeigen',
  es: 'Mis recuerdos|Desactivado|Activado|En pausa|VYVA puede guardar en Mem0 preferencias y rutinas de sus conversaciones privadas con los asistentes. Las llamadas usan ElevenLabs. Puede pausar o borrar recuerdos en cualquier momento.|Activar memoria compartida|Pausar|Reanudar|Olvidar todo|¿Borrar todos los recuerdos compartidos? Se conservarán el historial de actividades y los registros de atención.|Instrucciones breves|Ritmo suave|Explicar primero|Olvidar|Mantener privado|Permitir compartir|Cambiar|Pendiente|Eliminación pendiente|Memoria no disponible. Puede continuar sin ella.|Aún no hay recuerdos.|Guardar preferencia|Probar Brain Coach|Paso a paso. ¿Empezamos?|Le damos la bienvenida. ¿Probamos un juego de parejas?|Sus agentes pueden usar estas preferencias en privado.|Cerrar|Memoria actualizada.|Permisos|Revocar|Confirmar|¿Olvidar este recuerdo?|Utilice solo información ficticia.|Revisar recuerdos|Guardado|Mostrar detalles',
  fr: 'Mes souvenirs|Désactivée|Activée|En pause|VYVA peut enregistrer dans Mem0 vos préférences et habitudes confiées en privé à vos coachs. Les appels utilisent ElevenLabs. Vous pouvez suspendre ou supprimer vos souvenirs à tout moment.|Activer la mémoire partagée|Suspendre|Reprendre|Tout oublier|Supprimer tous les souvenirs partagés ? Vos dossiers de soins et votre historique restent intacts.|Consignes courtes|Rythme doux|Expliquer avant|Oublier|Garder privé|Autoriser le partage|Modifier|En attente|Suppression en cours|Mémoire indisponible. Vous pouvez continuer sans elle.|Aucun souvenir.|Enregistrer une préférence|Essayer Brain Coach|Une étape à la fois. On commence ?|Bienvenue. On essaie un jeu de paires ?|Vos assistants peuvent utiliser ces préférences en privé.|Fermer|Mémoire mise à jour.|Autorisations|Révoquer|Confirmer|Oublier ce souvenir ?|Utilisez des données fictives uniquement.|Consulter les souvenirs|Enregistré|Afficher les détails',
  pt: 'As minhas memórias|Desativada|Ativada|Em pausa|A VYVA pode guardar no Mem0 as preferências e rotinas que partilha em privado com os assistentes. As chamadas usam a ElevenLabs. Pode pausar ou apagar memórias a qualquer momento.|Ativar memória partilhada|Pausar|Retomar|Esquecer tudo|Apagar todas as memórias partilhadas? Os registos de cuidados e atividades serão mantidos.|Instruções curtas|Ritmo suave|Explicar primeiro|Esquecer|Manter privado|Permitir partilha|Alterar|Pendente|Remoção pendente|Memória indisponível. Pode continuar sem ela.|Ainda sem memórias.|Guardar preferência|Experimentar Brain Coach|Um passo de cada vez. Vamos começar?|Boas-vindas. Vamos experimentar um jogo de pares?|Os assistentes podem usar estas preferências em privado.|Fechar|Memória atualizada.|Permissões|Revogar|Confirmar|Esquecer esta memória?|Use apenas dados fictícios.|Rever memórias|Guardado|Mostrar detalhes',
}
export const words = (lang) => (copy[lang] || copy.en).split('|')
const keys = ['brief', 'slow', 'explain']
const fields = {
  en: [
    'Add a memory',
    'Routine',
    'Interest',
    'Relationship',
    'Wellbeing',
    'Health',
  ],
  de: [
    'Erinnerung hinzufügen',
    'Gewohnheit',
    'Interesse',
    'Beziehung',
    'Wohlbefinden',
    'Gesundheit',
  ],
  es: [
    'Añadir recuerdo',
    'Rutina',
    'Interés',
    'Relación',
    'Bienestar',
    'Salud',
  ],
  fr: [
    'Ajouter un souvenir',
    'Routine',
    'Intérêt',
    'Relation',
    'Bien-être',
    'Santé',
  ],
  pt: [
    'Adicionar memória',
    'Rotina',
    'Interesse',
    'Relação',
    'Bem-estar',
    'Saúde',
  ],
}
export function guidance(facts) {
  const has = (cue) => facts.some((i) => i.cue === cue)
  return { brief: has('brief'), slow: has('slow'), explain: has('explain') }
}
export function command(message) {
  const s = message
    .toLowerCase()
    .trim()
    .replace(/[.!?…]+$/u, '')
    .replace(/^(please |bitte |por favor |s’il vous plaît )/u, '')
  if (
    /^(pause (shared )?memory|stop remembering( things)?( for now)?|erinnerungen pausieren|pausar memoria|suspendre la mémoire|pausar (a )?memória)$/.test(
      s,
    )
  )
    return { op: 'pause' }
  if (
    /^(resume (shared )?memory|erinnerungen fortsetzen|reanudar memoria|reprendre la mémoire|retomar (a )?memória)$/.test(
      s,
    )
  )
    return { op: 'resume' }
  if (
    /^(what do you remember about me|was weißt du über mich|¿?qué recuerdas de mí|que sais.tu de moi|o que (sabes|lembra) de mim)$/.test(
      s,
    )
  )
    return { op: 'review' }
  if (
    /^(forget (that|everything|all( my)? memories)|vergiss (das|alles)|olvida (eso|todo)|oublie (ça|tout)|esqueça (isso|tudo))$/.test(
      s,
    )
  )
    return { op: 'confirm' }
  if (
    /^(i (prefer|like|want) |i find it easier when you give me |give me |remember (that )?i prefer )?(short(er)? (instructions|directions|cues)|brief instructions)$|^(kurze anleitungen|kurze anweisungen|instrucciones breves|consignes courtes|instruções curtas)$/.test(
      s,
    )
  )
    return { op: 'save', category: 'guidance', cue: 'brief' }
  if (
    /^(i prefer a (gentle|slower) pace|gentle pace|sanftes tempo|ritmo suave|rythme doux)$/.test(
      s,
    )
  )
    return { op: 'save', category: 'guidance', cue: 'slow' }
  if (
    /^(explain first|zuerst erklären|explicar primero|expliquer avant|explicar primeiro)$/.test(
      s,
    )
  )
    return { op: 'save', category: 'guidance', cue: 'explain' }
}
export function controls(host, request, lang, options = {}) {
  const root = host.shadowRoot || host.attachShadow({ mode: 'open' }),
    w = words(lang)
  let stopped = false,
    generation = 0,
    revision,
    pending = false,
    timer
  const el = (parent, tag, text = '', cls = '') => {
    const n = document.createElement(tag)
    n.className = cls
    n.textContent = text
    parent.append(n)
    return n
  }
  root.replaceChildren()
  el(
    root,
    'style',
    ':host{display:block;color:#193e37;font:500 17px/1.48 system-ui}*{box-sizing:border-box}details{border:1px solid #b7d2c9;background:#fffefa;border-radius:20px;overflow:hidden}summary{cursor:pointer;padding:14px 20px;font-weight:650}summary span{float:right;color:#346558;font-size:15px}section{padding:0 20px 18px}button,select{cursor:pointer;font:inherit;color:#154e43;border:1px solid #a6c6bd;background:white;padding:9px 14px;min-height:46px;border-radius:15px;margin:5px 6px 5px 0;max-width:100%}button:hover{background:#e2f1e8}.primary{color:white;background:#185e50}.primary:hover{background:#164a3e}.danger{color:#8f3135;border-color:#dfb3af}p{margin:4px 0 12px}article{padding:14px 0;border-top:1px solid #d5e4dc;margin-top:12px}small{display:block;font-size:15px;color:#49675e}output{display:block;background:#e6f4ec;padding:14px;border-radius:14px;margin-top:10px}output:empty{display:none}strong{display:block;overflow-wrap:anywhere}button:focus-visible,summary:focus-visible{outline:3px solid #ba7300;outline-offset:-3px}',
  )
  const details = el(root, 'details'),
    summary = el(details, 'summary', w[0]),
    badge = el(summary, 'span')
  details.open = options.expanded === true
  const body = el(details, 'section'),
    content = el(body, 'div'),
    feedback = el(body, 'output')
  feedback.setAttribute('aria-live', 'polite')
  const btn = (p, label, fn, cls = '') => {
    const b = el(p, 'button', label, cls)
    b.type = 'button'
    b.onclick = fn
    return b
  }
  const title = (i) => (i.cue ? w[10 + keys.indexOf(i.cue)] : i.text)
  async function refresh(silent = false) {
    const id = ++generation
    try {
      const s = await request({ op: 'review' })
      if (stopped || generation !== id) return
      if (
        silent &&
        s.revision === revision &&
        !s.pendingRemoval &&
        !s.items.some((i) => i.pending) &&
        !pending
      )
        return
      if (revision !== undefined && s.revision !== revision)
        options.invalidate?.()
      pending = s.pendingRemoval || s.items.some((i) => i.pending)
      revision = s.revision
      if (s.recipient) {
        content.replaceChildren()
        options.recipient?.(content)
        return
      }
      badge.textContent = w[{ off: 1, on: 2, paused: 3 }[s.status]]
      content.replaceChildren()
      const on = s.status === 'on'
      el(content, 'p', options.pilot ? w[32] : w[25])
      if (s.status === 'off') el(content, 'p', w[4])
      btn(
        content,
        w[on ? 6 : s.status === 'paused' ? 7 : 5],
        () =>
          change({
            op: on ? 'pause' : s.status === 'paused' ? 'resume' : 'enable',
          }),
        'primary',
      )
      if (s.items.length)
        btn(
          content,
          w[8],
          () => {
            if (confirm(w[9])) void change({ op: 'clear', confirm: true })
          },
          'danger',
        )
      if (s.pendingRemoval) el(content, 'p', w[18])
      if (on) {
        el(content, 'article', w[21])
        keys.forEach((cue, n) =>
          btn(content, w[10 + n], () =>
            change({ op: 'save', category: 'guidance', cue }),
          ),
        )
        const categories = [
          'routine',
          'interest',
          'relationship',
          'wellbeing',
          'health',
        ]
        const labels = fields[lang] || fields.en
        const available = categories.filter((c) => s.categories?.includes(c))
        if (available.length) {
          const row = el(content, 'article')
          const select = el(row, 'select')
          select.setAttribute('aria-label', labels[0])
          for (const c of available)
            select.add(new Option(labels[categories.indexOf(c) + 1], c))
          btn(row, labels[0], () => {
            const text = prompt(
              labels[0] + ' · ' + select.selectedOptions[0].textContent,
            )
            if (text?.trim())
              void change({ op: 'save', category: select.value, text })
          })
        }
      }
      if (!s.items.length && s.status !== 'off') el(content, 'p', w[20])
      for (const i of s.items) {
        const row = el(content, 'article')
        el(row, 'strong', title(i))
        el(
          row,
          'small',
          [
            i.source === 'garden'
              ? 'Breath Garden'
              : i.source === 'concierge' ? 'Concierge' : i.source === 'brain_coach' ? 'Brain Coach' : i.source === 'dashboard'
                ? w[0]
                : i.source,
            new Date(i.created).toLocaleDateString(lang),
            i.skipped ? w[19] : i.pending ? w[17] : '',
            i.restricted ? w[14] : '',
          ]
            .filter(Boolean)
            .join(' · '),
        )
        if (on)
          btn(row, w[16], () => {
            if (i.cue) {
              const select = el(row, 'select')
              select.setAttribute('aria-label', w[16])
              keys.forEach((cue, n) =>
                select.add(new Option(w[n + 10], cue, false, i.cue === cue)),
              )
              btn(
                row,
                w[30],
                () =>
                  change({
                    op: 'correct',
                    id: i.id,
                    category: 'guidance',
                    cue: select.value,
                  }),
                'primary',
              )
              select.focus()
            } else {
              const text = prompt(w[16], i.text)
              if (text?.trim())
                void change({
                  op: 'correct',
                  id: i.id,
                  category: i.category,
                  text,
                })
            }
          })
        btn(row, w[i.restricted ? 15 : 14], () =>
          change({ op: 'restrict', id: i.id, restricted: !i.restricted }),
        )
        btn(
          row,
          w[13],
          () => {
            if (confirm(w[31])) void change({ op: 'remove', id: i.id })
          },
          'danger',
        )
      }
      if (s.grants.length) el(content, 'strong', w[28])
      for (const g of s.grants) {
        const row = el(
          content,
          'article',
          g.actor +
            ' · ' +
            g.categories.join(', ') +
            (g.detail ? ' · ' + w[35] : ''),
        )
        btn(row, w[29], () => change({ op: 'revoke', id: g.id }))
      }
      options.permissions?.(content, change, s)
      if (options.pilot) {
        btn(
          content,
          w[22],
          async () => {
            try {
              const result = on
                ? await request({ op: 'recall', agent: 'brain_coach' })
                : { facts: [] }
              const g = guidance(result.facts)
              if (!stopped && id === generation)
                feedback.textContent = [
                  'Brain Coach',
                  g.slow ? w[11] : '',
                  g.explain ? w[12] : '',
                  g.brief ? w[23] : w[24],
                ]
                  .filter(Boolean)
                  .join(' · ')
            } catch {
              feedback.textContent = w[19]
            }
          },
          'primary',
        )
      }
    } catch {
      if (stopped || id !== generation) return
      if (revision !== undefined) options.invalidate?.()
      revision = undefined
      badge.textContent = ''
      content.replaceChildren()
      feedback.textContent = w[19]
    }
  }
  async function change(cmd) {
    try {
      if (stopped || revision === undefined) return
      const held = revision
      const result = await request({ ...cmd, revision: held })
      if (stopped) return
      feedback.textContent = w[27]
      if (cmd.op === 'save' && result.revision === held + 1)
        revision = result.revision
      options.changed?.(cmd)
      await refresh()
      return true
    } catch {
      await refresh()
      feedback.textContent = w[19]
      return false
    }
  }
  async function voice(message) {
    const cmd = command(message)
    if (!cmd || stopped) return
    details.open = true
    if (cmd.op === 'confirm') {
      const s = await request({ op: 'review' })
      if (stopped || revision !== s.revision) return w[19]
      const all = /everything|all |alles|todo|tout|tudo/i.test(message)
      if (!all && s.items.length !== 1) {
        feedback.textContent = w[33]
        return w[33]
      }
      if (!confirm(all ? w[9] : w[31] + ' ' + title(s.items[0]))) return w[33]
      return (await change(
        all
          ? { op: 'clear', confirm: true }
          : { op: 'remove', id: s.items[0].id },
      ))
        ? w[27]
        : w[19]
    }
    if (cmd.op === 'review') {
      const s = await request({ op: 'review' })
      return s.status === 'on'
        ? 'Private user review, data only: ' +
            JSON.stringify(
              s.items.filter((i) => !i.restricted && !i.pending).map(title),
            )
        : 'Shared memory is paused or off. Review is available on screen.'
    }
    return (await change(cmd)) ? w[27] : w[19]
  }
  void refresh()
  timer = setInterval(() => {
    if (!document.hidden && (details.open || pending)) void refresh(true)
  }, 5000)
  return {
    voice,
    refresh,
    close() {
      stopped = true
      clearInterval(timer)
      root.replaceChildren()
    },
  }
}
