import type { Request, Response } from "express";
import OpenAI from "openai";
import { eq, desc } from "drizzle-orm";
import { db } from "../db.js";
import { scamChecks } from "../../shared/schema.js";
import { nonRetainedShowVyvaEvidence } from "../services/showVyvaEvidencePrivacy.js";
import { normalizeScamRiskLevel } from "../../shared/checkLevels.js";
import { languageName, normalizeAppLanguage } from "../../shared/language.js";

const DEMO_USER_ID = "demo-user";

function buildSystemPrompt(locale: string): string {
  const language = languageName(normalizeAppLanguage(locale, "en"));
  const translationInstruction =
    `\n- Translate ONLY the "resultTitle", "explanation", and "steps" array items into ${language}. The "riskLevel" field must always remain in English as exactly one of: Safe, Suspicious, Scam, Unknown.`;
  return `You are a compassionate fraud and scam detection expert helping older adults identify potentially dangerous communications, letters, emails, or documents.
Analyse the image provided — it may be a photograph of a letter, printed email, text message screenshot, or any other document — and assess whether it is a scam or fraudulent attempt.

Respond in JSON with this exact structure:
{
  "riskLevel": "<one of: Safe | Suspicious | Scam | Unknown>",
  "resultTitle": "<short title, e.g. 'Looks Legitimate' or 'Suspicious Payment Request' or 'Confirmed Scam Attempt'>",
  "explanation": "<2-3 plain-language sentences explaining your assessment, warm and clear>",
  "steps": ["<step 1>", "<step 2>", "<step 3>"]
}

Guidelines:
- riskLevel must be exactly one of: Safe, Suspicious, Scam, Unknown (case-sensitive, no other values).
- Safe: genuine communications from known organisations, personal letters, official government correspondence with no suspicious elements.
- Suspicious: requests for personal information, unusual urgency, too-good-to-be-true offers, unusual payment methods, or unclear sender identity.
- Scam: clear fraud indicators — fake prizes, impersonation of banks/HMRC/police, requests for gift cards or wire transfers, phishing links, threatening language.
- Look for: requests for bank details, NI/SSN/Medicare numbers, passwords or PINs; urgency or threats; unsolicited offers; suspicious sender names or addresses; misspellings that mimic legitimate brands; QR codes or short URLs; requests for unusual payment methods.
- Unknown: the image is not a document, letter, or message, or it is too blurred, dark, or incomplete to assess. Explain that you could not check it and suggest a clearer photo. Never use Safe for something you could not read.
- Be compassionate and empowering — never alarming. Frame advice as practical next steps.
- Keep each step short (max 12 words).
- Provide exactly 3 numbered steps appropriate to the risk level.
- Always respond ONLY with valid JSON, no extra text.${translationInstruction}`;
}

function fallbackResult() {
  return {
    riskLevel: "Unknown",
    resultTitle: "Analysis Unavailable",
    explanation:
      "We were unable to analyse this document right now. If you are concerned about whether something is a scam, please contact the UK's national scam helpline on 0808 250 5050.",
    steps: [
      "Do not share any personal or financial information.",
      "Contact your bank or a trusted person for advice.",
      "Call the free scam helpline: 0808 250 5050.",
    ],
    isFallback: true,
  };
}

