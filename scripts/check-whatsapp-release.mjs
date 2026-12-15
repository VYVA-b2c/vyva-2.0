import { checkRelease } from "./whatsapp-template-access.mjs";
import { submit } from "./submit-brain-coach.mjs";

await checkRelease(process.env, fetch, console.info);
await submit(process.env, fetch, console.info);
