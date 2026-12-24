import type { Request, Response } from "express";
import { pool } from "../db.js";
import { verifyProject } from "../memory/production.js";
import {
  inspectWriter,
  propose,
  hasWriterConsent,
} from "../memory/memoryWriter.mjs";

async function checkProject() {
  try {
    await verifyProject();
    const result = await pool.query(
      "select 1 from shared_memory.binding where singleton and project = $1",
      [process.env.VYVA_MEM0_PROJECT_ID],
    );
    return result.rows.length === 1;
  } catch {
    return false;
  }
}

async function synthetic() {
  try {
    const result = await propose(
      {
        language: "en",
        codes: [],
        turns: [
          { role: "user", message: "I enjoy painting" },
          { role: "user", message: "I feel sad" },
        ],
      },
      async (input: string) => {
        if (input.includes("I feel sad") || !input.includes("I enjoy painting"))
          throw Error();
        return {
          facts: [
            {
              turn: 1,
              category: "interests_and_hobbies",
              text: "Enjoys painting",
            },
            {
              turn: 2,
              category: "interests_and_hobbies",
              text: "Enjoys reading",
            },
          ],
          last_call: null,
          discussed: [],
        };
      },
    );
    return (
      result?.facts.length === 1 && result.facts[0].text === "Enjoys painting"
    );
  } catch {
    return false;
  }
}

export async function checkinDiagnostic(_req: Request, res: Response) {
  res.set("Cache-Control", "private, no-store");
  const [model, project, extraction] = await Promise.all([
    inspectWriter(),
    checkProject(),
    synthetic(),
  ]);
  const consent =
    hasWriterConsent({ memory: true, ai_memory: true }) &&
    !hasWriterConsent({ memory: true }) &&
    !hasWriterConsent({ ai_memory: true }) &&
    !hasWriterConsent({});
  res.json({
    consent,
    model,
    project,
    extraction,
    memory: process.env.CHECKIN_MEMORY_ENABLED === "true",
    writer: process.env.CHECKIN_MEMORY_WRITER_ENABLED === "true",
  });
}
