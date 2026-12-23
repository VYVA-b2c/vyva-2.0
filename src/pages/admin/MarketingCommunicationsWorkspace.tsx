import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import MarketingWhatsappReview from "./MarketingWhatsappReview";
import { apiFetch } from "@/lib/queryClient";

type Asset = {
  id: string; title: string; channel: string; language: string; status: string;
  subject: string | null; body: string; source: string; lovableExternalId: string | null;
  metadata?: Record<string, unknown>; designJson?: Record<string, unknown>;
  createdAt?: string | null; updatedAt?: string | null;
};
type Contact = {
  id: string; audienceType: string; fullName: string; email: string | null;
  phoneNumber: string | null; whatsappNumber: string | null; language: string | null;
  vertical: string | null; category: string | null; metadata?: Record<string, unknown>;
};
type Communication = {
  id: string; channel: string; recipient: string; purpose: string; status: string;
  provider_message_id: string | null; body: string | null; metadata: Record<string, unknown>;
  sent_at: string | null; created_at: string;
};
type ReadState = { conversationKey: string; lastReadInboundId: string | null; needsReply: boolean };
type Section = "inbox" | "drafts" | "templates" | "sent" | "social";
type Filters = { channel: string; audience: string; vertical: string; language: string; direction: string; review: string; send: string; approval: string; purpose: string; from: string; to: string; search: string; hideTests: boolean };

const EMPTY: Filters = { channel: "all", audience: "all", vertical: "all", language: "all", direction: "all", review: "all", send: "all", approval: "all", purpose: "all", from: "", to: "", search: "", hideTests: false };
const LANGUAGES: Record<string, string> = { fr: "French", en: "English", es: "Spanish", de: "German", pt: "Portuguese" };
const LABELS: Record<Section, string> = { inbox: "Inbox", drafts: "Drafts", templates: "Templates", sent: "Sent", social: "Social content" };
const SOCIAL = new Set(["facebook", "instagram", "linkedin", "tiktok"]);
const str = (v: unknown) => typeof v === "string" ? v : "";
const rec = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const norm = (v: string) => v.trim().toLowerCase();
const formatWhen = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Time unavailable" : new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
};
const languageLabel = (value: string | null | undefined) => LANGUAGES[norm(value ?? "").split(/[_-]/)[0]] ?? "Unknown";
const approval = (asset: Asset) => str(rec(asset.metadata).metaWhatsappTemplate && rec(rec(asset.metadata).metaWhatsappTemplate).status)
  || str(rec(rec(asset.metadata).metaWhatsappTemplate).templateStatus)
  || str(rec(asset.metadata).closedChoicesMetaStatus)
  || str(rec(asset.metadata).providerSubmission)
  || "Unknown";
