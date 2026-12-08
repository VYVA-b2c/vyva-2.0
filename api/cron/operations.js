import { dispatchQueuedCommunications } from "../../server/services/communicationDispatcher.js";
import { runDailyCheckinNoResponseSweep } from "../../server/services/dailyCheckinMonitor.js";
import { runMarketingEmailSchedulerOnce } from "../../server/services/marketingEmailScheduler.js";
import { runMedicationRefillSweep } from "../../server/services/medicationRefillMonitor.js";
import { pool } from "../../server/db.js";
import { runBrainCoachFamilyDigestSweep } from "../../server/lib/brainCoach/dashboard/familyDigest.js";
import { runProactiveOutreachSweep } from "../../server/engagement/proactiveOutreachSweep.js";

export const config = { maxDuration: 300 };
const isAuthorized = req => Boolean(process.env.CRON_SECRET && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`);

export default async function handler(req, res) {
  if (req.method !== "GET") return void res.status(405).json({ ok:false, error:"method_not_allowed" });
  if (!isAuthorized(req)) return void res.status(401).json({ ok:false, error:"unauthorized" });
  const results = await Promise.allSettled([
    dispatchQueuedCommunications(Number(process.env.COMMUNICATION_DISPATCH_BATCH_SIZE ?? 25)), runDailyCheckinNoResponseSweep(),
    runMarketingEmailSchedulerOnce(), runMedicationRefillSweep(), runProactiveOutreachSweep(), runBrainCoachFamilyDigestSweep(pool),
  ]);
  const failures = results.filter(result => result.status === "rejected");
  res.status(failures.length ? 500 : 200).json({ ok:!failures.length, completed:results.length - failures.length, failed:failures.length });
}
