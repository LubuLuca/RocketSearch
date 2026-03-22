/**
 * Two-pass external research pipeline.
 *
 * Pass 1 — Search Discovery: Gemini + Google Search grounding returns findings + URLs.
 * Pass 2 — Conditional Page Fetch: if discovery is weak, fetch top URLs for full text.
 * Final  — AI Synthesis: one Gemini call combines LinkedIn + search + pages into result JSON.
 */

import type { LinkedInProfile } from './linkedin-provider';
import { getPromptTemplate, renderTemplate } from './db';

// ── Types ────────────────────────────────────────────────

export interface DiscoveryUrl {
  url: string;
  title: string;
  type: 'university_profile' | 'lab_page' | 'publication' | 'company_page' | 'news' | 'conference' | 'portfolio' | 'directory' | 'other';
  relevance: 'high' | 'medium' | 'low';
}

export interface DiscoveryResult {
  findings: string;
  urls_found: DiscoveryUrl[];
  has_rich_data: boolean;
}

export interface FetchedPage {
  url: string;
  title: string;
  text: string;
  length: number;
}

export interface SynthesisInput {
  personName: string;
  company?: string;
  position?: string;
  email?: string;
  linkedinUrl?: string;
  linkedinProfile: LinkedInProfile | null;
  discoveryFindings: string;
  fetchedPages: FetchedPage[];
  hubspotData?: string;
  gmailData?: string;
  hasUnansweredOutreach?: boolean;
}

// ── URL Cleaning ─────────────────────────────────────────

export function cleanLinkedInUrl(url: string): string {
  if (!url) return url;
  let cleaned = url.trim();

  // Strip query parameters
  const questionMark = cleaned.indexOf('?');
  if (questionMark !== -1) cleaned = cleaned.substring(0, questionMark);

  // Strip hash fragments
  const hash = cleaned.indexOf('#');
  if (hash !== -1) cleaned = cleaned.substring(0, hash);

  // Remove trailing slashes
  cleaned = cleaned.replace(/\/+$/, '');

  // Ensure https
  if (cleaned.startsWith('http://')) cleaned = cleaned.replace('http://', 'https://');

  // Handle mobile URLs
  cleaned = cleaned.replace('://m.linkedin.com', '://www.linkedin.com');

  return cleaned;
}

// ── Constants ────────────────────────────────────────────

const SKIP_DOMAINS = new Set([
  'facebook.com', 'instagram.com', 'twitter.com', 'x.com',
  'zoominfo.com', 'rocketreach.com', 'yellowpages.com', 'yelp.com',
  'linkedin.com', 'tiktok.com', 'pinterest.com', 'reddit.com',
  'glassdoor.com', 'indeed.com', 'crunchbase.com',
]);

const DOMAIN_PRIORITY: Record<string, number> = {
  '.edu': 10, '.gov': 9, '.org': 7,
  'nature.com': 8, 'sciencedirect.com': 8, 'pubmed.ncbi.nlm.nih.gov': 8,
  'scholar.google.com': 8, 'researchgate.net': 7, 'ncbi.nlm.nih.gov': 8,
  'ieee.org': 7, 'springer.com': 7, 'wiley.com': 7,
};

const TYPE_PRIORITY: Record<string, number> = {
  university_profile: 10, lab_page: 9, publication: 8,
  company_page: 7, conference: 6, news: 5, portfolio: 4, directory: 2, other: 1,
};

// ── Step 1: Search Discovery ─────────────────────────────

