import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRelease, inspectAccess } from "./whatsapp-template-access.mjs";

test("only the designated production release reads template access", async () => {
  const calls = [], reports = [];
  const env = {
    VERCEL_ENV: "production", VERCEL_GIT_COMMIT_REF: "main",
    VERCEL_GIT_COMMIT_MESSAGE: "Check WhatsApp template management access (#123)",
    META_VYVA_HEALTH_ACCESS_TOKEN: "first", META_WHATSAPP_ACCESS_TOKEN: "second",
  };
  const request = async (url, opts) => {
    calls.push([url, opts.method, opts.redirect]);
    return Response.json({ data: [], paging: { next: "private" } });
  };
  const report = line => reports.push(line);
  for (const change of [{VERCEL_ENV:"preview"},{VERCEL_GIT_COMMIT_REF:"other"},{VERCEL_GIT_COMMIT_MESSAGE:"ordinary release"}])
    await checkRelease({...env,...change},request,report);
  assert.equal(calls.length, 0);
  await checkRelease(env,request,report);
  assert.equal(calls.length, 2);
  for (const call of calls) assert.deepEqual(call, [
    "https://graph.facebook.com/v27.0/4117963831682670/message_templates?fields=id&limit=1","GET","error"
  ]);
  assert.deepEqual(reports, ["WhatsApp template access: health=granted general=granted"]);
});

test("never report unknown errors as a missing grant", async () => {
  assert.equal(await inspectAccess("sample",async()=>Response.json({error:{code:100,error_subcode:33,message:"private"}},{status:400})),"http-400-code-100-sub-33");
  assert.equal(await inspectAccess(""), "missing");
  for (const [code,result] of [[190,"invalid-credential"],[200,"permission-denied"],[100,"http-400-code-100-sub-0"]])
    assert.equal(await inspectAccess("sample",async()=>Response.json({error:{code}},{status:400})),result);
  assert.equal(await inspectAccess("sample",async()=>{throw Error("private")}),"inconclusive");
});
