import { z } from "zod/v4";

export const ResearchResultSchema = z.object({
  person_name: z.string().default("Unknown"),
  current_role: z.string().default(""),
  company: z.string().default(""),
  location: z.string().nullable().default(null),
  linkedin_url: z.string().nullable().default(null),
  email_found: z.string().nullable().default(null),
  confidence: z.enum(["high", "medium", "low"]).default("medium"),
  executive_summary: z.string().default("No summary available."),
  talking_points: z.array(z.object({
    title: z.string(),
    text: z.string(),
    source: z.string().default("web"),
  })).default([]),
  suggested_category: z.string().default("other"),
  detailed_research: z.string().default(""),
  sources: z.array(z.object({
    url: z.string().optional(),
    title: z.string(),
  })).default([]),
});

export const DraftResultSchema = z.object({
  linkedin_message: z.string(),
  email_subject: z.string(),
  email_body: z.string(),
});

export function parseAIResponse<T>(
  raw: string,
  schema: z.ZodType<T>,
  context: string,
): { success: true; data: T } | { success: false; error: string } {
  try {
    let cleaned = raw.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/\s*```$/i, "");
    const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return { success: false, error: `[${context}] No JSON object found` };

    let jsonStr = jsonMatch[0].replace(/,\s*([\]}])/g, "$1");
    const parsed = JSON.parse(jsonStr);
    const validated = schema.safeParse(parsed);

    if (!validated.success) {
      console.error(`[${context}] Zod validation issues:`, validated.error.issues.map((i: any) => i.message));
      // Try merging with defaults
      const withDefaults = schema.safeParse({});
      if (withDefaults.success) {
        const merged = { ...(withDefaults.data as any), ...parsed };
        const re = schema.safeParse(merged);
        if (re.success) return { success: true, data: re.data };
      }
      // Still return what we parsed even if validation failed
      return { success: true, data: parsed as T };
    }

    return { success: true, data: validated.data };
  } catch (e: any) {
    console.error(`[${context}] Parse error:`, e.message);
    console.error(`[${context}] Raw (first 300):`, raw.substring(0, 300));
    return { success: false, error: `[${context}] Parse failed: ${e.message}` };
  }
}