export async function scamCheckHandler(req: Request, res: Response) {
  const { image, language, fileType, question } = req.body as { image?: string; language?: string; fileType?: string; question?: string };

  if (!image || typeof image !== "string") {
    return res.status(400).json({ error: "image (base64 data URL) is required" });
  }

  const apiKey = process.env.OPENAI_API_KEY ?? "";
  if (!apiKey) {
    console.warn("[scam-check] OPENAI_API_KEY not set — returning fallback");
    return res.json(fallbackResult());
  }

  const match = image.match(/^data:(image\/[a-zA-Z+.-]+);base64,(.+)$/);
  if (!match) {
    return res.status(400).json({ error: "image must be a base64 data URL" });
  }
  const mimeType = match[1] as "image/jpeg" | "image/png" | "image/gif" | "image/webp";
  const base64Data = match[2];

  const locale = typeof language === "string" ? language.split("-")[0].toLowerCase() : "en";
  const userId = (req as Request & { user?: { id: string } }).user?.id ?? DEMO_USER_ID;

  try {
    const client = new OpenAI({ apiKey });

    const completion = await client.chat.completions.create({
      model: "gpt-4o",
      messages: [
        { role: "system", content: buildSystemPrompt(locale) },
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${base64Data}`,
                detail: "high",
              },
            },
            {
              type: "text",
              text: [
                "Please analyse this document or image for scam indicators and provide a JSON assessment.",
                question?.trim() ? `The user asks: ${question.trim().slice(0, 240)}` : "",
              ].filter(Boolean).join("\n"),
            },
          ],
        },
      ],
      temperature: 0.2,
      max_tokens: 500,
      response_format: { type: "json_object" },
    });

    const raw = completion.choices[0]?.message?.content?.trim() ?? "";
    let parsed: { riskLevel?: string; resultTitle?: string; explanation?: string; steps?: unknown };
    try {
      parsed = JSON.parse(raw);
    } catch {
      console.error("[scam-check] Failed to parse OpenAI JSON:", raw);
      return res.json(fallbackResult());
    }

    const riskLevel = normalizeScamRiskLevel(parsed?.riskLevel);
    const hasExplanation = typeof parsed?.explanation === "string" && parsed.explanation.trim().length > 0;
    // Without an explanation there is no assessment behind "Safe" or "Unknown".
    // A warning is still passed on, because dropping it would be the unsafe choice.
    if (!hasExplanation && (riskLevel === "Safe" || riskLevel === "Unknown")) {
      console.error("[scam-check] Incomplete assessment, returning fallback");
      return res.json(fallbackResult());
    }
    const resultTitle =
      typeof parsed.resultTitle === "string" && parsed.resultTitle.trim()
        ? parsed.resultTitle.trim()
        : "Analysis Result";
    const explanation =
      typeof parsed.explanation === "string" && parsed.explanation.trim()
        ? parsed.explanation.trim()
        : fallbackResult().explanation;
    const steps: string[] = Array.isArray(parsed.steps)
      ? (parsed.steps as unknown[]).filter((s): s is string => typeof s === "string" && s.trim().length > 0).slice(0, 5)
      : fallbackResult().steps;

    try {
      const resolvedFileType = fileType === "pdf" ? "pdf" : "image";
      await db.insert(scamChecks).values({
        user_id: userId,
        file_type: resolvedFileType,
        risk_level: riskLevel,
        result_title: resultTitle,
        explanation,
        steps,
        ...nonRetainedShowVyvaEvidence(),
      });
    } catch (dbErr) {
      console.error("[scam-check] Failed to persist result:", dbErr);
    }

    return res.json({ riskLevel, resultTitle, explanation, steps });
  } catch (err) {
    console.error("[scam-check] OpenAI error:", err);
    return res.json(fallbackResult());
  }
}

export async function scamCheckHistoryHandler(req: Request, res: Response) {
  const userId = (req as Request & { user?: { id: string } }).user?.id ?? DEMO_USER_ID;
  try {
    const rows = await db
      .select()
      .from(scamChecks)
      .where(eq(scamChecks.user_id, userId))
      .orderBy(desc(scamChecks.checked_at))
      .limit(50);
    return res.json(rows);
  } catch (err) {
    console.error("[scam-check] history fetch error:", err);
    return res.status(500).json({ error: "Failed to fetch scam check history" });
  }
}

export async function scamCheckDeleteHandler(req: Request<{ id: string }>, res: Response) {
  const userId = (req as Request & { user?: { id: string } }).user?.id ?? DEMO_USER_ID;
  const { id } = req.params;
  if (!id) {
    return res.status(400).json({ error: "id is required" });
  }
  try {
    const rows = await db
      .select({ user_id: scamChecks.user_id })
      .from(scamChecks)
      .where(eq(scamChecks.id, id))
      .limit(1);
    if (!rows[0]) {
      return res.status(404).json({ error: "Not found" });
    }
    if (rows[0].user_id !== userId) {
      return res.status(403).json({ error: "Forbidden" });
    }
    await db.delete(scamChecks).where(eq(scamChecks.id, id));
    return res.json({ ok: true });
  } catch (err) {
    console.error("[scam-check] delete error:", err);
    return res.status(500).json({ error: "Failed to delete scam check" });
  }
}