export function buildDiscoveryPrompt(
  personName: string,
  company?: string,
  linkedinProfile?: LinkedInProfile | null,
  disambigHint?: string,
): string {
  const template = getPromptTemplate('research_discovery');
  if (!template) {
    // Hardcoded fallback (should never happen if DB is seeded)
    return _buildDiscoveryPromptFallback(personName, company, linkedinProfile, disambigHint);
  }

  // Build LinkedIn section
  let linkedinSection = '';
  if (linkedinProfile) {
    const parts: string[] = ['LINKEDIN PROFILE (already scraped):'];
    parts.push(`Name: ${linkedinProfile.name}`);
    if (linkedinProfile.current_title) parts.push(`Title: ${linkedinProfile.current_title}`);
    if (linkedinProfile.current_company) parts.push(`Company: ${linkedinProfile.current_company}`);
    if (linkedinProfile.location) parts.push(`Location: ${linkedinProfile.location}`);
    if (linkedinProfile.about) parts.push(`About: ${linkedinProfile.about.substring(0, 500)}`);
    if (linkedinProfile.education_summary) parts.push(`Education: ${linkedinProfile.education_summary}`);
    if (linkedinProfile.experience?.length) {
      parts.push(`Experience: ${linkedinProfile.experience.slice(0, 4).map(e => `${e.title} at ${e.company}`).join('; ')}`);
    }
    if (linkedinProfile.organizations?.length) {
      parts.push(`Organizations: ${linkedinProfile.organizations.map(o => o.name).join(', ')}`);
    }
    linkedinSection = parts.join('\n');
  }

  return renderTemplate(template, {
    name: personName,
    company: company || '',
    linkedin_section: linkedinSection,
    company_line: company ? `Company: ${company}` : '',
    company_suffix: company ? ' ' + company : '',
    disambig_hint: disambigHint || '',
    company_search_line: linkedinProfile?.current_company ? `4. "${personName} ${linkedinProfile.current_company}" publications OR research OR news` : '',
  });
}

// Fallback if template is missing
function _buildDiscoveryPromptFallback(personName: string, company?: string, linkedinProfile?: LinkedInProfile | null, disambigHint?: string): string {
  const lines: string[] = [];
  lines.push('Research this person for business outreach by LUBU Technologies (AI-powered biomechanical assessment platform for PT clinics and sports organizations).');
  lines.push('');
  lines.push(`Person: ${personName}`);
  if (company) lines.push(`Company: ${company}`);
  if (disambigHint) lines.push(disambigHint);
  lines.push('');
  lines.push('Return JSON ONLY (no markdown fences):');
  lines.push('{"findings": "...", "urls_found": [...], "has_rich_data": true/false}');
  return lines.join('\n');
}

export function parseDiscoveryResult(rawText: string): DiscoveryResult {
  const fallback: DiscoveryResult = { findings: '', urls_found: [], has_rich_data: false };

  if (!rawText || rawText.trim().length === 0) {
    console.log('[Discovery] Empty raw response');
    return fallback;
  }

  // Full raw response for debugging
  console.log(`[Discovery] === RAW RESPONSE FULL (${rawText.length} chars) ===`);
  console.log(rawText);
  console.log(`[Discovery] === END RAW RESPONSE ===`);
  console.log(`[Discovery] Contains "urls_found": ${rawText.includes('urls_found')}`);
  console.log(`[Discovery] Contains "http": ${rawText.includes('http')}`);
  console.log(`[Discovery] Looks like JSON: ${rawText.trim().startsWith('{')}`);

  // Try JSON parse first
  let parsed: any = null;
  try {
    const clean = rawText.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();

    // Balanced brace extraction
    const firstBrace = clean.indexOf('{');
    if (firstBrace !== -1) {
      let depth = 0;
      for (let i = firstBrace; i < clean.length; i++) {
        if (clean[i] === '{') depth++;
        else if (clean[i] === '}') depth--;
        if (depth === 0) {
          const jsonStr = clean.substring(firstBrace, i + 1);
          // Remove trailing commas before } or ]
          const sanitized = jsonStr.replace(/,\s*([}\]])/g, '$1');
          parsed = JSON.parse(sanitized);
          console.log(`[Discovery] JSON parse succeeded. Keys: ${Object.keys(parsed).join(', ')}`);
          break;
        }
      }
    }
  } catch (e: any) {
    console.log(`[Discovery] JSON parse failed: ${e.message}`);
  }

  // Extract findings
  let findings = '';
  if (parsed && typeof parsed.findings === 'string') {
    findings = parsed.findings;
  } else {
    // Use the full raw text as findings (it might be plain-text search results)
    findings = rawText.substring(0, 3000);
    console.log(`[Discovery] No parsed findings field, using raw text (${findings.length} chars)`);
  }

  // Extract URLs from parsed JSON
  let urls: DiscoveryUrl[] = [];
  if (parsed && Array.isArray(parsed.urls_found)) {
    urls = parsed.urls_found
      .filter((u: any) => u && typeof u.url === 'string' && u.url.startsWith('http'))
      .map((u: any) => ({
        url: u.url,
        title: u.title || '',
        type: u.type || 'other',
        relevance: u.relevance || 'medium',
      }));
    console.log(`[Discovery] URLs from JSON: ${urls.length}`);
  }

  // If JSON had no URLs, try regex extraction from raw text
  if (urls.length === 0) {
    const urlMatches = rawText.match(/https?:\/\/[^\s"'<>,)}\]]+/g) || [];
    const unique = [...new Set(urlMatches)].filter(u => !u.includes('linkedin.com'));
    if (unique.length > 0) {
      urls = unique.slice(0, 10).map(u => ({
        url: u.replace(/[.)]+$/, ''), // strip trailing punctuation
        title: '',
        type: 'other' as const,
        relevance: 'medium' as const,
      }));
      console.log(`[Discovery] URLs from regex fallback: ${urls.length} — ${urls.slice(0, 3).map(u => u.url).join(', ')}`);
    }
  }

  if (urls.length > 0) {
    console.log(`[Discovery] First 3 URLs: ${urls.slice(0, 3).map(u => `${u.url} (${u.type}/${u.relevance})`).join(', ')}`);
  } else {
    console.log(`[Discovery] No URLs found in response (neither JSON nor regex)`);
  }

  const hasRich = parsed?.has_rich_data === true;
  console.log(`[Discovery] Result: findings=${findings.length} chars, urls=${urls.length}, has_rich_data=${hasRich}`);

  return { findings, urls_found: urls, has_rich_data: hasRich };
}

