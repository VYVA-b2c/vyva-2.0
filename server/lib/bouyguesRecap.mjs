import {createHash} from "node:crypto"
export const template={
  "name": "vyva_bouygues_recap_fr_v2",
  "language": "fr",
  "category": "MARKETING",
  "components": [
    {
      "type": "BODY",
      "text": "Bonjour {{1}} 👋\n\nC’était un plaisir de faire votre connaissance ! 💜\n\nVoici ce que nous avons préparé ensemble pour vous accompagner au quotidien.\n\n{{2}}\n\nVous pourrez toujours changer d’avis et adapter vos préférences à votre rythme.\n\nÀ très bientôt, {{3}} !\n*Votre VYVA 💜*\n\n_Cet essai est une démonstration. Aucun service réel n’est activé._"
    }
  ]
}
export function recapText(items) {
  function check(ok) { if (!ok) throw Error("Invalid recap") }
  check(Array.isArray(items) && items.length > 0 && items.length <= 5)
  const seen = new Set()
  const labels = ["📞 Mes appels amicaux","🧠 Mes jeux de mémoire","💊 Mes rappels de médicaments","❤️ Mon assistant santé","🛎️ Ma conciergerie"]
  const services = {transport:"Transport", courses:"Courses", maison:"Maison"}
  const lines = items.map(row => {
    check(Array.isArray(row) && row.length === 3)
    const [id, days, hours] = row
    check(Number.isInteger(id) && labels[id] && !seen.has(id))
    seen.add(id)
    const title = labels[id] + " — "
    if (id === 4) {
      check(Array.isArray(days) && days.length > 0 && days.length <= 3 && days.every(s => typeof s === "string" && Object.hasOwn(services,s)))
      check(hours === "whatsapp" || hours === "appel")
      return title + days.map(s => services[s]).join(", ") + (hours === "appel" ? " · Rappel par téléphone" : " · Rappel par WhatsApp")
    }
    if (id === 3 && days === null && hours === null) return title + "À la demande"
    check(Array.isArray(hours) && hours.length && hours.length <= (id === 2 ? 24 : 1))
    check(hours.every(h => typeof h === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(h)))
    let freq
    if (id === 2 && Number.isInteger(days) && days >= 2 && days <= 90) freq = "Tous les " + days + " jours"
    else {
      check(typeof days === "string" && /^[1-7]{1,7}$/.test(days) && new Set(days).size === days.length)
      freq = ({"1234567":"Tous les jours","12345":"Du lundi au vendredi","67":"Le samedi et le dimanche"})[days] ||
        "Le " + [...days].map(n => ["lundi","mardi","mercredi","jeudi","vendredi","samedi","dimanche"][Number(n)-1]).join(", ")
    }
    return title + freq + " à " + [...hours].sort().map(h=>h.replace(":","h")).join(" et ")
  })
  return lines.join("  •  ")
}

export function proof(key){return "Je souhaite recevoir mon récapitulatif VYVA sur WhatsApp. Code "+key.slice(0,20)}
export async function submit(input, env, allowed, reserve, request = fetch) {
  if(!env.META_VYVA_HEALTH_ACCESS_TOKEN || env.META_VYVA_HEALTH_SEND_ENABLED!=="true")return 503
  const session=input?.verification==="session-v1"
  const {phone, invite, items, consent, firstName} = input ?? {}
  if (consent !== true || typeof phone !== "string" || !/^\+[1-9]\d{7,14}$/.test(phone) ||
      typeof invite !== "string" || !/^[a-f0-9]{64}$/.test(invite) ||
      Object.keys(input).length !== (session?6:5) || typeof firstName !== "string" || !/^\p{L}[\p{L}\p{M}’'-]{0,39}$/u.test(firstName)) return 400
  const key = createHash("sha256").update(JSON.stringify([template.name, invite, phone, firstName, items])).digest("hex")
  let summary
  try { summary = recapText(items) } catch { return 400 }
  // Bind short-lived proof to this browser capability and recipient. Each recap still gets its own claim.
  const challenge = session ? createHash("sha256").update(JSON.stringify(["bouygues-session-v1",invite,phone])).digest("hex") : key
  const code=proof(challenge)
  const expiry = await allowed(code,phone)
  if (!Number.isSafeInteger(expiry) || expiry <= Date.now()) return 428
  const graph = async (path, body) => {
    const res = await request("https://graph.facebook.com/" + "v27.0" + "/" + path, {
      method: body ? "POST" : "GET", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(10000),
      headers:{Authorization:"Bearer " + env.META_VYVA_HEALTH_ACCESS_TOKEN, "Content-Type":"application/json"},
      body:body ? JSON.stringify(body) : undefined
    })
    if (!res.ok) {
      const code = (await res.json().catch(()=>null))?.error?.code
      console.warn("bouygues recap", body ? "send" : "preflight", res.status, Number(code))
      throw Error("Provider unavailable")
    }
    return res.json()
  }
  const id = "1415540394986232"
  const sender = await graph(id + "?fields=id,display_phone_number")
  if (sender.id !== id || sender.display_phone_number?.replace(/\D/g,"") !== "34856634176") return 503
  const result = await graph("1154439700568227" + "/message_templates?fields=name,status,language,components,category&name=" + template.name)
  const approved = result.data?.some(t => t.name === template.name && t.status === "APPROVED" &&
    t.category === template.category && t.language === template.language && t.components?.length === 1 &&
    t.components[0].type === "BODY" && t.components[0].text === template.components[0].text)
  if (!approved || expiry <= Date.now()) return 412
  // Claim once before contacting Meta. Never retry a timeout or ambiguous result.
  if (!await reserve(code,phone,session?key:null)) return 409
  const response = await graph(id + "/messages", {
    messaging_product:"whatsapp", to:phone.slice(1), type:"template",
    template:{name:template.name, language:{code:template.language},
      components:[{type:"body", parameters:[firstName,summary,firstName].map(text=>({type:"text",text}))}]}
  })
  return response.messages?.[0]?.id ? (response.messages[0].message_status === "held_for_quality_assessment" ? 201 : 202) : 502
}
