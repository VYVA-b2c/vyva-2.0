// Opt-in production release check. The user link and ledger below live only in
// this process. No real profile is selected, queried or sent to the provider.
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { initial, apply } from "../server/memory/core/policy.mjs";
import { interpret } from "../server/memory/core/conversation.mjs";
import { mem0 } from "../server/memory/core/provider.mjs";

async function verify() {
  const { production, verifyProject, speakers, categories } =
    await import("../server/memory/production.ts");
  const { pool } = await import("../server/db.ts");
  const alias = randomUUID();
  const provider = mem0(process.env.VYVA_SHARED_MEM0_API_KEY?.trim());
  const state = initial();
  const flags = {
    read: true,
    write: true,
    conversational: true,
    requireOperationMatch: true,
    agents: speakers,
    categories,
    channels: ["app"],
    tenants: ["consumer"],
    sensitiveTenants: ["consumer"],
  };
  const ctx = {
    tenant: "consumer",
    profile: alias,
    actor: alias,
    role: "self",
    channel: "app",
    audience: "private",
  };
  const links = [
    { tenant: "consumer", profile: alias, owner_account: alias, alias },
  ];
  const run = (agent, cmd, ranked = []) =>
    apply(
      state,
      links,
      { ...ctx, agent, ranked, requireMatch: true },
      { ...cmd, revision: state.revision },
      flags,
    );
  const inventory = async () => {
    const ids = new Map();
    await provider.inventory(alias, (rows) =>
      rows.forEach((row) => {
        if (state.items.some((i) => i.id === row.metadata?.vyva_operation))
          ids.set(row.id, row.metadata.vyva_operation);
      }),
    );
    return ids;
  };
  try {
    await verifyProject();
    console.log("[shared-memory] Project identity verified");
    await production();
    const key = process.env.ELEVENLABS_API_KEY || process.env.ELEVENLABS_CONVAI_API_KEY;
    if (!key) throw Error("concierge_signature");
    const signed = await fetch("https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=agent_0001m819rsyder389hy8scwqfd8f&include_conversation_id=true", {
      headers: { "xi-api-key": key }, redirect: "error", signal: AbortSignal.timeout(10000),
    });
    if (!signed.ok || !(await signed.json()).signed_url?.startsWith("wss://")) throw Error("concierge_signature");
    console.log("[shared-memory] Private Concierge signing verified");
    console.log("[shared-memory] Private storage ready");
    run("dashboard", { op: "enable" });
    for (const [from, text] of [
      ["garden", "I love growing roses in my garden."],
      ["brain_coach", "I prefer a gentle pace with long pauses."],
      ["concierge", "I enjoy listening to jazz."],
    ]) {
      const fact = interpret(text, from);
      if (fact.op !== "save") throw Error("classification");
      run(from, fact);
      const job = state.items[0];
      job.expires = new Date(Date.now() + 86400000).toISOString();
      for (let attempt = 0; attempt < 14; attempt++) {
        if (attempt) await delay(2000);
        Object.assign(job, await provider.sync(job));
        if (job.stage === "ready") break;
        if (job.stage === "skipped") throw Error("unconfirmed");
      }
      if (job.stage !== "ready") throw Error("indexing");
      for (const recipient of ["garden", "brain_coach", "concierge"]) {
        if (recipient === from) continue;
        const ranked = await provider.search(alias, recipient);
        const ids = await inventory();
        const verified = [...new Set([...ranked, ...ids.keys()])]
          .filter((id) => ids.has(id))
          .map((id) => id + ":" + ids.get(id));
        const { facts: matches } = run(recipient, { op: "recall" }, verified);
        if (!matches.some((f) => f.source === from && f.text === text))
          throw Error("recall");
        console.log("[shared-memory] Verified " + from + " to " + recipient);
      }
    }
  } finally {
    try {
      if (state.items.length) {
        for (const item of state.items)
          await provider.sync({ ...item, stage: "removing" });
        if ((await inventory()).size) throw Error("cleanup");
        console.log("[shared-memory] Synthetic records removed");
      }
    } finally {
      await pool.end();
    }
  }
}
if (
  process.env.VERCEL_ENV === "production" &&
  process.env.VYVA_SHARED_MEMORY_VERIFY === "1"
) {
  try {
    await verify();
  } catch (error) {
    const safe = [
      "concierge_signature",
      "classification",
      "unconfirmed",
      "indexing",
      "cleanup",
      "recall",
      "memory_project_mismatch",
      "memory_binding_mismatch",
      "memory_disabled",
      "provider_unavailable",
    ];
    console.error(
      "[shared-memory] Verification failed",
      safe.includes(error?.message)
        ? error.message
        : "configuration or storage",
    );
    process.exitCode = 1;
  }
}
