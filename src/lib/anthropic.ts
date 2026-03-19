import Anthropic from '@anthropic-ai/sdk';
import type { ResearchResult, ContactCategory, DocAttachment, TokenUsage } from './types';
import { getModelName, calculateCost } from './pricing';
import { buildResearchPrompt } from './research-prompt';

function getClient(): Anthropic {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || key.length < 20) {
    console.error('[Anthropic] API key missing or placeholder. Length:', key?.length, 'Starts:', key?.substring(0, 12));
    throw new Error('ANTHROPIC_API_KEY is not set. Please add your real API key to .env.local');
  }
  console.log('[Anthropic] Using key length:', key.length, 'starts:', key.substring(0, 12));
  return new Anthropic({ apiKey: key });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractUsage(r: any) { return { input_tokens: r?.usage?.input_tokens || 0, output_tokens: r?.usage?.output_tokens || 0 }; }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function extractText(r: any): string { if (!r?.content?.length) return ''; return r.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n'); }

function parseJSON<T>(text: string): T {
  const clean = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
  const m = clean.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('No JSON object found in AI response');
  return JSON.parse(m[0]);
}

export async function claudeWebResearch(
  input: { name: string; email?: string; linkedin_url?: string; position?: string; company?: string; additional_context?: string },
  model: string,
): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const response = await (getClient().messages.create as any)({
    model, max_tokens: 4096,
    tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
    messages: [{ role: "user", content: buildResearchPrompt(input) }],
  });
  const u = extractUsage(response);
  return { text: extractText(response), inputTokens: u.input_tokens, outputTokens: u.output_tokens };
}

export function parseResearchResult(
  rawText: string,
  inputData: { name: string; email?: string; linkedin_url?: string; position?: string; company?: string },
  hubspotData: string,
  gmailData: string,
  hubspotSearched: boolean = true,
  gmailSearched: boolean = true,
): ResearchResult {
  const { ResearchResultSchema, parseAIResponse } = require('./schemas');
  const parsed = parseAIResponse(rawText, ResearchResultSchema, 'Research');

  let d: any = {};
  if (parsed.success) {
    d = parsed.data;
    console.log('[Research] Zod-validated fields:', Object.keys(d).join(', '), 'talking_points:', d.talking_points?.length);
  } else {
    console.warn('[Research] Zod parse failed, trying manual:', parsed.error);
    try { d = parseJSON<Record<string, unknown>>(rawText); } catch { d = {}; }
  }

  const hubspotFound = hubspotSearched && !!hubspotData && !hubspotData.includes('not configured') && !hubspotData.startsWith('No matching') && !hubspotData.startsWith('No contact') && !hubspotData.startsWith('HubSpot error') && !hubspotData.startsWith('Error');
  const gmailFound = gmailSearched && !!gmailData && !gmailData.includes('not connected') && !gmailData.startsWith('No email') && !gmailData.startsWith('Gmail error');

  // Parse talking points (handles both Zod-parsed array and legacy formats)
  let talkingPoints: { title: string; text: string; source: string }[] = [];
  if (Array.isArray(d.talking_points)) {
    talkingPoints = d.talking_points.filter((tp: any) => tp && typeof tp.text === 'string').map((tp: any) => ({
      title: tp.title || tp.text?.split(/[,.\-]/)[0]?.trim().slice(0, 30) || 'Info',
      text: tp.text, source: tp.source || 'web',
    }));
  } else if (Array.isArray(d.key_facts)) {
    talkingPoints = (d.key_facts as string[]).map(f => ({ title: f.split(/[,.\-]/)[0]?.trim().slice(0, 30) || 'Info', text: f, source: 'web' }));
  }

  return {
    person_name: d.person_name || inputData.name,
    current_role: d.current_role || inputData.position || '',
    company: d.company || inputData.company || '',
    location: d.location || null,
    linkedin_url: d.linkedin_url || inputData.linkedin_url || null,
    email_found: d.email_found || inputData.email || null,
    confidence: (['high', 'medium', 'low'].includes(d.confidence) ? d.confidence : 'medium') as 'high' | 'medium' | 'low',
    executive_summary: d.executive_summary || d.summary || 'Research complete.',
    talking_points: talkingPoints,
    suggested_category: ((d.suggested_category || 'other') as ContactCategory),
    sources_used: { hubspot: hubspotFound, gmail: gmailFound, web: true },
    detailed_research: (d.detailed_research as string) || rawText,
  };
}

