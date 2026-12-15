import { checkRelease } from "./whatsapp-template-access.mjs";

await checkRelease(process.env, fetch, console.info);
