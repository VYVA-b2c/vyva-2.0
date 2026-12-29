import { pool } from "../db.js";
import { service } from "./core/store.mjs";
import { mem0 } from "./core/provider.mjs";
import { agents, definitions } from "./core/catalog.mjs";
import { migration } from "./migration.js";

// Bind the server to one project. Never set global Mem0 instructions or read
// legacy user IDs. The key stays in the hosting provider's secret store.
export function configured() {
  return Boolean(
    process.env.VYVA_MEM0_PROJECT_ID &&
    process.env.VYVA_SHARED_MEM0_API_KEY &&
    process.env.VERCEL_ENV === "production",
  );
}
export const speakers = Object.keys(agents).filter(
  (k) => agents[k].shared === true,
);
export const categories = [
  "guidance",
  ...Object.entries(definitions)
    .filter(([, d]) => !d[2])
    .map(([k]) => k),
];
async function transaction<T>(
  fn: (
    q: (sql: string, args?: unknown[]) => Promise<Record<string, unknown>[]>,
  ) => Promise<T>,
) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(
      async (sql, args = []) => (await client.query(sql, args)).rows,
    );
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
let checkedUntil = 0;
export async function verifyProject() {
  if (!configured()) throw Error("memory_disabled");
  if (checkedUntil > Date.now()) return;
  const response = await fetch("https://api.mem0.ai/v1/ping/", {
    headers: {
      Authorization: "Token " + process.env.VYVA_SHARED_MEM0_API_KEY!.trim(),
    },
    redirect: "error",
    signal: AbortSignal.timeout(3500),
  });
  if (
    !response.ok ||
    ((await response.json()) as { project_id?: string }).project_id !==
      process.env.VYVA_MEM0_PROJECT_ID
  )
    throw Error("memory_project_mismatch");
  checkedUntil = Date.now() + 60000;
}

let initialized: Promise<void> | undefined;
async function initialize() {
  await transaction(async (q) => {
    await q("select pg_advisory_xact_lock(hashtext('vyva.shared_memory.v1'))");
    const [existing] = await q(
      "select to_regclass('shared_memory.people') is_present",
    );
    if (!existing.is_present) {
      for (const sql of migration.split(";").filter((s) => s.trim()))
        await q(sql);
    }
    await q(
      "create table if not exists shared_memory.binding (singleton boolean primary key check (singleton), project text not null)",
    );
    await q(
      "insert into shared_memory.binding values(true,$1) on conflict do nothing",
      [process.env.VYVA_MEM0_PROJECT_ID],
    );
    const [binding] = await q(
      "select project from shared_memory.binding where singleton",
    );
    if (binding?.project !== process.env.VYVA_MEM0_PROJECT_ID)
      throw Error("memory_binding_mismatch");
  });
}
export async function production() {
  if (!configured()) throw Error("memory_disabled");
  if (!initialized)
    initialized = verifyProject()
      .then(initialize)
      .catch((e) => {
        initialized = undefined;
        throw e;
      });
  await initialized;
  const remote = mem0(
    process.env.VYVA_SHARED_MEM0_API_KEY!.trim(),
    async (url, params) => {
      await verifyProject();
      return fetch(url, params);
    },
  );
  const provider = {
    async sync(job: { stage: string }) {
      try {
        await verifyProject();
      } catch (error) {
        if (job.stage === "queued") return { stage: "queued" };
        throw error;
      }
      return remote.sync(job);
    },
    async search(alias: string, agent: string) {
      await verifyProject();
      const ranked = await remote.search(alias, agent);
      const scoped = new Map<string, string>();
      await remote.inventory(alias, (rows) =>
        rows.forEach((row) => {
          if (row.metadata?.vyva_operation)
            scoped.set(row.id, row.metadata.vyva_operation);
        }),
      );
      return [
        ...new Set([
          ...ranked.filter((id) => scoped.has(id)),
          ...scoped.keys(),
        ]),
      ].map((id) => id + ":" + scoped.get(id));
    },
  };
  return service(
    transaction,
    {
      read: true,
      write: true,
      conversational: true,
      requireProviderMatch: true,
      requireOperationMatch: true,
      tenants: ["consumer"],
      sensitiveTenants: ["consumer"],
      agents: [...speakers, "social", ...(process.env.CHECKIN_MEMORY_ENABLED === "true" ? ["phone_checkin"] : [])],
      checkin: process.env.CHECKIN_MEMORY_ENABLED === "true",
      scheduledVoice: process.env.SCHEDULED_MEMORY_ENABLED === "true" && /^[a-f0-9]{64}$/.test(process.env.SCHEDULED_MEMORY_PILOT_SUBJECT ?? ""),
      pilotSubject: process.env.SCHEDULED_MEMORY_PILOT_SUBJECT,
      channels: process.env.SCHEDULED_MEMORY_ENABLED === "true" ? ["app","voice"] : ["app"],
      categories,
    },
    provider,
  );
}
export async function processMemoryJobs(limit = 6) {
  if (!configured()) return;
  const memory = await production();
  for (let i = 0; i < limit; i++) if (!(await memory.work())) break;
}
