import { runHealthInsightsOutcomeFollowUpJob, runMonthlyHealthInsightsJob, runWeeklyHealthInsightsJob } from "../../server/routes/healthInsightsReport.js";
import { getHealthInsightsCronActions } from "../../server/services/healthInsightsCronSchedule.js";

export const config = { maxDuration: 800 };

const isAuthorized = req => Boolean(process.env.CRON_SECRET && req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`);
const runAction = action => action === "weekly" ? runWeeklyHealthInsightsJob() : action === "monthly" ? runMonthlyHealthInsightsJob() : runHealthInsightsOutcomeFollowUpJob();

export default async function handler(req, res) {
  if (req.method !== "GET") return void res.status(405).json({ ok:false, error:"method_not_allowed" });
  if (!isAuthorized(req)) return void res.status(401).json({ ok:false, error:"unauthorized" });
  const actions = getHealthInsightsCronActions(new Date(), process.env.HEALTH_INSIGHTS_CRON_TIMEZONE ?? "Europe/Madrid");
  if (!actions.length) return void res.status(200).json({ ok:true, skipped:true, actions:[] });
  const settled = await Promise.allSettled(actions.map(async action => ({ action, result:await runAction(action) })));
  const completed = settled.filter(result => result.status === "fulfilled").map(result => ({ action:result.value.action, ...result.value.result }));
  const failed = settled.filter(result => result.status === "rejected").length + completed.reduce((total, result) => total + result.failed, 0);
  res.status(failed ? 500 : 200).json({ ok:failed === 0, skipped:false, actions:completed, failed });
}