export function assessResultQuality(result: ResearchResult, linkedinUrl?: string, linkedinProfile?: any): 'good' | 'partial' | 'empty' {
  const EMPTY_SUMMARIES = ['No summary available.', 'Research complete.', 'No summary available', 'Research complete', ''];
  const summary = (result.executive_summary || '').trim();
  const hasSummary = summary.length > 30 && !EMPTY_SUMMARIES.includes(summary) && !summary.startsWith('Based on CRM data') && !summary.startsWith('No external');
  const hasTalkingPoints = Array.isArray(result.talking_points) && result.talking_points.length > 0;
  const hasRole = !!(result.current_role && result.current_role.length > 0 && result.current_role !== 'Unknown');

  // Check if name looks like an unresolved slug (single word, no spaces)
  const nameLooksLikeSlug = result.person_name && !result.person_name.includes(' ') && result.person_name.length < 30;
  if (nameLooksLikeSlug && linkedinUrl) {
    if (hasSummary) return 'partial';
    return 'empty';
  }

  // Weighted confidence scoring that properly values LinkedIn data
  const confidence = assessConfidence(result, linkedinProfile);
  if (confidence === 'high' && hasSummary) return 'good';
  if (confidence === 'high' && (hasTalkingPoints || hasRole)) return 'good';

  if (hasSummary && hasTalkingPoints && hasRole) return 'good';
  if (hasSummary || (hasRole && hasTalkingPoints)) return 'partial';
  return 'empty';
}

export function assessConfidence(research: any, linkedinProfile?: any): 'high' | 'medium' | 'low' {
  let score = 0;

  if (linkedinProfile?.name) score += 2;
  if (linkedinProfile?.current_company) score += 1;
  if (linkedinProfile?.about && linkedinProfile.about.length > 50) score += 2;
  if (linkedinProfile?.experience?.length > 0) score += 1;
  if (linkedinProfile?.location) score += 1;
  if (linkedinProfile?.organizations?.length > 0) score += 1;

  if (research?.executive_summary && research.executive_summary.length > 50) score += 2;
  if (research?.talking_points?.length >= 3) score += 1;
  if (research?.email_found) score += 1;

  if (score >= 6) return 'high';
  if (score >= 3) return 'medium';
  return 'low';
}