// ── Step 2: Quality Gate ─────────────────────────────────

export function needsPageFetch(searchResult: DiscoveryResult, linkedinProfile: LinkedInProfile | null): boolean {
  if (searchResult.has_rich_data === true) return false;

  const findings = (searchResult.findings || '').trim();
  const highQualityUrls = (searchResult.urls_found || []).filter(u => u.relevance === 'high');
  const hasSufficientDetail = findings.length > 300;
  const hasEnoughSources = highQualityUrls.length >= 2;

  const strongLinkedIn =
    !!linkedinProfile?.name &&
    !!linkedinProfile?.current_company &&
    !!linkedinProfile?.location &&
    !!linkedinProfile?.about &&
    (linkedinProfile.about?.length || 0) > 100;

  if (strongLinkedIn && hasSufficientDetail && hasEnoughSources) {
    return false;
  }

  return true;
}

// ── Step 3: URL Ranking ──────────────────────────────────

function getDomain(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function isSkippedDomain(domain: string): boolean {
  return Array.from(SKIP_DOMAINS).some(d => domain.includes(d));
}

function domainScore(domain: string): number {
  for (const [key, score] of Object.entries(DOMAIN_PRIORITY)) {
    if (key.startsWith('.') ? domain.endsWith(key) : domain.includes(key)) return score;
  }
  return 3;
}

export function rankAndFilterUrls(urls: DiscoveryUrl[], maxCount: number = 3): DiscoveryUrl[] {
  const seenDomains = new Set<string>();
  const filtered: (DiscoveryUrl & { _score: number })[] = [];

  for (const u of urls) {
    const domain = getDomain(u.url);
    if (!domain || isSkippedDomain(domain) || seenDomains.has(domain)) continue;
    seenDomains.add(domain);

    const relScore = u.relevance === 'high' ? 5 : u.relevance === 'medium' ? 3 : 1;
    const typeScore = TYPE_PRIORITY[u.type] || 1;
    const dScore = domainScore(domain);
    filtered.push({ ...u, _score: relScore + typeScore + dScore });
  }

  filtered.sort((a, b) => b._score - a._score);
  return filtered.slice(0, maxCount).map(({ _score, ...rest }) => rest);
}

// ── Step 4: Page Fetch ───────────────────────────────────

export async function fetchPages(urls: DiscoveryUrl[]): Promise<FetchedPage[]> {
  const results: FetchedPage[] = [];

  for (const u of urls) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const resp = await fetch(u.url, {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; LUBUResearchBot/1.0)' },
        redirect: 'follow',
      });
      clearTimeout(timeout);

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
        console.log(`[Research] Skipping non-HTML: ${u.url} (${contentType})`);
        continue;
      }

      const html = await resp.text();
      if (html.length < 100) {
        console.log(`[Research] Skipping tiny page: ${u.url} (${html.length} chars)`);
        continue;
      }

      const text = extractText(html);
      if (text.length < 50) continue;

      results.push({ url: u.url, title: u.title, text, length: text.length });
      console.log(`[Research] Fetched page: ${u.url} → ${text.length} chars`);
    } catch (e: any) {
      console.log(`[Research] Page fetch failed: ${u.url} — ${e.message}`);
    }
  }

  return results;
}

