import { createHmac, randomUUID } from "node:crypto";
import { apply, requireThat } from "./policy.mjs";
import { enabled } from "../checkinFacts.mjs";

// Verified WhatsApp sender must agree with the account AND the only enabled
// profile. No matching by last digits, contact lists, names or caller text.
export async function resolve(q, phone, scope) {
  const rows = await q(
    `select p.id as profile,u.id as actor from profiles p
 left join profile_memberships m on m.profile_id=p.id and m.status='active' and m.role='elder'
 left join users u on u.id=m.user_id and u.active_profile_id=p.id and u.phone_number=$1
 where p.account_status='enabled' and (p.phone_number=$1 or p.whatsapp_number=$1)
 limit 2`,
    [phone],
  );
  const owner = rows.length === 1 && rows[0].actor ? rows[0] : null;
  const isolated = "checkin:" + scope;
  return {
    tenant: "consumer",
    profile: owner?.profile ?? isolated,
    actor: owner?.actor ?? isolated,
    isolated: !owner,
  };
}

export function ownerProof(owner, scope) {
  return createHmac("sha256", scope)
    .update(JSON.stringify([owner.profile, owner.actor]))
    .digest("hex");
}

export function checkinAccess({
  tx,
  flags,
  provider,
  lookup,
  load,
  linksFor,
  persist,
  audit,
  expire,
}) {
  return async function checkin(input) {
    const {
      id,
      phone,
      purpose,
      receipt,
      call,
      conversation,
      facts,
      remove = false,
    } = input;
    requireThat(
      enabled() && flags.checkin && purpose === "vyva_b2c_checkin_weekly_v1",
    );
    async function execute(q, preview, ranked = [], expected) {
      const [row] = await q(
        `select recipient,metadata from communications_log where id=$1 and purpose=$2 for update`,
        [id, purpose],
      );
      if (!row) return {};
      const p = row.metadata,
        scope = row.recipient;
      requireThat(/^[a-f0-9]{64}$/.test(scope));
      if (remove) {
        if (!p.forget) return {};
        const targets = await q(
          `select id,state from shared_memory.people where state->'items' @> $1::jsonb or state->'ideaHistory' ? $2 for update`,
          [JSON.stringify([{ checkinScope: scope }]), scope],
        );
        for (const target of targets) {
          if (target.state.ideaHistory) delete target.state.ideaHistory[scope];
          for (const i of target.state.items)
            if (i.checkinScope === scope && !i.deleted)
              i.expires = new Date(0).toISOString();
          expire(target.state);
          await persist(q, target.id, target.state);
        }
        await q(
          "update communications_log set metadata=metadata-'forget' where id=$1",
          [id],
        );
        return {};
      }
      if (
        p.phase !== "active" ||
        !p.memory ||
        p.memoryPaused ||
        p.forget ||
        p.receipt !== receipt ||
        p.call !== call ||
        !p.consent
      )
        return {};
      if (
        facts &&
        (p.conversation !== conversation ||
          p.memoryDone === conversation ||
          !["done", "dispatched"].includes(p.outcome))
      )
        return {};
      const c = await resolve(q, phone, scope);
      if (ownerProof(c, scope) !== p.ownerProof) return {};
      const link = await lookup(q, c, c.isolated && !facts);
      requireThat(link.owner_account === c.actor);
      // Never transfer the grant to a different profile or inherit a phone-only history.
      if (p.memoryOwner && p.memoryOwner !== link.alias) return {};
      if (!p.memoryOwner) {
        if (facts) return {};
        await q(
          "update communications_log set metadata=metadata||jsonb_build_object('memoryOwner',$2::text) where id=$1",
          [id, link.alias],
        );
      }
      const state = await load(q, link.person);
      if (c.isolated && state.status === "off") {
        state.status = "on";
        state.revision++;
        await persist(q, link.person, state);
      }
      if (state.status !== "on" || (expected && expected !== link.alias))
        return {};
      const links = await linksFor(q, link.person);
      const ctx = {
        ...c,
        role: "self",
        audience: "private",
        agent: "phone_checkin",
        channel: "voice",
        checkinScope: scope,
        ranked,
        requireMatch: true,
      };
      const options = {
        ...flags,
        conversational: false,
        channels: ["voice"],
        scheduledVoice: false,
      };
      const history = state.ideaHistory?.[scope] || {};
      if (facts) {
        if (
          !p.memoryOwner ||
          (state.clearAt && Date.parse(state.clearAt) >= p.claim)
        )
          return {};
        if (input.authorizeOnly) return { authorized: true };
        if (input.discussed?.length) {
          state.ideaHistory ??= {};
          const date = new Intl.DateTimeFormat("sv-SE", {
            timeZone: "Europe/Paris",
          }).format(p.claim);
          for (const code of input.discussed) history[code] = date;
          state.ideaHistory[scope] = history;
        }
        if (!input.writerFailed) {
          for (const i of state.items)
            if (i.checkinScope === scope && i.note && !i.deleted)
              i.expires = new Date(0).toISOString();
          expire(state);
          for (const f of facts.slice(0, 5)) {
            apply(
              state,
              links,
              ctx,
              {
                op: "save",
                revision: state.revision,
                category: f.category,
                text: f.text,
              },
              options,
            );
          }
          // A separate local pointer to an approved fact. No duplicate provider record.
          const source = state.items.find(
            (i) =>
              ["daily_routines", "interests_and_hobbies"].includes(
                i.category,
              ) &&
              i.checkinScope === scope &&
              !i.deleted &&
              !i.restricted &&
              (input.note === undefined || input.note?.text === i.text) &&
              facts.some((f) => f.text === i.text && f.category === i.category),
          );
          if (source)
            state.items.push({
              id: randomUUID(),
              checkinScope: scope,
              note: source.id,
              stage: "skipped",
              ids: [],
              restricted: true,
              expires: new Date(Date.now() + 60 * 86400000).toISOString(),
            });
        }
        await persist(q, link.person, state);
        await q(
          "update communications_log set metadata=metadata||jsonb_build_object('memoryDone',$2::text) where id=$1",
          [id, conversation],
        );
        await audit(q, link.person, ctx, "save", "allowed", state.revision);
        return {};
      }
      if (preview) {
        const local = apply(
          state,
          links,
          { ...ctx, requireMatch: false },
          { op: "recall" },
          options,
        );
        return local.facts.length
          ? { alias: link.alias }
          : Object.keys(history).length
            ? { history }
            : {};
      }
      const result = apply(state, links, ctx, { op: "recall" }, options);
      const ref = state.items.find(
        (i) =>
          i.checkinScope === scope &&
          i.note &&
          !i.deleted &&
          Date.parse(i.expires) > Date.now(),
      );
      const note = result.facts.find((f) => f.checkinId === ref?.note && ref);
      await audit(q, link.person, ctx, "recall", "allowed", state.revision);
      return { facts: result.facts, note, history };
    }
    if (remove || facts) return tx((q) => execute(q, false));
    const { alias, ...local } = await tx((q) => execute(q, true));
    if (!alias) return local;
    const ranked = await provider.search(alias, "phone_checkin");
    return tx((q) => execute(q, false, ranked, alias));
  };
}
