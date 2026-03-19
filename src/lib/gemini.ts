import { GoogleGenAI } from "@google/genai";
import { buildResearchPrompt } from "./research-prompt";

function getClient() {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'xxxxx' || key.length < 10) {
    console.log('[Gemini] API key missing or placeholder. Length:', key?.length);
    return null;
  }
  console.log('[Gemini] Using key length:', key.length, 'starts:', key.substring(0, 8));
  return new GoogleGenAI({ apiKey: key });
}

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY;
  return !!key && key !== 'xxxxx' && key.length > 5;
}

export async function geminiResearch(input: {
  name: string;
  email?: string;
  linkedin_url?: string;
  position?: string;
  company?: string;
  additional_context?: string;
  model: string;
}): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const client = getClient();
  if (!client) throw new Error("Gemini API key not configured. Add GEMINI_API_KEY to .env.local or switch to a Claude model in Settings.");

  const response = await client.models.generateContent({
    model: input.model,
    contents: buildResearchPrompt(input),
    config: { tools: [{ googleSearch: {} }] },
  });

  return {
    text: response.text || "",
    inputTokens: response.usageMetadata?.promptTokenCount || 0,
    outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
  };
}

export async function geminiGenerate(model: string, prompt: string): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const client = getClient();
  if (!client) throw new Error("Gemini API key not configured.");

  const response = await client.models.generateContent({ model, contents: prompt });
  return {
    text: response.text || "",
    inputTokens: response.usageMetadata?.promptTokenCount || 0,
    outputTokens: response.usageMetadata?.candidatesTokenCount || 0,
  };
}