// ── Step 5: HTML Text Extraction ─────────────────────────

function extractText(html: string): string {
  // Remove unwanted tags and their contents
  let text = html;
  const stripTags = ['script', 'style', 'nav', 'footer', 'header', 'noscript', 'svg', 'iframe', 'form'];
  for (const tag of stripTags) {
    text = text.replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), ' ');
  }
  // Strip all remaining HTML tags
  text = text.replace(/<[^>]+>/g, ' ');
  // Decode common HTML entities
  text = text.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
  // Normalize whitespace
  text = text.replace(/\s+/g, ' ').trim();
  // Limit to ~3000 characters
  return text.substring(0, 3000);
}

// ── Step 6: Two-Call Synthesis ────────────────────────────

/** Build the shared data context block used by both synthesis calls */
function buildDataContext(input: SynthesisInput): string {
  const lines: string[] = [];

  if (input.linkedinProfile) {
    const lp = input.linkedinProfile;
    lines.push('LINKEDIN PROFILE:');
    lines.push(`Name: ${lp.name}`);
    if (lp.role_display) lines.push(`Role: ${lp.role_display}`);
    else if (lp.headline) lines.push(`Headline: ${lp.headline}`);
    else if (lp.current_title) lines.push(`Title: ${lp.current_title}`);
    if (lp.current_company) lines.push(`Company: ${lp.current_company}`);
    if (lp.location) lines.push(`Location: ${lp.location}`);
    if (lp.about) lines.push(`About: ${lp.about}`);
    if (lp.education_summary) lines.push(`Education: ${lp.education_summary}`);
    if (lp.experience?.length) {
      lines.push('Experience:');
      for (const e of lp.experience.slice(0, 5)) {
        lines.push(`  - ${e.title} at ${e.company}${e.duration ? ` (${e.duration})` : ''}${e.description ? `: ${e.description.substring(0, 200)}` : ''}`);
      }
    }
    if (lp.organizations?.length) {
      lines.push(`Organizations: ${lp.organizations.map(o => `${o.name}${o.role ? ` (${o.role})` : ''}`).join(', ')}`);
    }
    lines.push('');
  }

  if (input.discoveryFindings) {
    lines.push('WEB SEARCH FINDINGS:');
    lines.push(input.discoveryFindings.substring(0, 3000));
    lines.push('');
  }

  if (input.fetchedPages.length > 0) {
    lines.push('FETCHED PAGE CONTENT:');
    for (const page of input.fetchedPages) {
      lines.push(`[${page.title}] ${page.text.substring(0, 1500)}`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

/** Call A prompt: identity + summary */
export function buildCallAPrompt(input: SynthesisInput): string {
  const template = getPromptTemplate('research_synthesis_a');
  const data = buildDataContext(input);
  if (template) {
    return renderTemplate(template, { data_context: data });
  }
  // Fallback
  return `${data}\nBased on the data above, write a research profile for business outreach by LUBU Technologies.\n\nRespond ONLY in JSON (no markdown fences):\n{"person_name":"...","current_role":"...","company":"...","location":"...","confidence":"high","about":"...","why_relevant":"..."}`;
}

/** Build compact evidence lines for Call B */
function buildEvidenceLines(input: SynthesisInput): string[] {
  const lines: string[] = [];
  const lp = input.linkedinProfile;

  if (lp?.role_display) lines.push(lp.role_display);
  if (lp?.current_company && lp.role_display && !lp.role_display.includes(lp.current_company)) lines.push(`Works at ${lp.current_company}`);
  if (lp?.about && lp.about.length > 20) {
    // Extract key phrases from about, not the full text
    const sentences = lp.about.split(/[.!?\n]/).map(s => s.trim()).filter(s => s.length > 15);
    for (const s of sentences.slice(0, 2)) {
      lines.push(s.length > 100 ? s.substring(0, 100) + '...' : s);
    }
  }
  if (lp?.experience?.length) {
    for (const e of lp.experience.slice(0, 3)) {
      const desc = e.description ? `: ${e.description.substring(0, 80)}` : '';
      lines.push(`${e.title} at ${e.company}${desc}`);
    }
  }
  if (lp?.organizations?.length) {
    lines.push(`Member of ${lp.organizations.slice(0, 4).map(o => o.name).join(', ')}`);
  }
  if (lp?.education_summary) lines.push(lp.education_summary.substring(0, 100));

  // Add top discovery/page insights (short)
  if (input.discoveryFindings) {
    const discSentences = input.discoveryFindings.split(/[.!?\n]/).map(s => s.trim()).filter(s => s.length > 20 && !s.startsWith('{') && !s.startsWith('"'));
    for (const s of discSentences.slice(0, 3)) {
      lines.push(s.length > 120 ? s.substring(0, 120) + '...' : s);
    }
  }
  if (input.fetchedPages.length > 0) {
    const pageSentences = input.fetchedPages[0].text.split(/[.!?\n]/).map(s => s.trim()).filter(s => s.length > 20);
    for (const s of pageSentences.slice(0, 2)) {
      lines.push(s.length > 120 ? s.substring(0, 120) + '...' : s);
    }
  }

  console.log(`[Call B] Compact evidence count: ${lines.length}`);
  return lines.slice(0, 12); // Max 12 evidence lines
}

/** Call B prompt: talking points (compact) */
export function buildCallBPrompt(input: SynthesisInput): string {
  const evidence = buildEvidenceLines(input);
  const name = input.linkedinProfile?.name || input.personName || '';
  const role = input.linkedinProfile?.role_display || input.position || '';
  const company = input.linkedinProfile?.current_company || input.company || '';

  const template = getPromptTemplate('research_synthesis_b');
  if (template) {
    return renderTemplate(template, {
      name,
      role,
      company,
      evidence_lines: evidence.map((e, i) => `${i + 1}. ${e}`).join('\n'),
    });
  }
  // Fallback
  return `Person: ${name}\nRole: ${role}\nCompany: ${company}\n\nEvidence:\n${evidence.map((e, i) => `${i + 1}. ${e}`).join('\n')}\n\nGenerate 4-6 talking points for outreach by LUBU Technologies.\nReturn ONLY JSON: {"talking_points":[...]}`;
}

/** Build a minimal retry prompt for Call B */
export function buildCallBRetryPrompt(name: string, role: string, company: string): string {
  return `Person: ${name}, ${role} at ${company}.
Return only valid JSON with 4 short talking_points about this person for outreach by LUBU Technologies (biomechanics/PT platform). No markdown fences.
{"talking_points":[{"title":"...","text":"...","source":"linkedin","type":"fact"}]}`;
}

/** Parse a simple JSON response — tolerant of LLM formatting quirks */
export function parseSimpleJSON(rawText: string, label: string): any {
  if (!rawText || rawText.trim().length === 0) {
    console.log(`[${label}] Empty response`);
    return null;
  }

  console.log(`[${label}] Raw response (${rawText.length} chars): ${rawText.substring(0, 500)}${rawText.length > 500 ? '...' : ''}`);

  try {
    let clean = rawText.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();

    // Find first {
    const start = clean.indexOf('{');
    if (start === -1) {
      console.log(`[${label}] No JSON object found`);
      return null;
    }

    // Balanced brace extraction
    let depth = 0;
    let end = -1;
    for (let i = start; i < clean.length; i++) {
      if (clean[i] === '{') depth++;
      else if (clean[i] === '}') depth--;
      if (depth === 0) { end = i; break; }
    }

    let jsonStr = end >= 0 ? clean.substring(start, end + 1) : clean.substring(start) + '}';

    // Fix trailing commas
    jsonStr = jsonStr.replace(/,\s*([}\]])/g, '$1');

    const parsed = JSON.parse(jsonStr);
    console.log(`[${label}] Parse success. Keys: ${Object.keys(parsed).join(', ')}`);
    return parsed;
  } catch (e: any) {
    console.error(`[${label}] Parse failed: ${e.message}`);
    return null;
  }
}

// Keep old function for backward compat but it's no longer the primary path
export function buildSynthesisPrompt(input: SynthesisInput): string {
  const lines: string[] = [];

  lines.push('You are synthesizing research about a person for business outreach by LUBU Technologies (AI-powered biomechanical assessment platform for PT clinics and sports organizations).');
  lines.push('');

  // LinkedIn data
  if (input.linkedinProfile) {
    const lp = input.linkedinProfile;
    lines.push('═══ LINKEDIN PROFILE DATA ═══');
    lines.push(`Name: ${lp.name}`);
    if (lp.headline) lines.push(`Headline: ${lp.headline}`);
    if (lp.current_title) lines.push(`Title: ${lp.current_title}`);
    if (lp.current_company) lines.push(`Company: ${lp.current_company}`);
    if (lp.location) lines.push(`Location: ${lp.location}`);
    if (lp.about) lines.push(`About: ${lp.about}`);
    if (lp.education_summary) lines.push(`Education: ${lp.education_summary}`);
    if (lp.experience?.length) {
      lines.push('Experience:');
      for (const e of lp.experience.slice(0, 5)) {
        lines.push(`  - ${e.title} at ${e.company}${e.duration ? ` (${e.duration})` : ''}${e.description ? `: ${e.description.substring(0, 200)}` : ''}`);
      }
    }
    if (lp.organizations?.length) {
      lines.push(`Organizations: ${lp.organizations.map(o => `${o.name}${o.role ? ` (${o.role})` : ''}`).join(', ')}`);
    }
    if (lp.languages?.length) lines.push(`Languages: ${lp.languages.join(', ')}`);
    lines.push('');
  }

  // Search findings
  if (input.discoveryFindings) {
    lines.push('═══ WEB SEARCH FINDINGS ═══');
    lines.push(input.discoveryFindings);
    lines.push('');
  }

  // Fetched page content
  if (input.fetchedPages.length > 0) {
    lines.push('═══ FETCHED PAGE CONTENT ═══');
    for (const page of input.fetchedPages) {
      lines.push(`--- ${page.title} (${page.url}) ---`);
      lines.push(page.text);
      lines.push('');
    }
  }

  // CRM data
  const hasHubspot = input.hubspotData && !input.hubspotData.includes('Skipped') && !input.hubspotData.startsWith('No matching') && !input.hubspotData.startsWith('No contact');
  const hasGmail = input.gmailData && !input.gmailData.includes('Skipped') && !input.gmailData.includes('not connected') && !input.gmailData.startsWith('No email');
  if (hasHubspot || hasGmail) {
    lines.push('═══ CRM / EMAIL DATA ═══');
    if (hasHubspot) lines.push(`HubSpot: ${input.hubspotData}`);
    if (hasGmail) lines.push(`Gmail: ${input.gmailData}`);
    if (input.hasUnansweredOutreach) lines.push('IMPORTANT: Prior unanswered outreach detected.');
    lines.push('');
  }

  // Instructions — simplified for robust parsing
  lines.push('═══ INSTRUCTIONS ═══');
  lines.push('Combine ALL data above into one research output. Use LinkedIn as the foundation. Layer web findings on top.');
  lines.push('Do NOT paraphrase LinkedIn bios. Extract specific, actionable insights.');
  lines.push('');
  lines.push('Respond in this EXACT JSON format (no markdown fences, no extra text):');
  lines.push('');
  lines.push('{');
  lines.push('  "person_name": "Full real name",');
  lines.push('  "current_role": "Current job title",');
  lines.push('  "company": "Current company",');
  lines.push('  "location": "City, Country",');
  lines.push('  "confidence": "high",');
  lines.push('  "executive_summary": "3-4 sentences. First: **Bold name** and **company**, what they do. Second: their specific domain expertise. Third: relevant achievements or context. Final sentence: *italic outreach angle* connecting to LUBU biomechanics/PT platform.",');
  lines.push('  "talking_points": [');
  lines.push('    {"title": "Specific Title", "text": "One concrete fact, 10-20 words", "source": "linkedin", "type": "fact"},');
  lines.push('    {"title": "Another Title", "text": "Another fact", "source": "web", "type": "fact"},');
  lines.push('    {"title": "LUBU Angle", "text": "Strategic connection to biomechanics/PT", "source": "web", "type": "angle"}');
  lines.push('  ]');
  lines.push('}');
  lines.push('');
  lines.push('Rules: 4-6 talking points. Titles must be SPECIFIC (e.g. "UCLA Ortho Lab"), never generic (e.g. "Bio"). First 3 = facts, last 1-2 = LUBU angles.');

  return lines.join('\n');
}

export function parseSynthesisResult(rawText: string): any {
  if (!rawText || rawText.trim().length === 0) {
    console.log('[Synthesis] Empty raw response');
    return null;
  }

  // Full raw response for debugging
  console.log(`[Synthesis] === RAW RESPONSE FULL (${rawText.length} chars) ===`);
  console.log(rawText.substring(0, 2000));
  if (rawText.length > 2000) console.log(`[Synthesis] ... (truncated, total ${rawText.length})`);
  console.log(`[Synthesis] === END RAW RESPONSE ===`);

  try {
    let clean = rawText.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();

    // Balanced brace extraction
    const firstBrace = clean.indexOf('{');
    if (firstBrace === -1) {
      console.log('[Synthesis] No JSON object found');
      return null;
    }

    let depth = 0;
    let jsonStr: string | null = null;
    for (let i = firstBrace; i < clean.length; i++) {
      if (clean[i] === '{') depth++;
      else if (clean[i] === '}') depth--;
      if (depth === 0) {
        jsonStr = clean.substring(firstBrace, i + 1);
        break;
      }
    }

    if (!jsonStr) {
      console.log('[Synthesis] Unbalanced braces — trying truncated parse');
      // Try adding closing braces
      jsonStr = clean.substring(firstBrace) + ']}';
    }

    // Remove trailing commas (common LLM mistake)
    jsonStr = jsonStr.replace(/,\s*([}\]])/g, '$1');

    const parsed = JSON.parse(jsonStr);
    console.log(`[Synthesis] Parse success. Keys: ${Object.keys(parsed).join(', ')}`);

    // Very tolerant validation: accept if executive_summary OR person_name exists
    const hasSummary = typeof parsed.executive_summary === 'string' && parsed.executive_summary.length > 5;
    const hasName = typeof parsed.person_name === 'string' && parsed.person_name.length > 0;
    const hasCompany = typeof parsed.company === 'string' && parsed.company.length > 0;

    console.log(`[Synthesis] Validation: name=${hasName}, company=${hasCompany}, summary=${hasSummary} (${(parsed.executive_summary || '').length} chars), tps=${(parsed.talking_points || []).length}`);

    if (!hasSummary && !hasName && !hasCompany) {
      console.warn('[Synthesis] Parsed but no usable fields');
      return null;
    }

    // Fill missing fields with defaults
    if (!parsed.talking_points) parsed.talking_points = [];
    if (!parsed.confidence) parsed.confidence = 'medium';
    if (!parsed.executive_summary) parsed.executive_summary = '';
    if (!parsed.person_name) parsed.person_name = '';
    if (!parsed.current_role) parsed.current_role = '';
    if (!parsed.company) parsed.company = '';

    return parsed;
  } catch (e: any) {
    console.error(`[Synthesis] JSON parse failed: ${e.message}`);
    console.log(`[Synthesis] Failed JSON first 500: ${rawText.substring(0, 500)}`);
    return null;
  }
}

