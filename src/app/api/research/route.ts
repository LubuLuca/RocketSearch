import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/route';
import { assessResultQuality, assessConfidence } from '@/lib/anthropic';
import { searchHubSpotContact } from '@/lib/hubspot';
import { searchGmail } from '@/lib/gmail';
import type { LinkedInProfile } from '@/lib/linkedin-provider';
import { scrapeLinkedInUnified } from '@/lib/linkedin-unified';
import { getSettings, updateResearchEntry } from '@/lib/db';
import { getProvider, getModelName, calculateCost } from '@/lib/pricing';
import {
  cleanLinkedInUrl,
  buildDiscoveryPrompt, parseDiscoveryResult, needsPageFetch,
  rankAndFilterUrls, fetchPages,
  buildCallAPrompt, buildCallBPrompt, buildCallBRetryPrompt, parseSimpleJSON,
  buildLinkedInFallback,
  type SynthesisInput, type FetchedPage,
} from '@/lib/research-pipeline';

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { name, email, position, additional_context, gmailAccessToken, searchInternal = false, searchExternal = true } = body;
  let company = body.company;
  const linkedin_url = body.linkedin_url ? cleanLinkedInUrl(body.linkedin_url) : undefined;

  if (!name && !email && !linkedin_url) return new Response(JSON.stringify({ error: 'Name, email, or LinkedIn URL is required' }), { status: 400, headers: { 'Content-Type': 'application/json' } });

  const settings = getSettings();
  const researchModel = settings.research_model || 'gemini-2.5-flash';
  const provider = getProvider(researchModel);

  if (provider === 'google' && (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'xxxxx'))
    return new Response(JSON.stringify({ error: 'Gemini API key not configured.' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  if (provider === 'anthropic' && (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY === 'sk-ant-xxxxx'))
    return new Response(JSON.stringify({ error: 'Anthropic API key not configured.' }), { status: 500, headers: { 'Content-Type': 'application/json' } });

  // Get Gmail token: try server session first, then fallback to token from frontend
  let gmailToken: string | null = null;
  try {
    const session = await getServerSession(authOptions);
    console.log("[Research] Session exists:", !!session, "User:", session?.user?.email, "Token length:", ((session as any)?.accessToken || "").length);
    gmailToken = (session as any)?.accessToken || null;
  } catch (e: any) {
    console.log("[Research] getServerSession failed:", e?.message);
  }
  if (!gmailToken && gmailAccessToken) {
    console.log("[Research] Using frontend-provided Gmail token, length:", gmailAccessToken.length);
    gmailToken = gmailAccessToken;
  }

  const startTime = Date.now();
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (d: Record<string, unknown>) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(d)}\n\n`));
      const elapsed = () => (Date.now() - startTime) / 1000;

      try {
        // If no name but have email, derive name from email or HubSpot
        let researchName = name;

        const displayName = researchName || company || (linkedin_url ? `LinkedIn: ...${linkedin_url.split('/in/')[1]?.replace(/\/$/, '').slice(-20) || ''}` : '') || email || 'unknown';
        send({ type: 'progress', step: 'start', message: `Starting research for ${displayName}...`, elapsed: elapsed() });

        // 1. HubSpot (direct API or skipped)
        let hubspot: any = { found: false, data: 'Skipped', details: 'Skipped (Internal off)', confidence: 'none' };
        if (searchInternal) {
          send({ type: 'progress', step: 'searching_hubspot', message: 'Searching HubSpot...', elapsed: elapsed() });
          hubspot = await searchHubSpotContact(researchName || '', email);
          const hsMsg = hubspot.found ? `HubSpot: ${hubspot.confidence === 'exact' ? 'EXACT' : 'PARTIAL'} match: ${hubspot.details}` : `HubSpot: ${hubspot.details}`;
          send({ type: 'progress', step: 'hubspot_done', message: hsMsg, elapsed: elapsed() });
        } else {
          send({ type: 'progress', step: 'hubspot_done', message: 'HubSpot: Skipped (Internal off)', elapsed: elapsed() });
        }

        const resolvedEmail = email || hubspot.email || undefined;

        // If no name, try to derive from HubSpot or email
        if (!researchName && hubspot.found) {
          const nameLine = hubspot.data.split('\n').find((l: string) => l.startsWith('Name:'));
          if (nameLine) researchName = nameLine.replace('Name:', '').trim();
        }
        if (!researchName && resolvedEmail) {
          const prefix = resolvedEmail.split('@')[0];
          researchName = prefix.replace(/[._-]/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase());
        }

        // 2. Gmail (direct API or skipped)
        if (!searchInternal) {
          send({ type: 'progress', step: 'gmail_done', message: 'Gmail: Skipped (Internal off)', elapsed: elapsed() });
        } else {
          send({ type: 'progress', step: 'searching_gmail', message: 'Searching Gmail...', elapsed: elapsed() });
        }
        let gmailData = searchInternal ? 'Gmail not connected' : 'Skipped';
        let gmailDetails = searchInternal ? 'Not connected' : 'Skipped (Internal off)';
        let hasUnansweredOutreach = false;
        if (searchInternal && gmailToken) {
          const gr = await searchGmail(gmailToken, researchName || '', resolvedEmail);
          gmailData = gr.data;
          gmailDetails = gr.details;
          hasUnansweredOutreach = gr.hasUnansweredOutreach;
          send({ type: 'progress', step: 'gmail_done', message: `Gmail: ${gr.details}`, elapsed: elapsed() });
        } else if (searchInternal && !gmailToken) {
          send({ type: 'progress', step: 'gmail_done', message: 'Gmail: Not connected', elapsed: elapsed() });
        }

        // 3. LinkedIn scrape (Apify-first, Bright Data fallback)
        let linkedinResult = { searched: false, found: false, data: '', details: 'No URL provided' };
        let linkedinProfile: LinkedInProfile | null = null;
        let linkedinProvider: string = 'none';

        if (searchExternal && linkedin_url) {
          linkedinResult.searched = true;
          const liUsername = linkedin_url.split('/in/')[1]?.replace(/\/$/, '') || linkedin_url;
          send({ type: 'progress', step: 'searching_linkedin', message: `LinkedIn: Scraping ${liUsername}...`, elapsed: elapsed() });
          try {
            const scrape = await scrapeLinkedInUnified(linkedin_url);
            if (scrape.success && scrape.profile?.name) {
              linkedinProfile = scrape.profile;
              linkedinResult.found = true;
              linkedinProvider = scrape.provider;
              send({ type: 'progress', step: 'linkedin_provider', message: `LinkedIn: Using ${scrape.provider}`, elapsed: elapsed() });
              // Use LinkedIn name if we don't have one
              if ((!researchName || researchName === 'Unknown') && linkedinProfile.name) {
                researchName = linkedinProfile.name;
              }
              const parts = [
                `Name: ${linkedinProfile.name}`,
                linkedinProfile.role_display ? `Role: ${linkedinProfile.role_display}` : null,
                linkedinProfile.current_company ? `Company: ${linkedinProfile.current_company}` : null,
                linkedinProfile.location ? `Location: ${linkedinProfile.location}` : null,
                linkedinProfile.about ? `About: ${linkedinProfile.about}` : null,
                linkedinProfile.education_summary ? `Education: ${linkedinProfile.education_summary}` : null,
                linkedinProfile.experience?.length ? `Experience: ${linkedinProfile.experience.slice(0, 3).map(e => `${e.title} at ${e.company}`).join('; ')}` : null,
                linkedinProfile.organizations?.length ? `Organizations: ${linkedinProfile.organizations.map(o => o.name).join(', ')}` : null,
              ].filter(Boolean);
              linkedinResult.data = parts.join('\n');
              linkedinResult.details = `${linkedinProfile.name} — ${linkedinProfile.current_company || 'no company'} (${linkedinProfile.location || 'no location'}) [${scrape.provider}]`;
              send({ type: 'progress', step: 'linkedin_done', message: `LinkedIn: ${linkedinResult.details}`, elapsed: elapsed() });
            } else {
              linkedinResult.details = scrape.error || 'No data returned';
              send({ type: 'progress', step: 'linkedin_done', message: `LinkedIn: ${scrape.error || 'No data'}`, elapsed: elapsed() });
            }
          } catch (e: any) {
            linkedinResult.details = `Error: ${e.message}`;
            send({ type: 'progress', step: 'linkedin_done', message: `LinkedIn: Error — ${e.message}`, elapsed: elapsed() });
          }
        } else if (!linkedin_url) {
          send({ type: 'progress', step: 'linkedin_done', message: 'LinkedIn: No URL provided', elapsed: elapsed() });
        } else {
          linkedinResult.details = 'Skipped (External off)';
          send({ type: 'progress', step: 'linkedin_done', message: 'LinkedIn: Skipped (External off)', elapsed: elapsed() });
        }

        // 3b. Google fallback when LinkedIn scraping fails
        if (!linkedinProfile && linkedin_url && searchExternal) {
          const username = linkedin_url.split('/in/')[1]?.replace(/\/$/, '') || '';
          if (username) {
            send({ type: 'progress', step: 'linkedin_google_fallback', message: 'LinkedIn: Providers failed. Searching Google for profile...', elapsed: elapsed() });
            try {
              const { GoogleGenAI } = require('@google/genai');
              const gKey = process.env.GEMINI_API_KEY;
              if (gKey) {
                const gClient = new GoogleGenAI({ apiKey: gKey });
                const identityPrompt = `Search Google for this LinkedIn profile: ${linkedin_url}\nAlso search for: "${username} linkedin"\n\nFrom the search results, extract:\n- Full name\n- Current job title\n- Current company\n- Location (if available)\n- Any other professional details visible in search snippets\n\nRespond ONLY in JSON (no markdown fences):\n{"name": "Full name or null", "title": "Current title or null", "company": "Current company or null", "location": "Location or null", "snippet": "Any additional professional context found in search results"}`;
                const gResp = await gClient.models.generateContent({ model: 'gemini-2.5-flash', contents: identityPrompt, config: { tools: [{ googleSearch: {} }], maxOutputTokens: 512 } });
                const parsed = parseSimpleJSON(gResp.text || '', 'LinkedIn-Google-Fallback');
                if (parsed?.name) {
                  linkedinProfile = {
                    name: parsed.name,
                    first_name: parsed.name.split(' ')[0],
                    last_name: parsed.name.split(' ').slice(1).join(' '),
                    headline: parsed.title ? `${parsed.title}${parsed.company ? ' at ' + parsed.company : ''}` : null,
                    current_company: parsed.company || null,
                    current_company_url: null,
                    current_title: parsed.title || null,
                    role_display: parsed.title ? `${parsed.title}${parsed.company ? ' at ' + parsed.company : ''}` : parsed.company || null,
                    location: parsed.location || null,
                    about: parsed.snippet || null,
                    experience: [], education: [], education_summary: null,
                    skills: [], languages: [], organizations: [],
                    profile_url: linkedin_url,
                    avatar_url: null, followers: null, connections: null, people_also_viewed: [],
                    raw: { source: 'google_fallback', ...parsed },
                  };
                  linkedinResult.found = true;
                  linkedinProvider = 'google_fallback';
                  researchName = parsed.name;
                  if (!company && parsed.company) company = parsed.company;
                  linkedinResult.details = `${parsed.name} — ${parsed.company || 'no company'} [google fallback]`;
                  send({ type: 'progress', step: 'linkedin_done', message: `LinkedIn: Recovered via Google — ${parsed.name}${parsed.company ? ', ' + parsed.company : ''}`, elapsed: elapsed() });
                } else {
                  send({ type: 'progress', step: 'linkedin_done', message: 'LinkedIn: Google fallback also found nothing', elapsed: elapsed() });
                }
              }
            } catch (error: any) {
              console.error('[LinkedIn Google Fallback] Error:', error);
              send({ type: 'progress', step: 'linkedin_done', message: 'LinkedIn: Google fallback failed', elapsed: elapsed() });
            }
          }
        }

        // ════════════════════════════════════════════════════
        // 4. TWO-PASS EXTERNAL RESEARCH PIPELINE
        // ════════════════════════════════════════════════════
        const modelName = getModelName(researchModel);
        const inputData = { name: researchName || '', email: resolvedEmail, linkedin_url, position, company, additional_context };
        let totalIn = 0, totalOut = 0;
        let discoveryFindings = '';
        let fetchedPages: FetchedPage[] = [];
        let webSearchFound = false;

        if (!searchExternal) {
          send({ type: 'progress', step: 'web_done', message: 'Google: Skipped (External off)', elapsed: elapsed() });
        } else {
          // ── PASS 1: Search Discovery ──
          send({ type: 'progress', step: 'searching_web', message: `Google: Search discovery... (${modelName})`, elapsed: elapsed() });
          const emailDomain = resolvedEmail?.split('@')[1];
          const disambigHint = emailDomain ? `IMPORTANT: This person's email domain is ${emailDomain}${company ? ` and they work at ${company}` : ''}. Search for THIS specific person, not famous people with the same name.` : '';
          const discoveryPrompt = buildDiscoveryPrompt(researchName || '', company, linkedinProfile, disambigHint);

          let discoveryRaw = '';
          if (provider === 'google') {
            const { GoogleGenAI } = require('@google/genai');
            const gKey = process.env.GEMINI_API_KEY;
            if (gKey) {
              const gClient = new GoogleGenAI({ apiKey: gKey });
              const gResp = await gClient.models.generateContent({ model: researchModel, contents: discoveryPrompt, config: { tools: [{ googleSearch: {} }], maxOutputTokens: 2048 } });
              console.log("[Discovery] Gemini response object keys:", JSON.stringify(Object.keys(gResp || {})));
              console.log("[Discovery] Candidate keys:", JSON.stringify(Object.keys(gResp?.candidates?.[0] || {})));
              discoveryRaw = gResp.text || '';
              totalIn += gResp.usageMetadata?.promptTokenCount || 0;
              totalOut += gResp.usageMetadata?.candidatesTokenCount || 0;
            }
          }

          // Log raw discovery response for debugging
          console.log(`[Discovery] Raw response length: ${discoveryRaw.length}`);
          if (discoveryRaw.length > 0) {
            send({ type: 'progress', step: 'discovery_debug', message: `[Discovery] Raw response captured (${discoveryRaw.length} chars)`, elapsed: elapsed() });
          } else {
            send({ type: 'progress', step: 'discovery_debug', message: `[Discovery] WARNING: Empty response from model`, elapsed: elapsed() });
          }

          const discovery = parseDiscoveryResult(discoveryRaw);
          discoveryFindings = discovery.findings;
          const urlCount = discovery.urls_found?.length || 0;
          webSearchFound = discovery.findings.length > 100 || urlCount > 0;

          send({ type: 'progress', step: 'discovery_debug', message: `[Discovery] Parsed: findings=${discovery.findings.length} chars, urls_found=${urlCount}, has_rich_data=${discovery.has_rich_data}`, elapsed: elapsed() });
          if (urlCount === 0) {
            send({ type: 'progress', step: 'discovery_debug', message: `[Discovery] urls_found=0 — model may not have returned URLs in expected format`, elapsed: elapsed() });
          }

          console.log(`[Research] Discovery: ${discovery.findings.length} chars, ${urlCount} URLs, has_rich_data=${discovery.has_rich_data}`);
          send({ type: 'progress', step: 'web_done', message: `Google: ${discovery.findings.length} chars, ${urlCount} URLs found`, elapsed: elapsed() });

          // ── PASS 2: Quality Gate + Conditional Page Fetch ──
          const shouldFetch = needsPageFetch(discovery, linkedinProfile);
          console.log(`[Research] Quality gate: ${shouldFetch ? 'WEAK — fetching pages' : 'PASS — skipping page fetch'}`);

          if (shouldFetch && discovery.urls_found.length > 0) {
            const rankedUrls = rankAndFilterUrls(discovery.urls_found, 3);
            if (rankedUrls.length > 0) {
              send({ type: 'progress', step: 'fetching_pages', message: `Fetching ${rankedUrls.length} page(s)...`, elapsed: elapsed() });
              console.log(`[Research] Fetching pages: ${rankedUrls.map(u => u.url).join(', ')}`);
              fetchedPages = await fetchPages(rankedUrls);
              const totalExtracted = fetchedPages.reduce((s, p) => s + p.length, 0);
              console.log(`[Research] Extracted content: ${fetchedPages.length} pages, ${totalExtracted} chars total`);
              send({ type: 'progress', step: 'pages_done', message: `Fetched ${fetchedPages.length} page(s) · ${totalExtracted.toLocaleString()} chars`, elapsed: elapsed() });
            }
          }
        }

        // ── FINAL SYNTHESIS (always runs) ──
        console.log('[Research] Final synthesis started');
        send({ type: 'progress', step: 'synthesizing', message: 'Synthesizing all sources...', elapsed: elapsed() });

        const synthInput: SynthesisInput = {
          personName: researchName || '',
          company, position, email: resolvedEmail, linkedinUrl: linkedin_url,
          linkedinProfile,
          discoveryFindings,
          fetchedPages,
          hubspotData: hubspot.data,
          gmailData,
          hasUnansweredOutreach,
        };

        let result: any;

        if (!searchExternal && !linkedinProfile) {
          // Internal-only with no LinkedIn: minimal result
          result = {
            person_name: researchName || '',
            current_role: position || '',
            company: company || '',
            location: null,
            linkedin_url: linkedin_url || null,
            email_found: resolvedEmail || null,
            confidence: hubspot.found ? 'medium' : 'low',
            executive_summary: hubspot.found ? `Based on CRM data: ${hubspot.details}` : 'No external search performed. Limited data available.',
            talking_points: [],
            suggested_category: 'other',
            sources_used: { hubspot: hubspot.found, gmail: false, web: false },
            detailed_research: `Internal only. HubSpot: ${hubspot.data}\nGmail: ${gmailData}`,
          };
        } else {
          // ── TWO-CALL SYNTHESIS ──
          const hubspotFound = hubspot.found && !!hubspot.data && !hubspot.data.includes('Skipped');
          const gmailFound = !!gmailToken && !!gmailData && !gmailData.includes('Skipped') && !gmailData.includes('not connected');

          // Helper to call Gemini
          const callGemini = async (prompt: string, label: string): Promise<{ text: string; tokIn: number; tokOut: number }> => {
            const { GoogleGenAI } = require('@google/genai');
            const gKey = process.env.GEMINI_API_KEY;
            const synthModel = searchExternal ? researchModel : 'gemini-2.5-flash';
            if (!gKey) return { text: '', tokIn: 0, tokOut: 0 };
            const gClient = new GoogleGenAI({ apiKey: gKey });
            const gResp = await gClient.models.generateContent({ model: synthModel, contents: prompt, config: { maxOutputTokens: 1536 } });
            const text = gResp.text || '';
            const tokIn = gResp.usageMetadata?.promptTokenCount || 0;
            const tokOut = gResp.usageMetadata?.candidatesTokenCount || 0;
            console.log(`[${label}] Response: ${text.length} chars, ${tokIn}/${tokOut} tokens`);
            return { text, tokIn, tokOut };
          };

          // Call A: identity + summary (with retry)
          send({ type: 'progress', step: 'synthesis_a', message: 'Synthesis A: identity + summary...', elapsed: elapsed() });
          const promptA = buildCallAPrompt(synthInput);
          const respA = await callGemini(promptA, 'Synthesis A');
          totalIn += respA.tokIn; totalOut += respA.tokOut;
          let parsedA = parseSimpleJSON(respA.text, 'Synthesis A');

          if (!parsedA || !parsedA.about) {
            console.log('[Synthesis A] First attempt failed, retrying with explicit no-fence instruction');
            const retryPromptA = promptA + '\n\nIMPORTANT: Do NOT wrap in markdown fences. Return raw JSON only. Start with {';
            const respARetry = await callGemini(retryPromptA, 'Synthesis A Retry');
            totalIn += respARetry.tokIn; totalOut += respARetry.tokOut;
            const parsedARetry = parseSimpleJSON(respARetry.text, 'Synthesis A Retry');
            if (parsedARetry && parsedARetry.about) {
              console.log('[Synthesis A] Retry succeeded');
              parsedA = parsedARetry;
            } else {
              console.log('[Synthesis A] Retry also failed, will use fallback');
            }
          }

          send({ type: 'progress', step: 'synthesis_a_done', message: `[Synthesis A] ${parsedA?.about ? 'OK' : 'FAILED'}${parsedA?.about ? ` — ${parsedA.about.substring(0, 50)}...` : ''}`, elapsed: elapsed() });

          // Call B: talking points (with retry)
          send({ type: 'progress', step: 'synthesis_b', message: 'Synthesis B: talking points...', elapsed: elapsed() });
          const promptB = buildCallBPrompt(synthInput);
          const respB = await callGemini(promptB, 'Synthesis B');
          totalIn += respB.tokIn; totalOut += respB.tokOut;
          let parsedB = parseSimpleJSON(respB.text, 'Synthesis B');

          // Retry once if first attempt failed or produced no TPs
          if (!parsedB || !Array.isArray(parsedB.talking_points) || parsedB.talking_points.length === 0) {
            console.log('[Call B] First attempt failed or empty, retrying with simplified prompt');
            send({ type: 'progress', step: 'synthesis_b_retry', message: '[Synthesis B] Retrying...', elapsed: elapsed() });
            const retryName = parsedA?.person_name || linkedinProfile?.name || researchName || '';
            const retryRole = parsedA?.current_role || linkedinProfile?.role_display || '';
            const retryCo = parsedA?.company || linkedinProfile?.current_company || '';
            const retryPrompt = buildCallBRetryPrompt(retryName, retryRole, retryCo);
            const respBRetry = await callGemini(retryPrompt, 'Synthesis B Retry');
            totalIn += respBRetry.tokIn; totalOut += respBRetry.tokOut;
            const parsedBRetry = parseSimpleJSON(respBRetry.text, 'Synthesis B Retry');
            if (parsedBRetry && Array.isArray(parsedBRetry.talking_points) && parsedBRetry.talking_points.length > 0) {
              console.log(`[Call B] Retry succeeded: ${parsedBRetry.talking_points.length} points`);
              parsedB = parsedBRetry;
            } else {
              console.log('[Call B] Retry also failed, will use fallback');
            }
          }

          const tpsOkB = parsedB && Array.isArray(parsedB.talking_points) && parsedB.talking_points.length > 0;
          send({ type: 'progress', step: 'synthesis_b_done', message: `[Synthesis B] ${tpsOkB ? 'OK' : 'FAILED'}${tpsOkB ? ` — ${parsedB.talking_points.length} points` : ''}`, elapsed: elapsed() });

          // Merge results
          const identityOk = parsedA && (parsedA.person_name || parsedA.about);

          // Build about and why_relevant
          let about = parsedA?.about || '';
          let whyRelevant = parsedA?.why_relevant || '';

          // Fallback for Call A
          if (!about) {
            const n = linkedinProfile?.name || researchName || '';
            const co = linkedinProfile?.current_company || company || '';
            const loc = linkedinProfile?.location || '';
            about = `**${n}**${co ? ` is associated with **${co}**` : ''}${loc ? ` in ${loc}` : ''}.`;
            if (linkedinProfile?.about) {
              const first = linkedinProfile.about.split(/[.!?\n]/)[0]?.trim();
              if (first && first.length > 20) about += ' ' + first + '.';
            }
          }
          if (!whyRelevant) {
            whyRelevant = 'This profile may be relevant to LUBU based on available professional context. *Explore potential collaboration opportunities.*';
          }

          // Build executive_summary as combined (for backward compat with draft generation)
          const executiveSummary = about + ' ' + whyRelevant;

          // Build talking points with fallback
          let talkingPoints: { title: string; text: string; source: string }[] = [];
          if (tpsOkB) {
            talkingPoints = parsedB.talking_points.filter((tp: any) => tp && typeof tp.text === 'string').map((tp: any) => ({
              title: tp.title || 'Info', text: tp.text, source: tp.source || 'web',
            }));
          }
          if (talkingPoints.length === 0) {
            // Fallback TPs from LinkedIn
            const fb = buildLinkedInFallback(linkedinProfile, researchName || '', company, position, discoveryFindings);
            talkingPoints = fb.talking_points || [];
          }

          console.log(`[Synthesis] Merged: about=${about.length} chars, why=${whyRelevant.length} chars, tps=${talkingPoints.length}`);
          send({ type: 'progress', step: 'synthesis_merged', message: `[Synthesis] Merged: ${about.length > 0 ? 'about OK' : 'about FALLBACK'}, ${tpsOkB ? `${talkingPoints.length} TPs` : 'TPs FALLBACK'}`, elapsed: elapsed() });

          result = {
            person_name: parsedA?.person_name || linkedinProfile?.name || researchName || '',
            current_role: parsedA?.current_role || linkedinProfile?.role_display || linkedinProfile?.current_title || position || '',
            company: parsedA?.company || linkedinProfile?.current_company || company || '',
            location: parsedA?.location || linkedinProfile?.location || null,
            linkedin_url: linkedin_url || null,
            email_found: resolvedEmail || null,
            confidence: (['high', 'medium', 'low'].includes(parsedA?.confidence) ? parsedA.confidence : 'medium') as 'high' | 'medium' | 'low',
            executive_summary: executiveSummary,
            about,
            why_relevant: whyRelevant,
            talking_points: talkingPoints,
            suggested_category: parsedA?.suggested_category || 'other',
            sources_used: { hubspot: hubspotFound, gmail: gmailFound, web: webSearchFound },
            detailed_research: 'See research log for details.',
          };
        }

        if (hubspot.email && !result.email_found) result.email_found = hubspot.email;
        if (hasUnansweredOutreach) {
          result.detailed_research = `[PRIOR UNANSWERED OUTREACH DETECTED]\n${result.detailed_research}`;
        }

        const totalCost = calculateCost(researchModel, totalIn, totalOut);
        const totalTime = elapsed().toFixed(1);
        send({ type: 'progress', step: 'complete', message: `Done in ${totalTime}s · ${modelName} · $${totalCost.toFixed(3)}`, elapsed: elapsed() });

        // Override confidence with LinkedIn-aware scoring
        const linkedinConfidence = assessConfidence(result, linkedinProfile);
        if (linkedinConfidence === 'high' && result.confidence !== 'high') {
          result.confidence = 'high';
        }

        const quality = assessResultQuality(result, linkedin_url, linkedinProfile);
        send({
          type: 'result', data: result, quality,
          linkedinProfile: linkedinProfile ? { name: linkedinProfile.name, headline: linkedinProfile.headline, current_company: linkedinProfile.current_company, location: linkedinProfile.location, about: linkedinProfile.about?.substring(0, 200), organizations: linkedinProfile.organizations, languages: linkedinProfile.languages, followers: linkedinProfile.followers, education_summary: linkedinProfile.education_summary } : null,
          usage: {
            input_tokens: totalIn, output_tokens: totalOut, model: modelName, estimated_cost: totalCost,
            breakdown: `${modelName} · ${totalIn.toLocaleString()} in / ${totalOut.toLocaleString()} out · $${totalCost.toFixed(3)}`,
            total_time: totalTime,
            source_details: {
              hubspot: { searched: searchInternal, found: hubspot.found, details: hubspot.details },
              gmail: { searched: searchInternal && !!gmailToken, found: searchInternal && gmailData !== 'Gmail not connected' && gmailData !== 'Skipped' && !gmailData.startsWith('No email'), details: gmailDetails },
              linkedin: { searched: linkedinResult.searched, found: linkedinResult.found, details: linkedinResult.details, provider: linkedinProvider },
              web: { searched: searchExternal, found: webSearchFound, details: searchExternal ? `${totalOut.toLocaleString()} tokens` : 'Skipped' },
            },
          },
        });
      } catch (error: any) {
        console.error('[Research]', error?.message || error);
        send({ type: 'error', error: error?.message || 'Research failed' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive' } });
}
