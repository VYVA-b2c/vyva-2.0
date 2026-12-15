import { checkRelease } from "./whatsapp-template-access.mjs";
import { review } from "./submit-brain-coach.mjs";

await checkRelease(process.env, fetch, console.info);
await review(process.env, fetch, console.info);