const isSocial = (a: Asset) => SOCIAL.has(norm(a.channel)) || a.source === "social_studio";
const isInbound = (a: Asset) => {
  const m = rec(a.metadata);
  return a.channel === "whatsapp" && Boolean(m.inboundMessageId || m.inboundReplyKey || a.lovableExternalId?.startsWith("vyva_health_inbound:"));
};
const inboundText = (a: Asset) => str(rec(a.metadata).originalInboundText) || (a.status === "review" ? a.body : "");
const inboundMessageId = (asset: Asset) => {
  const metadataId = str(rec(asset.metadata).inboundMessageId).trim();
  if (metadataId) return metadataId;
  const externalId = str(asset.lovableExternalId);
  return externalId.startsWith("vyva_health_inbound:") ? externalId.slice("vyva_health_inbound:".length).trim() : "";
};
const isInboundOnly = (a: Asset) => isInbound(a) && inboundText(a).trim() === a.body.trim() && Boolean(a.body.trim());
const isTemplate = (a: Asset) => !isSocial(a) && !isInbound(a) && (rec(a.metadata).draftKind === "reusable_whatsapp_template" || Boolean(rec(a.metadata).metaWhatsappTemplate) && !rec(a.metadata).recipientPhone && !rec(a.metadata).recipientEmail);
const isPersonalDraft = (a: Asset) => !isSocial(a) && !isTemplate(a) && !isInboundOnly(a) && Boolean(a.body.trim()) && (Boolean(rec(a.metadata).recipientPhone || rec(a.metadata).recipientEmail || rec(a.metadata).contactId) || rec(a.metadata).draftKind === "whatsapp_reply_followup");
const audienceLabel = (asset: Asset, contact?: Contact) => {
  const m = rec(asset.metadata); const raw = norm(str(m.audienceType || m.audience) || contact?.audienceType || "");
  const path = norm(str(m.audiencePath));
  if (raw === "b2b") return "B2B";
  if (raw === "b2c" && path === "family") return "B2C family";
  if (raw === "b2c" && (!path || path === "individual")) return "B2C individual";
  return "Unknown";
};
const audienceForContact = (contact?: Contact) => {
  if (!contact) return "Unknown";
  const audience = norm(contact.audienceType);
  const path = norm(str(rec(contact.metadata).audiencePath));
  if (audience === "b2b") return "B2B";
  if (audience === "b2c" && path === "family") return "B2C family";
  if (audience === "b2c" && (!path || path === "individual")) return "B2C individual";
  return "Unknown";
};
const purposeLabel = (a: Asset) => {
  const m = rec(a.metadata); const d = rec(a.designJson);
  const raw = norm(str(m.purpose || m.draftKind || d.purpose || d.templateGroup || a.title));
  if (/welcome|first/.test(raw)) return "First welcome";
  if (/conversation_start|starter/.test(raw)) return "Conversation starter";
  if (/module/.test(raw)) return "Module information";
  if (/pricing|subscription|plan_selected|plan_selection/.test(raw)) return /plan/.test(raw) ? "Plan selection" : "Pricing";
  if (/custom/.test(raw)) return "Custom request";
  if (/reply|followup/.test(raw)) return "Conversation reply";
  return "Other";
};
const personName = (asset: Asset, contacts: Contact[]) => {
  const m = rec(asset.metadata); const id = str(m.contactId);
  const contact = contacts.find((x) => x.id === id);
  return str(m.recipientName) || contact?.fullName || "Unknown contact";
};
const contactFor = (asset: Asset, contacts: Contact[]) => contacts.find((x) => x.id === str(rec(asset.metadata).contactId));
const contactForRecipient = (recipient: string, contacts: Contact[]) => contacts.find((c) => [c.whatsappNumber, c.phoneNumber, c.email].some((x) => x && norm(x.replace(/ /g, "")) === norm(recipient.replace(/ /g, ""))));
const recordDate = (a: Asset) => str(rec(a.metadata).receivedAt || rec(a.metadata).originalReceivedAt || a.createdAt || a.updatedAt);
const metaApprovalLabel = (asset: Asset) => {
  const value = approval(asset).toLowerCase();
  if (value.includes("approv")) return "Approved";
  if (value.includes("pending")) return "Awaiting Meta approval";
  if (value.includes("reject")) return "Rejected by Meta";
  if (value.includes("not_submitted")) return "Not submitted";
  return value === "unknown" ? "Unknown" : value.replace(/_/g, " ");
};
const sendStatusLabel = (value: string) => ({ accepted: "Accepted by provider", queued: "Queued", sent: "Sent", delivered: "Delivered", read: "Read", failed: "Failed", manual_failed: "Failed", self_test_rejected: "Failed", manual_unknown: "Provider status unknown" }[value] ?? (value ? value.replace(/_/g, " ") : "Not sent"));
const reviewNotes = (asset: Asset): string[] => {
  const metadata = rec(asset.metadata);
  return [...new Set([metadata.reviewNotes, metadata.reviewReasons].flatMap((value) =>
    (Array.isArray(value) ? value : [value]).filter((note): note is string => typeof note === "string" && Boolean(note.trim())).map((note) => note.trim()),
  ))];
};
const needsReview = (asset: Asset) => asset.status === "review" || (asset.status !== "approved" && asset.status !== "published" && (rec(asset.metadata).requiresHumanReview === true || reviewNotes(asset).length > 0));
const matchesReview = (asset: Asset, filter: string) => filter === "all" || (filter === "review" ? needsReview(asset) : asset.status === filter);

const isTest = (a: Asset) => rec(a.metadata).isTest === true || /^test[_ -]/i.test(a.title) || str(rec(a.metadata).websiteLeadId).startsWith("internal-test-");

function readFilters(params: URLSearchParams): Filters {
  const next = { ...EMPTY };
  for (const key of Object.keys(EMPTY) as Array<keyof Filters>) {
    const v = params.get(`comm_${key}`);
    if (key === "hideTests") next[key] = v === "true";
    else if (v !== null) (next as Record<string, string | boolean>)[key] = v;
  }
  return next;
}

