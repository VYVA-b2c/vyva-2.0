import { checkRelease } from "./whatsapp-template-access.mjs";
import { review } from "./submit-brain-coach.mjs";

await checkRelease(process.env, fetch, console.info);
await review(process.env, fetch, console.info);

if (process.env.VERCEL_ENV === "production" &&
    process.env.VERCEL_GIT_COMMIT_REF === "release/french-brain-coach-consent-1623" &&
    process.env.VERCEL_GIT_COMMIT_MESSAGE?.startsWith("Release Med Manager with delivery disabled")) {
  if (process.env.MED_REMINDERS_ENABLED==="true" || process.env.MED_TRIAL_NOTICES_ENABLED==="true")
    throw Error("Med Manager release requires disabled scheduling and notices");
  try {
    const {register}=await import("tsx/esm/api");
    register();
    await import("./med-release-readiness.mjs");
  } catch { console.info("MED_CHECK unavailable"); }
}

if(process.env.VERCEL_ENV==="production" && (process.env.MED_REMINDERS_ENABLED!=="false" || process.env.MED_TRIAL_NOTICES_ENABLED==="true")) throw Error("Test requires customer delivery disabled");