/**
 * Build a usable fallback result from LinkedIn data when AI synthesis fails.
 * This ensures the UI always shows something readable.
 */
export function buildLinkedInFallback(
  linkedinProfile: LinkedInProfile | null,
  personName: string,
  company?: string,
  position?: string,
  discoveryFindings?: string,
): any {
  const name = linkedinProfile?.name || personName || 'Unknown';
  const co = linkedinProfile?.current_company || company || '';
  const role = linkedinProfile?.role_display || linkedinProfile?.current_title || position || '';
  const loc = linkedinProfile?.location || null;

  // Build readable summary
  let summary = `**${name}**`;
  if (role && co) summary += ` is ${role} at **${co}**`;
  else if (co) summary += ` is associated with **${co}**`;
  if (loc) summary += ` in ${loc}`;
  summary += '.';

  if (linkedinProfile?.about) {
    const firstSentence = linkedinProfile.about.split(/[.!?\n]/)[0]?.trim();
    if (firstSentence && firstSentence.length > 20) {
      summary += ' ' + (firstSentence.length > 150 ? firstSentence.substring(0, 150) + '...' : firstSentence + '.');
    }
  }

  if (discoveryFindings && discoveryFindings.length > 50) {
    summary += ' *Potential alignment with LUBU\'s biomechanical sensing platform.*';
  } else {
    summary += ' *Explore potential collaboration with LUBU Technologies.*';
  }

  // Build talking points — prioritize role, experience, technical focus
  const tps: { title: string; text: string; source: string; type: string }[] = [];
  console.log('[Fallback] Building improved talking point fallback');

  // 1. Role + institution (always first if available)
  if (role && co) {
    const title = co.length < 20 ? `${co} Leadership` : co;
    tps.push({ title, text: `${role}${co && !role.includes(co) ? ` at ${co}` : ''}`, source: 'linkedin', type: 'fact' });
  }

  // 2. Top experience item with description or context
  if (linkedinProfile?.experience?.length) {
    const exp0 = linkedinProfile.experience[0];
    if (exp0.description && exp0.description.length > 20) {
      const descSnippet = exp0.description.split(/[.!?\n]/)[0]?.trim();
      if (descSnippet && descSnippet.length > 15) {
        tps.push({ title: `${exp0.company} Research`, text: descSnippet.substring(0, 90), source: 'linkedin', type: 'fact' });
      }
    }
    // 3. Second experience if different company
    if (linkedinProfile.experience.length > 1) {
      const exp1 = linkedinProfile.experience[1];
      if (exp1.company !== exp0.company) {
        tps.push({ title: `Prior at ${exp1.company}`, text: `${exp1.title}${exp1.duration ? ` (${exp1.duration})` : ''}`, source: 'linkedin', type: 'fact' });
      }
    }
  }

  // 4. Technical focus from bio (extract domain-specific terms)
  if (linkedinProfile?.about && linkedinProfile.about.length > 30) {
    const about = linkedinProfile.about.toLowerCase();
    const domains = ['biomechanics', 'orthopaedic', 'orthopedic', 'wearable', 'sensor', 'rehabilitation', 'musculoskeletal', 'digital health', 'biomedical', 'motion analysis', 'implant', 'AI', 'robotics'];
    const found = domains.filter(d => about.includes(d.toLowerCase()));
    if (found.length >= 2) {
      tps.push({ title: 'Technical Domain', text: `Focus areas include ${found.slice(0, 4).join(', ')}`, source: 'linkedin', type: 'fact' });
    }
  }

  // 5. LUBU relevance angle (specific to their domain)
  const domainHint = role.toLowerCase().includes('ortho') ? 'orthopaedic biomechanics' : role.toLowerCase().includes('invest') ? 'health tech investing' : co ? `${co}'s work` : 'health/sports applications';
  tps.push({ title: 'Movement Data Synergy', text: `LUBU's biomechanical sensing platform could complement ${domainHint}`, source: 'web', type: 'angle' });

  console.log(`[Fallback] Built: summary=${summary.length} chars, tps=${tps.length}`);

  return {
    person_name: name,
    current_role: role,
    company: co,
    location: loc,
    confidence: 'medium',
    executive_summary: summary,
    talking_points: tps,
    suggested_category: 'other',
  };
}