export default function MarketingCommunicationsWorkspace({ content, contacts, onRefresh }: { content: Asset[]; contacts: Contact[]; onRefresh?: () => void }) {
  const [params, setParams] = useSearchParams();
  const [section, setSection] = useState<Section>("inbox");
  const [filters, setFilters] = useState<Filters>(() => readFilters(params));
  const [communications, setCommunications] = useState<Communication[]>([]);
  const [readStates, setReadStates] = useState<ReadState[]>([]);
  const [loadError, setLoadError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    Promise.all([
      apiFetch("/api/admin/marketing/communications").then(async (r) => { if (!r.ok) throw new Error("Delivery history could not be loaded."); return r.json(); }),
      apiFetch("/api/admin/marketing/conversation-state").then(async (r) => { if (!r.ok) throw new Error("Conversation states could not be loaded."); return r.json(); }),
    ]).then(([delivery, state]) => {
      if (!active) return;
      setCommunications(Array.isArray(delivery.communications) ? delivery.communications.filter((item: Communication) => item.purpose.startsWith("marketing")) : []);
      setReadStates(Array.isArray(state.states) ? state.states : []);
    }).catch((e) => { if (active) setLoadError(e instanceof Error ? e.message : "Communication history could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [content]);

  const assetById = useMemo(() => new Map(content.map((a) => [a.id, a])), [content]);
  const inboundAssets = useMemo(() => content.filter(isInbound), [content]);
  const conversations = useMemo(() => {
    const getConversationKey = (asset: Asset) => {
      const m = rec(asset.metadata); const contact = contactFor(asset, contacts);
      return str(m.contactId) || str(m.recipientPhone).replace(/ /g, "") || contact?.whatsappNumber?.replace(/ /g, "") || `unknown:${asset.id}`;
    };
    const groups = new Map<string, Asset[]>();
    inboundAssets.forEach((a) => { const key = getConversationKey(a); groups.set(key, [...(groups.get(key) ?? []), a]); });
    return [...groups.entries()].map(([key, messages]) => {
      const sorted = messages.sort((a, b) => new Date(recordDate(a)).getTime() - new Date(recordDate(b)).getTime());
      const latest = sorted.at(-1)!; const state = readStates.find((x) => x.conversationKey === key);
      const unread = state?.lastReadInboundId !== latest.id;
      const latestInboundId = inboundMessageId(latest);
      const hasDeliveredReply = communications.some((message) => {
        if (!["sent", "delivered", "read"].includes(message.status)) return false;
        const draftId = str(message.metadata?.draftId);
        if (draftId === latest.id) return true;
        const draft = content.find((asset) => asset.id === draftId);
        const linkedInboundId = draft ? inboundMessageId(draft) : "";
        return Boolean(latestInboundId && linkedInboundId && latestInboundId === linkedInboundId);
      });
      const replyNeeded = state?.needsReply ?? !hasDeliveredReply;
      return { key, messages: sorted, latest, unread, replyNeeded, name: personName(latest, contacts), contact: contactFor(latest, contacts) };
    }).sort((a, b) => new Date(recordDate(b.latest)).getTime() - new Date(recordDate(a.latest)).getTime());
  }, [inboundAssets, readStates, contacts, communications, content]);

  const outboundByDraftId = useMemo(() => {
    const map = new Map<string, Communication[]>();
    communications.forEach((c) => { const id = str(c.metadata?.draftId); if (id) map.set(id, [...(map.get(id) ?? []), c]); });
    return map;
  }, [communications]);

  const currentItems = useMemo(() => {
    if (section === "inbox") return conversations.map((c) => c.latest);
    if (section === "drafts") return content.filter((a) => isPersonalDraft(a) && !(outboundByDraftId.get(a.id) ?? []).some((c) => !/failed|rejected/.test(c.status)));
    if (section === "templates") return content.filter(isTemplate);
    if (section === "social") return content.filter(isSocial);
    return [];
  }, [section, conversations, content, outboundByDraftId]);

  const visibleItems = useMemo(() => currentItems.filter((a) => {
    const c = contactFor(a, contacts); const m = rec(a.metadata); const query = norm(filters.search);
    if (filters.channel !== "all" && a.channel !== filters.channel) return false;
    if (filters.audience !== "all" && audienceLabel(a, c) !== filters.audience) return false;
    const vertical = str(m.vertical) || c?.vertical || "Unknown";
    if (filters.vertical !== "all" && vertical !== filters.vertical) return false;
    if (filters.language !== "all" && languageLabel(a.language) !== filters.language) return false;
    if (filters.direction !== "all" && (section === "inbox" ? "incoming" : "outgoing") !== filters.direction) return false;
    if (!matchesReview(a, filters.review)) return false;
    const send = (outboundByDraftId.get(a.id) ?? [])[0]?.status || str(rec(m.manualWhatsappAttempt).status) || "not_sent";
    if (filters.send !== "all" && send !== filters.send) return false;
    if (filters.approval !== "all" && metaApprovalLabel(a) !== filters.approval) return false;
    if (filters.purpose !== "all" && purposeLabel(a) !== filters.purpose) return false;
    if (filters.hideTests && isTest(a)) return false;
    const date = recordDate(a); if (filters.from && date && date.slice(0, 10) < filters.from) return false;
    if (filters.to && date && date.slice(0, 10) > filters.to) return false;
    if (query && ![personName(a, contacts), c?.whatsappNumber, c?.phoneNumber, c?.email, str(m.recipientPhone), str(m.recipientEmail), a.title, a.body, inboundText(a)].some((v) => norm(str(v)).includes(query))) return false;
    return true;
  }), [currentItems, contacts, filters, outboundByDraftId, section]);

  const visibleCommunications = useMemo(() => communications.filter((c) => {
    const contact = contactForRecipient(c.recipient, contacts); const draft = assetById.get(str(c.metadata?.draftId)); const query = norm(filters.search);
    if (filters.channel !== "all" && c.channel !== filters.channel) return false;
    if (filters.send !== "all" && c.status !== filters.send) return false;
    if (filters.language !== "all" && languageLabel(str(c.metadata?.templateLanguage) || draft?.language) !== filters.language) return false;
    if (filters.audience !== "all" && (draft ? audienceLabel(draft, contact) : audienceForContact(contact)) !== filters.audience) return false;
    if (filters.vertical !== "all" && (str(rec(draft?.metadata).vertical) || contact?.vertical || "Unknown") !== filters.vertical) return false;
    if (filters.review !== "all" && (!draft || !matchesReview(draft, filters.review))) return false;
    if (filters.approval !== "all" && (draft ? metaApprovalLabel(draft) : "Unknown") !== filters.approval) return false;
    if (filters.direction !== "all" && filters.direction !== "outgoing") return false;
    const date = c.sent_at || c.created_at; if (filters.from && date.slice(0, 10) < filters.from) return false;
    if (filters.to && date.slice(0, 10) > filters.to) return false;
    if (filters.hideTests && (str(c.metadata?.purpose).includes("self_test") || Boolean(draft && isTest(draft)))) return false;
    return !query || [contact?.fullName, contact?.email, contact?.phoneNumber, contact?.whatsappNumber, c.recipient, c.body].some((v) => norm(str(v)).includes(query));
  }), [communications, contacts, assetById, filters]);

  const selectedConversation = conversations.find((c) => c.key === selectedId);
  const selectedDraft = content.find((a) => a.id === selectedId);
  const selectedBase = content.find((a) => a.id === str(rec(selectedDraft?.metadata).sourceTemplateId));
  const selectedSent = communications.find((c) => c.id === selectedId);

  function setFilter<K extends keyof Filters>(key: K, value: Filters[K]) {
    const next = { ...filters, [key]: value }; setFilters(next);
    const copy = new URLSearchParams(params);
    (Object.keys(next) as Array<keyof Filters>).forEach((k) => {
      const param = `comm_${k}`; const v = next[k];
      if (v === EMPTY[k] || v === "" || v === false) copy.delete(param); else copy.set(param, String(v));
    });
    setParams(copy, { replace: true });
  }
  function resetFilters() {
    setFilters(EMPTY);
    const copy = new URLSearchParams(params);
    [...copy.keys()].filter((key) => key.startsWith("comm_")).forEach((key) => copy.delete(key));
    setParams(copy, { replace: true });
  }
  async function markRead(conversationKey: string, lastReadInboundId: string) {
    const response = await apiFetch("/api/admin/marketing/conversation-state", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationKey, lastReadInboundId }) });
    if (!response.ok) { setLoadError("Read state could not be saved. Refresh and try again."); return; }
    const body = await response.json(); setReadStates((prev) => [...prev.filter((x) => x.conversationKey !== conversationKey), body.state]);
  }
  async function markReviewed(asset: Asset) {
    const response = await apiFetch(`/api/admin/marketing/content/${asset.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status: "approved" }) });
    if (!response.ok) { setLoadError("Review status could not be saved. No message was sent."); return; }
    setSelectedId(""); onRefresh?.();
  }

  const activeFilterCount = (Object.keys(filters) as Array<keyof Filters>).filter((k) => filters[k] !== EMPTY[k]).length;
  const sectionCount = section === "sent" ? communications.length : currentItems.length;
  const sectionVisibleCount = section === "sent" ? visibleCommunications.length : visibleItems.length;

  return <section className="grid gap-4" data-testid="marketing-communications-workspace">
    <header className="rounded-2xl border border-[#eadfd5] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><p className="text-xs font-black uppercase tracking-[.14em] text-purple-700">Marketing & communications</p><h2 className="mt-1 text-2xl font-black text-[#241133]">Message workspace</h2><p className="mt-1 max-w-3xl text-sm font-semibold text-[#6b5b54]">Incoming conversations, personal replies, approved reusable copy and delivery history in separate queues. Automatic sending is off.</p></div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-black text-emerald-800">Automatic sending · Off</div>
      </div>
      <div className="mt-4 flex gap-2 overflow-x-auto" role="tablist" aria-label="Communication sections">
        {(Object.keys(LABELS) as Section[]).map((id) => <button key={id} role="tab" aria-selected={section === id} onClick={() => { setSection(id); setSelectedId(""); }} className={`min-h-10 shrink-0 rounded-xl px-4 text-sm font-black ${section === id ? "bg-purple-700 text-white" : "border border-[#eadfd5] bg-white text-[#5b4a46]"}`}>{LABELS[id]} <span className={`ml-1 rounded-full px-2 py-0.5 text-xs ${section === id ? "bg-white/20" : "bg-[#f5eee8]"}`}>{id === "sent" ? communications.length : id === "inbox" ? conversations.length : content.filter(id === "drafts" ? isPersonalDraft : id === "templates" ? isTemplate : id === "social" ? isSocial : () => false).length}</span></button>)}
      </div>
    </header>

    {section === "inbox" && <div className="rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-900">Inbox records are based on stored, verified inbound WhatsApp messages. “Needs reply” is calculated from the latest incoming message and linked reply state; open a conversation to review the full timeline.</div>}
    {section === "sent" && <div className="rounded-xl border border-[#eadfd5] bg-white px-4 py-3 text-sm font-semibold text-[#6b5b54]">Provider acceptance, delivery and read receipts are shown separately. “Accepted” means the provider accepted the request; it does not confirm delivery.</div>}
    {loadError && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-bold text-red-800">{loadError}</p>}

    <section className="rounded-2xl border border-[#eadfd5] bg-white p-4 shadow-sm" aria-label="Communication filters">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <label className="md:col-span-2"><span className="mb-1 block text-xs font-black uppercase text-[#7d6b65]">Contact search</span><input value={filters.search} onChange={(e) => setFilter("search", e.target.value)} placeholder="Name, WhatsApp, phone or email" className="h-10 w-full rounded-lg border border-[#dfd3ca] px-3 text-sm" /></label>
        <Select label="Channel" value={filters.channel} set={(v) => setFilter("channel", v)} options={[["all","All channels"],["whatsapp","WhatsApp"],["email","Email"],["linkedin","LinkedIn"],["facebook","Facebook"],["instagram","Instagram"],["tiktok","TikTok"]]} />
        <Select label="Audience" value={filters.audience} set={(v) => setFilter("audience", v)} options={[["all","All audiences"],["B2C individual","B2C individual"],["B2C family","B2C family"],["B2B","B2B"],["Unknown","Unknown"]]} />
        <Select label="Language" value={filters.language} set={(v) => setFilter("language", v)} options={[["all","All languages"],["French","French"],["English","English"],["Spanish","Spanish"],["German","German"],["Portuguese","Portuguese"],["Unknown","Unknown"]]} />
        <Select label="Direction" value={filters.direction} set={(v) => setFilter("direction", v)} options={[["all","Any direction"],["incoming","Incoming"],["outgoing","Outgoing"]]} />
        <Select label="Review status" value={filters.review} set={(v) => setFilter("review", v)} options={[["all","Any review status"],["review","Needs review"],["draft","Draft"],["approved","Approved"],["published","Published"]]} />
        <Select label="Send status" value={filters.send} set={(v) => setFilter("send", v)} options={[["all","Any send status"],["accepted","Accepted"],["sent","Sent"],["delivered","Delivered"],["read","Read"],["failed","Failed"],["not_sent","Not sent"]]} />
        <Select label="Meta template approval" value={filters.approval} set={(v) => setFilter("approval", v)} options={[["all","Any Meta status"],["Approved","Approved"],["Awaiting Meta approval","Awaiting Meta approval"],["Rejected by Meta","Rejected by Meta"],["Not submitted","Not submitted"],["Unknown","Unknown"]]} />
        {(section === "templates" || section === "drafts") && <Select label="Template purpose" value={filters.purpose} set={(v) => setFilter("purpose", v)} options={[["all","All purposes"],["First welcome","First welcome"],["Conversation starter","Conversation starter"],["Module information","Module information"],["Pricing","Pricing"],["Plan selection","Plan selection"],["Custom request","Custom request"],["Other","Other"]]} />}
        <Select label="Business vertical" value={filters.vertical} set={(v) => setFilter("vertical", v)} options={[["all","All verticals"],...[...new Set(content.map((a) => str(rec(a.metadata).vertical)).filter(Boolean))].sort().map((v) => [v,v] as [string,string]),["Unknown","Unknown"]]} />
        <label><span className="mb-1 block text-xs font-black uppercase text-[#7d6b65]">From</span><input type="date" value={filters.from} onChange={(e) => setFilter("from", e.target.value)} className="h-10 w-full rounded-lg border border-[#dfd3ca] px-3 text-sm" /></label>
        <label><span className="mb-1 block text-xs font-black uppercase text-[#7d6b65]">To</span><input type="date" value={filters.to} onChange={(e) => setFilter("to", e.target.value)} className="h-10 w-full rounded-lg border border-[#dfd3ca] px-3 text-sm" /></label>
        <label className="flex items-end gap-2 pb-2 text-sm font-bold text-[#5b4a46]"><input type="checkbox" checked={filters.hideTests} onChange={(e) => setFilter("hideTests", e.target.checked)} className="h-4 w-4 accent-purple-700" />Hide test records</label>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[#eee5dd] pt-3"><p className="text-sm font-bold text-[#6f625e]">Showing {sectionVisibleCount} of {sectionCount} records{activeFilterCount ? ` · ${activeFilterCount} active filter${activeFilterCount === 1 ? "" : "s"}${sectionVisibleCount < sectionCount ? ` · ${sectionCount - sectionVisibleCount} hidden by filters` : ""}` : ""}</p>{activeFilterCount > 0 && <button onClick={resetFilters} className="text-sm font-black text-purple-700 underline">Reset filters</button>}</div>
      {activeFilterCount > 0 && <div className="mt-2 flex flex-wrap gap-1.5">{(Object.keys(filters) as Array<keyof Filters>).filter((k) => filters[k] !== EMPTY[k]).map((k) => <span key={k} className="rounded-full bg-purple-50 px-2.5 py-1 text-xs font-bold text-purple-800">{k === "hideTests" ? "Tests hidden" : `${k}: ${filters[k]}`}</span>)}</div>}
    </section>

    {section === "inbox" && <div className="grid gap-3" data-testid="communications-inbox">{loading ? <Empty text="Loading message history…" /> : visibleItems.length === 0 ? <Empty text={conversations.length ? "No conversations match these filters. Reset filters to see hidden results." : "No verified inbound WhatsApp conversations are stored."} /> : visibleItems.map((a) => {
      const conv = conversations.find((c) => c.latest.id === a.id)!; const latestText = inboundText(a) || a.body; const readAt = new Date(recordDate(a)).getTime(); const verified = rec(a.metadata).webhookSignatureVerified === true; const windowKnown = verified && Number.isFinite(readAt); const windowOpen = windowKnown && Date.now() < readAt + 24 * 60 * 60 * 1000;
      return <article key={conv.key} className="rounded-xl border border-[#eadfd5] bg-white p-4 shadow-sm"><button className="w-full text-left" onClick={() => setSelectedId(conv.key)}><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-black text-[#241133]">{conv.name} · {languageLabel(a.language)} · Incoming WhatsApp reply</h3><p className="mt-1 line-clamp-2 text-sm font-semibold text-[#5b4a46]">{latestText}</p><p className="mt-2 text-xs font-semibold text-[#7d6b65]">Received {formatWhen(recordDate(a))} · {conv.contact?.whatsappNumber || str(rec(a.metadata).recipientPhone) || "Phone unknown"}</p></div><div className="flex flex-wrap gap-1.5">{conv.unread && <Badge tone="blue">Unread</Badge>}<Badge tone={conv.replyNeeded ? "amber" : "green"}>{conv.replyNeeded ? "Needs reply" : "Replied"}</Badge><Badge tone={a.status === "review" ? "amber" : "slate"}>{a.status === "review" ? "Needs review" : a.status}</Badge><Badge tone={!windowKnown ? "slate" : windowOpen ? "green" : "amber"}>{!windowKnown ? "Window unknown" : windowOpen ? "Reply window open" : "Approved template required"}</Badge></div></div></button><div className="mt-3 flex flex-wrap justify-between gap-2 border-t border-[#eee5dd] pt-3"><span className="text-xs font-semibold text-[#7d6b65]">{verified ? "Incoming message signature verified" : "Verification unavailable"}{windowOpen ? ` · ${Math.max(0, Math.floor((readAt + 24*60*60*1000 - Date.now())/3600000))}h ${Math.max(0, Math.floor(((readAt + 24*60*60*1000 - Date.now())%3600000)/60000))}m left` : !windowKnown ? " · Verify the incoming event to calculate the 24-hour window." : " · The 24-hour window has closed; an approved Meta template is required."}</span><button className="text-sm font-black text-purple-700" onClick={() => void markRead(conv.key, a.id)}>{conv.unread ? "Mark read" : "Read"}</button></div></article>;
    })}</div>}

    {section === "drafts" && <div className="grid gap-3" data-testid="communications-drafts">{visibleItems.length === 0 ? <Empty text="No outgoing drafts match these filters." /> : visibleItems.map((a) => <RecordCard key={a.id} asset={a} contacts={contacts} sendStatus={(outboundByDraftId.get(a.id) ?? [])[0]?.status} onOpen={() => setSelectedId(a.id)} />)}</div>}
    {section === "templates" && <div className="grid gap-3" data-testid="communications-templates">{visibleItems.length === 0 ? <Empty text="No reusable templates match these filters." /> : visibleItems.map((a) => <RecordCard key={a.id} asset={a} contacts={contacts} onOpen={() => setSelectedId(a.id)} />)}</div>}
    {section === "social" && <div className="grid gap-3" data-testid="communications-social">{visibleItems.length === 0 ? <Empty text="No social drafts match these filters." /> : visibleItems.map((a) => <RecordCard key={a.id} asset={a} contacts={contacts} onOpen={() => setSelectedId(a.id)} />)}</div>}
    {section === "sent" && <div className="grid gap-3" data-testid="communications-sent">{visibleCommunications.length === 0 ? <Empty text={communications.length ? "No sent messages match these filters." : "No outgoing message history is available."} /> : visibleCommunications.map((c) => { const contact = contactForRecipient(c.recipient, contacts); const draft = assetById.get(str(c.metadata?.draftId)); return <article key={c.id} className="rounded-xl border border-[#eadfd5] bg-white p-4"><button onClick={() => setSelectedId(c.id)} className="w-full text-left"><div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-black text-[#241133]">{contact?.fullName || draft && personName(draft, contacts) || "Unknown contact"} · {languageLabel(str(c.metadata?.templateLanguage) || draft?.language)} · Outgoing {c.channel === "whatsapp" ? "WhatsApp" : c.channel}</h3><p className="mt-1 line-clamp-2 text-sm font-semibold text-[#5b4a46]">{c.body || "No message body stored."}</p><p className="mt-2 text-xs font-semibold text-[#7d6b65]">{contact?.whatsappNumber || c.recipient} · {formatWhen(c.sent_at || c.created_at)}</p></div><div className="flex flex-wrap gap-1.5"><Badge tone={c.status === "read" || c.status === "delivered" ? "green" : /fail|reject/.test(c.status) ? "red" : "blue"}>{sendStatusLabel(c.status)}</Badge>{draft && <Badge tone="slate">Review: {draft.status}</Badge>}{draft && <Badge tone="slate">Meta: {metaApprovalLabel(draft)}</Badge>}</div></div></button></article>; })}</div>}

    {selectedConversation && <Detail title={`${selectedConversation.name} · ${languageLabel(selectedConversation.latest.language)}`} close={() => setSelectedId("")}><div className="grid gap-3">{[
      ...selectedConversation.messages.map((asset) => ({ kind: "incoming" as const, id: asset.id, timestamp: recordDate(asset), asset })),
      ...communications.flatMap((message) => {
        const draftId = str(message.metadata?.draftId);
        const draft = assetById.get(draftId);
        const linkedId = draft ? inboundMessageId(draft) : "";
        const belongs = selectedConversation.messages.some((asset) => {
          if (draftId === asset.id) return true;
          const inboundId = inboundMessageId(asset);
          return Boolean(inboundId && linkedId && inboundId === linkedId);
        });
        return belongs ? [{ kind: "outgoing" as const, id: message.id, timestamp: message.sent_at || message.created_at, message }] : [];
      }),
    ].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()).map((event) => event.kind === "incoming"
      ? <div key={`in-${event.id}`} className="rounded-xl border border-blue-100 bg-blue-50 p-3"><p className="text-xs font-black uppercase text-blue-800">Incoming · {formatWhen(recordDate(event.asset))}</p><p className="mt-2 whitespace-pre-wrap text-sm text-[#241133]">{inboundText(event.asset) || event.asset.body}</p><p className="mt-2 text-xs font-semibold text-blue-800">{rec(event.asset.metadata).webhookSignatureVerified === true ? "Meta signature verified" : "Verification not recorded"} · Review: {event.asset.status}</p></div>
      : <div key={`out-${event.id}`} className="ml-6 rounded-xl border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs font-black uppercase text-emerald-800">VYVA reply · {formatWhen(event.timestamp)} · {sendStatusLabel(event.message.status)}</p><p className="mt-2 whitespace-pre-wrap text-sm text-[#241133]">{event.message.body}</p></div>)}</div><div className="mt-4 rounded-xl border border-[#eadfd5] bg-[#fffaf4] p-3 text-sm font-semibold text-[#5b4a46]">Review and sending are separate. Open the linked outgoing draft to review its recipient, sender, permission and message, then confirm a manual send. Incoming messages never trigger automatic sending.</div></Detail>}
    {selectedDraft && <Detail title={personName(selectedDraft, contacts)} close={() => setSelectedId("")}><div className="grid gap-3"><ReviewNotes asset={selectedDraft} /><div className="rounded-xl border border-blue-100 bg-blue-50 p-3"><p className="text-xs font-black uppercase text-blue-800">Incoming message</p><p className="mt-2 whitespace-pre-wrap text-sm">{inboundText(selectedDraft) || "No linked incoming text stored."}</p></div><div className="rounded-xl border border-emerald-100 bg-emerald-50 p-3"><p className="text-xs font-black uppercase text-emerald-800">Proposed outgoing reply</p><p className="mt-2 whitespace-pre-wrap text-sm">{selectedDraft.body}</p></div><div className="grid gap-2 text-sm"><p>Recipient: {str(rec(selectedDraft.metadata).recipientPhone || rec(selectedDraft.metadata).recipientEmail) || "Unknown"}</p><p>Sender: {str(rec(rec(selectedDraft.metadata).metaWhatsappSender).phone) || str(rec(rec(selectedBase?.metadata).metaWhatsappTemplate).senderPhone) || "Verified when opening WhatsApp review"}</p><p>Internal review: {selectedDraft.status}</p><p>Saved Meta template status: {metaApprovalLabel(selectedBase || selectedDraft)} (checked live during WhatsApp review)</p><p>Provider result: {sendStatusLabel((outboundByDraftId.get(selectedDraft.id) ?? [])[0]?.status || str(rec(selectedDraft.metadata?.manualWhatsappAttempt).status))}</p><p>Permission evidence: {str(selectedDraft.metadata?.whatsappPermissionEvidence) || (communications.find((message) => str(message.metadata?.draftId) === selectedDraft.id)?.metadata?.consentEvidence ? "Recorded on the associated delivery record" : "No permission evidence stored")}</p><p>Duplicate check: {(outboundByDraftId.get(selectedDraft.id) ?? []).length ? "A provider record already exists; duplicate send blocked." : "No linked provider send record found."}</p></div><div className="flex flex-wrap gap-2"><button onClick={() => void markReviewed(selectedDraft)} disabled={selectedDraft.status === "approved"} className="min-h-10 rounded-lg border border-purple-200 bg-white px-4 text-sm font-black text-purple-800 disabled:opacity-50">{selectedDraft.status === "approved" ? "Reviewed" : "Mark reviewed"}</button>{selectedDraft.channel === "whatsapp" && <MarketingWhatsappReview draftId={selectedDraft.id} onSent={() => { setSelectedId(""); onRefresh?.(); }} />}</div><p className="text-xs font-semibold text-[#7d6b65]">Before a future send: confirm recipient, sender, exact message and permission evidence. A duplicate provider record blocks another send. The 24-hour window uses the latest verified incoming event; outside it, an approved Meta template is required.</p></div></Detail>}
    {selectedSent && <Detail title={`${contactForRecipient(selectedSent.recipient, contacts)?.fullName || selectedSent.recipient} · Outgoing message`} close={() => setSelectedId("")}><p className="text-xs font-semibold text-[#7d6b65]">{formatWhen(selectedSent.sent_at || selectedSent.created_at)} · {sendStatusLabel(selectedSent.status)}</p><p className="mt-3 whitespace-pre-wrap rounded-xl bg-[#fffaf4] p-4 text-sm">{selectedSent.body}</p><details className="mt-3 rounded-xl border border-[#eadfd5] p-3"><summary className="cursor-pointer text-sm font-black text-purple-700">Technical details</summary><pre className="mt-2 overflow-auto text-xs">{JSON.stringify({ id: selectedSent.id, providerMessageId: selectedSent.provider_message_id, metadata: selectedSent.metadata }, null, 2)}</pre></details></Detail>}
  </section>;
}

function Select({ label, value, set, options }: { label: string; value: string; set: (v: string) => void; options: Array<[string,string]> }) {
  return <label><span className="mb-1 block text-xs font-black uppercase text-[#7d6b65]">{label}</span><select value={value} onChange={(e) => set(e.target.value)} className="h-10 w-full rounded-lg border border-[#dfd3ca] bg-white px-2 text-sm">{options.map(([v,l]) => <option value={v} key={v}>{l}</option>)}</select></label>;
}
function Badge({ children, tone }: { children: React.ReactNode; tone: "blue"|"amber"|"green"|"red"|"slate" }) {
  const styles = { blue:"bg-blue-50 text-blue-800", amber:"bg-amber-50 text-amber-900", green:"bg-emerald-50 text-emerald-800", red:"bg-red-50 text-red-800", slate:"bg-slate-100 text-slate-700" };
  return <span className={`rounded-full px-2.5 py-1 text-xs font-black ${styles[tone]}`}>{children}</span>;
}
function Empty({ text }: { text: string }) { return <div className="rounded-xl border border-dashed border-[#d8cbc1] bg-white px-5 py-12 text-center text-sm font-bold text-[#7d6b65]">{text}</div>; }
function ReviewNotes({ asset }: { asset: Asset }) {
  const notes = reviewNotes(asset);
  if (!notes.length) return null;
  return <aside aria-label="Internal review notes" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p className="font-black">{needsReview(asset) ? "Needs review" : "Review notes"} · Internal only</p><ul className="mt-2 list-disc space-y-1 pl-5">{notes.map((note) => <li key={note}>{note}</li>)}</ul></aside>;
}
function RecordCard({ asset, contacts, onOpen, sendStatus }: { asset: Asset; contacts: Contact[]; onOpen: () => void; sendStatus?: string }) {
  const purpose = purposeLabel(asset); const contactName = personName(asset, contacts);
  const title = isSocial(asset) ? asset.title : isTemplate(asset) ? `${purpose} · ${audienceLabel(asset, contactFor(asset, contacts))} · ${languageLabel(asset.language)}` : `${contactName} · ${languageLabel(asset.language)} · Personalised outgoing draft`;
  return <article className="rounded-xl border border-[#eadfd5] bg-white p-4"><div className="flex flex-wrap items-start justify-between gap-3"><button onClick={onOpen} className="min-w-0 flex-1 text-left"><h3 className="font-black text-[#241133]">{title}</h3><p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm font-semibold text-[#5b4a46]">{asset.body || "No message copy stored."}</p><div className="mt-2 flex flex-wrap gap-1.5"><Badge tone="slate">{asset.channel}</Badge><Badge tone="slate">Purpose: {purpose}</Badge><Badge tone={needsReview(asset) ? "amber" : "slate"}>{needsReview(asset) ? "Needs review" : `Review: ${asset.status}`}</Badge>{isTemplate(asset) && <Badge tone="blue">Meta: {metaApprovalLabel(asset)}</Badge>}{sendStatus && <Badge tone="blue">{sendStatusLabel(sendStatus)}</Badge>}</div></button><button onClick={onOpen} className="min-h-9 rounded-lg border border-purple-200 px-3 text-xs font-black text-purple-700">Details</button></div><ReviewNotes asset={asset} /></article>;
}
function Detail({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-5" role="dialog" aria-modal="true" aria-label={title}><div className="max-h-[90vh] w-full max-w-3xl overflow-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"><div className="mb-4 flex items-start justify-between gap-3"><h2 className="text-xl font-black text-[#241133]">{title}</h2><button onClick={close} className="min-h-9 rounded-lg border border-[#eadfd5] px-3 text-sm font-black">Close</button></div>{children}</div></div>;
}
