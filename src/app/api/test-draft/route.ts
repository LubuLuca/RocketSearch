import { NextResponse } from "next/server";
import { getSettings } from "@/lib/db";
import { DraftResultSchema, parseAIResponse } from "@/lib/schemas";

export async function GET() {
  const settings = getSettings();

  const testResearch = {
    person_name: "Scott Delp",
    current_role: "James H. Clark Professor of Bioengineering",
    company: "Stanford University",
    location: "Stanford, CA",
    email_found: "delp@stanford.edu",
    executive_summary: "Scott Delp is the founding chairman of Stanford Bioengineering and directs the Wu Tsai Human Performance Alliance. His lab builds AI models for gait analysis. Approach as a research data collaboration.",
    talking_points: [
      { title: "Wu Tsai Alliance", text: "Directs Stanford human performance research initiative", source: "web" },
      { title: "GaitDynamics", text: "Published gait AI model in Nature BME Jan 2026", source: "web" },
      { title: "6 Startups", text: "Co-founded six health tech companies", source: "web" },
    ],
    suggested_category: "research",
  };

  const category = "research";
  const blurb = (settings as any)[`blurb_${category}`] || "LUBU Technologies builds AI-powered biomechanical assessment platforms for PT clinics and sports organizations.";
  const templateInstructions = (settings as any)[`template_instructions_${category}`] || "Be concise and direct. Reference specific research. No exclamation marks. No em dashes.";
  const writingModel = settings.writing_model || "claude-sonnet-4-6";

  const formattedPoints = testResearch.talking_points.map(tp => `- ${tp.title}: ${tp.text}`).join("\n");

  const prompt = `You are writing cold outreach for Luca Buratto, CEO of LUBU Technologies (lubu.ai).

ABOUT LUBU:
${blurb}

TEMPLATE INSTRUCTIONS:
${templateInstructions}

ABOUT THE RECIPIENT:
Name: ${testResearch.person_name}
Role: ${testResearch.current_role} at ${testResearch.company}
Email: ${testResearch.email_found}

RESEARCH SUMMARY:
${testResearch.executive_summary}

KEY POINTS TO REFERENCE:
${formattedPoints}

GENERATE TWO PIECES:

1. LINKEDIN CONNECTION NOTE:
- MAXIMUM 300 characters (hard LinkedIn limit)
- Personal, reference something specific
- No exclamation marks, no em dashes

2. EMAIL:
- Subject: short, specific
- Body: concise, direct, no hype, no exclamation marks, no em dashes
- Sign off: "Warm regards,\\nLuca"

Respond ONLY in JSON (no markdown fences):
{"linkedin_message": "...", "email_subject": "...", "email_body": "..."}`;

  console.log("[Test Draft] Model:", writingModel, "Prompt length:", prompt.length);

  try {
    const isGemini = writingModel.startsWith("gemini");
    let responseText = "";
    let inputTokens = 0;
    let outputTokens = 0;

    if (isGemini) {
      const { GoogleGenAI } = require("@google/genai");
      const key = process.env.GEMINI_API_KEY;
      console.log("[Test Draft] Gemini key length:", key?.length);
      if (!key || key.length < 10) return NextResponse.json({ error: "GEMINI_API_KEY not set" }, { status: 500 });
      const client = new GoogleGenAI({ apiKey: key });
      const response = await client.models.generateContent({ model: writingModel, contents: prompt });
      responseText = response.text || "";
      inputTokens = response.usageMetadata?.promptTokenCount || 0;
      outputTokens = response.usageMetadata?.candidatesTokenCount || 0;
    } else {
      const Anthropic = require("@anthropic-ai/sdk").default;
      const key = process.env.ANTHROPIC_API_KEY;
      console.log("[Test Draft] Anthropic key length:", key?.length);
      if (!key || key.length < 15) return NextResponse.json({ error: `ANTHROPIC_API_KEY invalid (length: ${key?.length})` }, { status: 500 });
      const client = new Anthropic({ apiKey: key });
      const response = await client.messages.create({ model: writingModel, max_tokens: 2048, messages: [{ role: "user", content: prompt }] });
      responseText = response.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
      inputTokens = response.usage?.input_tokens || 0;
      outputTokens = response.usage?.output_tokens || 0;
    }

    console.log("[Test Draft] Raw response (first 300):", responseText.substring(0, 300));
    console.log("[Test Draft] Tokens:", inputTokens, "/", outputTokens);

    const parsed = parseAIResponse(responseText, DraftResultSchema, "TestDraft");
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error, rawResponse: responseText, model: writingModel, tokens: { input: inputTokens, output: outputTokens } }, { status: 500 });
    }

    return NextResponse.json({ success: true, data: parsed.data, model: writingModel, tokens: { input: inputTokens, output: outputTokens } });
  } catch (e: any) {
    console.error("[Test Draft] Error:", e.message, e.stack?.split("\n").slice(0, 3));
    return NextResponse.json({ error: e.message, model: writingModel }, { status: 500 });
  }
}
