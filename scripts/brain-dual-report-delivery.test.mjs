import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { dispatchDualReport, dualVoiceReportPurpose, readyDualReports, saveDualReportReceipt } from "../server/lib/brainCoach/dualReportDelivery.mjs";

const playPurpose = "fixture_play", reportPurpose = "fixture_report";
const hash = text => createHash("sha256").update(text).digest("hex");
const touch = [{ activity: "remember_later", correct: 77.5, possible: 100 }];
const voice = [{ activity: "immediate_story_recall", correct: 6, possible: 9 }];
const PGLITE = process.env.BC_TEST_PGLITE_ENTRY;
for (const order of ["touch-first", "voice-first", "ambiguous-provider"]) {
  test("Dual report: " + order, { skip: !PGLITE && "set BC_TEST_PGLITE_ENTRY for local PostgreSQL" }, async () => {
    const { PGlite } = await import(pathToFileURL(PGLITE).href);
    const db = new PGlite();
    try {
      await db.exec("create table communications_log (id uuid primary key default gen_random_uuid(), purpose text, " +
        "recipient text, channel text, status text, metadata jsonb, provider_message_id text, created_at timestamptz default now())");
      const play = randomUUID(), session = randomUUID(), scheduleId = randomUUID(), expires = Date.now() + 60_000;
      const insert = (id, purpose, recipient, metadata) => db.query(
        "insert into communications_log(id,purpose,recipient,metadata) values ($1,$2,$3,$4)", [id,purpose,recipient,JSON.stringify(metadata)]);
      const saveTouch = () => insert(play, playPurpose, "fixture", {
        session, scheduleId, expires, language: "en", date: new Date().toISOString(), marks: touch, dualDelivery: { state: "queued" },
      });
      const saveVoice = () => insert(session, dualVoiceReportPurpose, scheduleId, { expires, rows: voice });
      if (order === "voice-first") await saveVoice(); else await saveTouch();
      assert.deepEqual(await readyDualReports(db, playPurpose), []);
      if (order === "voice-first") await saveTouch(); else await saveVoice();
      assert.deepEqual(await readyDualReports(db, playPurpose, { session, scheduleId: randomUUID() }), []);
      const [job] = await readyDualReports(db, playPurpose, { session, scheduleId });
      const phone = "+15555550100", sender = "123", messageId = "wamid.fixture";
      const submissions = [];
      const deps = {
        playPurpose, reportPurpose, prefix: "bc0411ee33bb", hash, recipientHash: hash, rows: marks => marks,
        prepare: async () => ({ phone, sender }),
        submit: async (_destination, _play, token, callback) => {
          submissions.push({ token, callback });
          if (order === "ambiguous-provider") throw Error("simulated lost provider response");
          return messageId;
        },
      };
      const a = await Promise.all([dispatchDualReport(db, job, deps), dispatchDualReport(db, job, deps)]);
      assert.equal(a.filter(Boolean).length, order === "ambiguous-provider" ? 0 : 1);
      assert.equal(submissions.length, 1);
      const [{ token, callback }] = submissions;
      const reports = await db.query("select recipient,metadata from communications_log where purpose=$1", [reportPurpose]);
      assert.equal(reports.rows.length, 1);
      assert.equal(reports.rows[0].recipient, hash(token));
      assert.deepEqual(reports.rows[0].metadata.rows, touch);
      assert.deepEqual(reports.rows[0].metadata.dual, { session, scheduleId });
      assert.deepEqual(await readyDualReports(db, playPurpose), []);
      const delivered = { id: messageId, status: "delivered", callback, at: "2026-12-27T20:22:49Z", errors: [] };
      assert.equal(await saveDualReportReceipt(db, playPurpose, "wrong-sender", delivered, hash(phone)), false);
      assert.equal(await saveDualReportReceipt(db, playPurpose, sender, delivered, hash("+15555550101")), false);
      assert.equal(await saveDualReportReceipt(db, playPurpose, sender, delivered, hash(phone)), true);
      assert.equal(await saveDualReportReceipt(db, playPurpose, sender, { ...delivered, status: "sent" }, hash(phone)), false);
      assert.equal(await saveDualReportReceipt(db, playPurpose, sender, { ...delivered, callback: undefined, status: "read" }, hash(phone)), true);
      const [saved] = (await db.query("select provider_message_id,metadata from communications_log where id=$1", [play])).rows;
      assert.equal(saved.provider_message_id, messageId);
      assert.equal(saved.metadata.dualDelivery.state, "read");
    } finally { await db.close(); }
  });
}
