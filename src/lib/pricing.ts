export const MODEL_PRICING: Record<string, { input: number; output: number; name: string; provider: "anthropic" | "google" }> = {
  // Anthropic
  "claude-opus-4-6": { input: 5.0, output: 25.0, name: "Opus 4.6", provider: "anthropic" },
  "claude-sonnet-4-6": { input: 3.0, output: 15.0, name: "Sonnet 4.6", provider: "anthropic" },
  "claude-opus-4-5-20250115": { input: 5.0, output: 25.0, name: "Opus 4.5", provider: "anthropic" },
  "claude-sonnet-4-5-20250514": { input: 3.0, output: 15.0, name: "Sonnet 4.5", provider: "anthropic" },
  "claude-haiku-4-5-20251001": { input: 1.0, output: 5.0, name: "Haiku 4.5", provider: "anthropic" },
  "claude-sonnet-4-20250514": { input: 3.0, output: 15.0, name: "Sonnet 4", provider: "anthropic" },
  "claude-opus-4-20250514": { input: 15.0, output: 75.0, name: "Opus 4", provider: "anthropic" },
  // Google
  "gemini-2.5-flash": { input: 0.15, output: 0.6, name: "Gemini 2.5 Flash", provider: "google" },
  "gemini-2.5-pro": { input: 1.25, output: 10.0, name: "Gemini 2.5 Pro", provider: "google" },
};

export function getModelName(model: string): string {
  return MODEL_PRICING[model]?.name || model;
}

export function getProvider(model: string): "anthropic" | "google" {
  return MODEL_PRICING[model]?.provider || "anthropic";
}

export function calculateCost(model: string, inputTokens: number, outputTokens: number): number {
  const pricing = MODEL_PRICING[model] || { input: 3.0, output: 15.0 };
  return (inputTokens * pricing.input + outputTokens * pricing.output) / 1_000_000;
}