// Generate outreach via Claude
export async function generateOutreach(
  input: {
    research: ResearchResult;
    category: ContactCategory;
    blurb: string;
    template_instructions: string;
    doc_urls: { deck?: string; one_pager?: string };
    doc_to_attach: DocAttachment;
    warm_intro?: { introducer: string };
    selected_talking_points?: string[];
  },
  model: string = 'claude-sonnet-4-6',
): Promise<{ linkedin_message: string; email_subject: string; email_body: string; usage: TokenUsage }> {
  const r = input.research;
  const tps = input.selected_talking_points || [];

  const parts: string[] = [
    `You are writing cold outreach for Luca Buratto, CEO of LUBU Technologies (lubu.ai).`,
    `\nABOUT LUBU:\n${input.blurb}`,
    `\nTEMPLATE INSTRUCTIONS:\n${input.template_instructions}`,
    `\nABOUT THE RECIPIENT:`,
    `Name: ${r.person_name || 'Unknown'}`,
    `Role: ${r.current_role || 'Unknown'} at ${r.company || 'Unknown'}`,
    r.location ? `Location: ${r.location}` : '',
    `\nRESEARCH SUMMARY:\n${r.executive_summary || 'No summary available.'}`,
  ];

  if (tps.length > 0) {
    parts.push(`\nKEY POINTS TO REFERENCE (use these to personalize):`);
    tps.forEach(tp => parts.push(`- ${tp}`));
  }

  if (input.warm_intro) {
    parts.push(`\nThis is a WARM INTRO from ${input.warm_intro.introducer}. Reference this naturally.`);
  } else {
    // Check if gmail data mentions prior outreach
    const detail = r.detailed_research || '';
    if (detail.toLowerCase().includes('no reply') || detail.toLowerCase().includes('no response')) {
      parts.push(`\nNOTE: Luca has previously emailed this person with no reply. This should be a follow-up, not a first touch. Acknowledge the prior outreach briefly.`);
    }
  }

  if (input.doc_to_attach === 'deck' && input.doc_urls.deck) {
    parts.push(`\nInclude this link naturally in the email: ${input.doc_urls.deck}`);
  }
  if (input.doc_to_attach === 'one_pager' && input.doc_urls.one_pager) {
    parts.push(`\nInclude this link naturally in the email: ${input.doc_urls.one_pager}`);
  }
  if (input.doc_to_attach === 'both') {
    if (input.doc_urls.deck) parts.push(`\nInclude deck link: ${input.doc_urls.deck}`);
    if (input.doc_urls.one_pager) parts.push(`\nInclude one-pager link: ${input.doc_urls.one_pager}`);
  }

  parts.push(`
GENERATE TWO PIECES:

1. LINKEDIN CONNECTION NOTE:
- MAXIMUM 300 characters (hard LinkedIn limit, count carefully)
- Personal, reference something specific about them
- No generic filler, no exclamation marks
- Never use em dashes. Use colons, commas, parentheses, or periods.
- Sign off with just "Luca" or no sign-off

2. EMAIL:
- Subject: short, specific, no clickbait
- Body: concise, direct, no hype, no exclamation marks
- Never use em dashes. Use colons, commas, parentheses, or periods.
- Reference something specific from the key points
- Sign off: "Warm regards,\\nLuca"

Respond ONLY in JSON (no markdown fences):
{"linkedin_message": "...", "email_subject": "...", "email_body": "..."}`);

  const prompt = parts.filter(Boolean).join('\n');

  console.log('[Draft] Calling Claude', model, 'prompt length:', prompt.length);
  const response = await getClient().messages.create({ model, max_tokens: 2048, messages: [{ role: "user", content: prompt }] });
  const u = extractUsage(response);
  const text = extractText(response);
  console.log('[Draft] Response length:', text.length);
  const drafts = parseJSON<{ linkedin_message: string; email_subject: string; email_body: string }>(text);
  return { ...drafts, usage: { input_tokens: u.input_tokens, output_tokens: u.output_tokens, model: getModelName(model), estimated_cost: calculateCost(model, u.input_tokens, u.output_tokens) } };
}

// Generate outreach via Gemini
export async function geminiGenerateOutreach(
  input: {
    research: ResearchResult;
    category: ContactCategory;
    blurb: string;
    template_instructions: string;
    doc_urls: { deck?: string; one_pager?: string };
    doc_to_attach: DocAttachment;
    warm_intro?: { introducer: string };
    selected_talking_points?: string[];
  },
  model: string,
): Promise<{ linkedin_message: string; email_subject: string; email_body: string; usage: TokenUsage }> {
  const { geminiGenerate } = await import('./gemini');
  const tpText = input.selected_talking_points?.length
    ? `\nTALKING POINTS:\n${input.selected_talking_points.map(t => `- ${t}`).join('\n')}`
    : '';

  const prompt = `Write cold outreach for Luca Buratto, CEO of LUBU Technologies (lubu.ai).
ABOUT LUBU: ${input.blurb}
INSTRUCTIONS: ${input.template_instructions}
RECIPIENT: ${input.research.person_name}, ${input.research.current_role} at ${input.research.company}
SUMMARY: ${input.research.executive_summary}${tpText}
CATEGORY: ${input.category}
${input.warm_intro ? `Warm intro by ${input.warm_intro.introducer}.` : 'Cold outreach.'}
${input.doc_to_attach === 'deck' ? `Include link: ${input.doc_urls.deck}` : ''}${input.doc_to_attach === 'one_pager' ? `Include link: ${input.doc_urls.one_pager}` : ''}

Generate: 1) LinkedIn note (max 300 chars, no exclamation marks, NEVER em dashes) 2) Email (short subject, concise body, NEVER em dashes, sign "Warm regards, Luca")
Respond ONLY in JSON: {"linkedin_message":"...","email_subject":"...","email_body":"..."}`;

  console.log('[Draft] Calling Gemini', model);
  const resp = await geminiGenerate(model, prompt);
  const drafts = parseJSON<{ linkedin_message: string; email_subject: string; email_body: string }>(resp.text);
  return { ...drafts, usage: { input_tokens: resp.inputTokens, output_tokens: resp.outputTokens, model: getModelName(model), estimated_cost: calculateCost(model, resp.inputTokens, resp.outputTokens) } };
}
