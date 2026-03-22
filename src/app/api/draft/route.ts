import { NextRequest, NextResponse } from 'next/server';
import { getSettings, updateContact, getPromptTemplate, renderTemplate } from '@/lib/db';
import { getProvider, getModelName, calculateCost } from '@/lib/pricing';
import { DraftResultSchema, parseAIResponse } from '@/lib/schemas';
import type { ContactCategory, DocAttachment } from '@/lib/types';

export async function POST(request: NextRequest) {
  let body: any;
  try { body = await request.json(); } catch { return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 }); }

  const { contact_id, research, category, doc_to_attach, warm_intro, custom_angle, selected_talking_points, existing_drafts, revision_instructions } = body;
  const isRevision = !!(existing_drafts && revision_instructions);
  console.log('[Draft] contact_id:', contact_id, 'category:', category, 'has_research:', !!research, 'revision:', isRevision);

  if (!research || !category) return NextResponse.json({ error: 'Research and category required' }, { status: 400 });

  try {
    const settings = getSettings();
    const writingModel = settings.writing_model || 'claude-sonnet-4-6';
    const provider = getProvider(writingModel);
    console.log('[Draft] Model:', writingModel, 'Provider:', provider);

    // Load templates from database
    const toneStyle = getPromptTemplate('tone_style') || 'Concise and direct. No hype. No exclamation marks.';
    const senderContext = getPromptTemplate('sender_context') || 'You are writing on behalf of Luca Buratto, CEO of LUBU Technologies.';
    const companyContext = getPromptTemplate('company_context') || '';
    const askDefault = getPromptTemplate('ask_default') || '15-minute call';
    const linkedinCharLimit = getPromptTemplate('linkedin_char_limit') || '300';
    const emailMaxLines = getPromptTemplate('email_max_lines') || '8';

    // Get blurb and writing instructions from prompt_templates first, fall back to settings
    const blurb = getPromptTemplate(`blurb_${category}`) || (settings as any)[`blurb_${category}`] || '';
    let writingInstructions = getPromptTemplate(`instructions_${category}`) || (settings as any)[`template_instructions_${category}`] || '';
    if (custom_angle) writingInstructions += `\n\nADDITIONAL INSTRUCTIONS:\n${custom_angle}`;

    // Format talking points
    let tpLines: string[] = [];
    if (Array.isArray(selected_talking_points) && selected_talking_points.length > 0) {
      tpLines = selected_talking_points.map((tp: any) => typeof tp === 'string' ? `- ${tp}` : `- ${tp.title}: ${tp.text}`);
    } else if (Array.isArray(research.talking_points) && research.talking_points.length > 0) {
      tpLines = research.talking_points.map((tp: any) => typeof tp === 'string' ? `- ${tp}` : `- ${tp.title || ''}: ${tp.text || tp}`);
    }

    // Build shared template variables
    const aboutText = (research as any).about || research.executive_summary || 'No summary available.';
    const whyRelevant = (research as any).why_relevant || '';
    const templateVars: Record<string, string> = {
      sender_context: senderContext,
      tone_style: toneStyle,
      company_context: companyContext,
      category_blurb: blurb ? `CATEGORY BLURB:\n${blurb}` : '',
      writing_instructions: writingInstructions,
      name: research.person_name || 'Unknown',
      role: research.current_role || 'Unknown',
      company: research.company || 'Unknown',
      email_line: research.email_found ? `Email: ${research.email_found}` : '',
      about: aboutText,
      why_relevant_section: whyRelevant ? `WHY RELEVANT:\n${whyRelevant}` : '',
      talking_points_section: tpLines.length > 0 ? `KEY POINTS TO REFERENCE:\n${tpLines.join('\n')}` : '',
      warm_intro_section: warm_intro ? `This is a WARM INTRO from ${warm_intro}. Reference this naturally.` : '',
      deck_section: (doc_to_attach === 'deck' || doc_to_attach === 'both') && settings.deck_url ? `Include our pitch deck as a natural inline reference in the email body, e.g. "I've put together a brief deck (${settings.deck_url}) that covers our approach." Do NOT paste the URL on its own line.` : '',
      pager_section: (doc_to_attach === 'one_pager' || doc_to_attach === 'both') && settings.one_pager_url ? `Include our one-pager as a natural inline reference in the email body, e.g. "Here's a quick overview of what we're building (${settings.one_pager_url})." Do NOT paste the URL on its own line.` : '',
      deck_url: settings.deck_url || '',
      pager_url: settings.one_pager_url || '',
      ask_default: askDefault,
      linkedin_char_limit: linkedinCharLimit,
      email_max_lines: emailMaxLines,
    };

    // Build prompt from templates
    const liTemplate = getPromptTemplate('draft_linkedin');
    const emTemplate = getPromptTemplate('draft_email');

    let prompt: string;
    if (isRevision) {
      // For revisions, build a combined prompt with existing drafts
      prompt = `${senderContext}\n\n${toneStyle}\n\nCURRENT DRAFT (revise this, do not start from scratch):\n\nLinkedIn message:\n${existing_drafts.linkedin_message}\n\nEmail subject: ${existing_drafts.email_subject}\nEmail body:\n${existing_drafts.email_body}\n\nREVISION INSTRUCTIONS:\n${revision_instructions}\n\nRevise the messages above according to the instructions. Keep the same structure and tone unless the instructions say otherwise.\n\nLinkedIn MAXIMUM ${linkedinCharLimit} characters. No exclamation marks, no em dashes.\n\nRespond ONLY in JSON (no markdown fences):\n{"linkedin_message": "...", "email_subject": "...", "email_body": "..."}`;
    } else if (liTemplate && emTemplate) {
      // Use separate templates and combine
      const liPrompt = renderTemplate(liTemplate, templateVars);
      const emPrompt = renderTemplate(emTemplate, templateVars);
      prompt = `${liPrompt}\n\n---\n\n${emPrompt}\n\nCombine both into a single JSON response:\n{"linkedin_message": "...", "email_subject": "...", "email_body": "..."}`;
    } else {
      // Fallback to inline prompt
      prompt = `${senderContext}\n\nABOUT LUBU:\n${blurb}\n\nTEMPLATE INSTRUCTIONS:\n${writingInstructions}\n\nABOUT THE RECIPIENT:\nName: ${research.person_name || 'Unknown'}\nRole: ${research.current_role || 'Unknown'} at ${research.company || 'Unknown'}\n${research.email_found ? `Email: ${research.email_found}` : ''}\n\nRESEARCH SUMMARY:\n${aboutText}\n\n${tpLines.length > 0 ? `KEY POINTS:\n${tpLines.join('\n')}` : ''}\n\nGENERATE:\n1. LinkedIn note (max ${linkedinCharLimit} chars)\n2. Email (subject + body, max ${emailMaxLines} lines)\n\nRespond ONLY in JSON:\n{"linkedin_message": "...", "email_subject": "...", "email_body": "..."}`;
    }

    console.log('[Draft] Prompt length:', prompt.length, 'Talking points:', tpLines.length);

    const draftStartTime = Date.now();
    const draftLog: { time: string; message: string }[] = [];
    const dElapsed = () => ((Date.now() - draftStartTime) / 1000).toFixed(1);

    draftLog.push({ time: '0:00', message: isRevision ? `Outreach: Revising messages — "${revision_instructions}"` : `Outreach: Starting generation...` });
    draftLog.push({ time: '0:00', message: `Outreach: Category = ${category}, Model = ${writingModel}` });
    if (warm_intro) draftLog.push({ time: '0:00', message: `Outreach: Warm intro from ${warm_intro}` });
    draftLog.push({ time: '0:00', message: `Outreach: ${tpLines.length} talking points, prompt ${prompt.length} chars` });

    let responseText = '';
    let inputTokens = 0;
    let outputTokens = 0;

    if (provider === 'google') {
      const { GoogleGenAI } = require('@google/genai');
      const key = process.env.GEMINI_API_KEY;
      if (!key || key.length < 10) throw new Error('GEMINI_API_KEY not configured');
      const client = new GoogleGenAI({ apiKey: key });
      const response = await client.models.generateContent({ model: writingModel, contents: prompt });
      responseText = response.text || '';
      inputTokens = response.usageMetadata?.promptTokenCount || 0;
      outputTokens = response.usageMetadata?.candidatesTokenCount || 0;
    } else {
      const Anthropic = require('@anthropic-ai/sdk').default;
      const key = process.env.ANTHROPIC_API_KEY;
      if (!key || key.length < 15) throw new Error(`ANTHROPIC_API_KEY invalid (length: ${key?.length})`);
      const client = new Anthropic({ apiKey: key });
      let response;
      try {
        response = await client.messages.create({ model: writingModel, max_tokens: 2048, messages: [{ role: 'user', content: prompt }] });
      } catch (apiErr: any) {
        if (apiErr?.status === 404 || apiErr?.error?.type === 'not_found_error') {
          console.log(`[Draft] Model ${writingModel} not available, falling back to claude-sonnet-4-6`);
          draftLog.push({ time: dElapsed(), message: `Outreach: Model ${writingModel} unavailable, using claude-sonnet-4-6` });
          response = await client.messages.create({ model: 'claude-sonnet-4-6', max_tokens: 2048, messages: [{ role: 'user', content: prompt }] });
        } else {
          throw apiErr;
        }
      }
      responseText = response.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
      inputTokens = response.usage?.input_tokens || 0;
      outputTokens = response.usage?.output_tokens || 0;
    }

    console.log('[Draft] Response (first 200):', responseText.substring(0, 200));
    console.log('[Draft] Tokens:', inputTokens, '/', outputTokens);

    // Parse with Zod
    const parsed = parseAIResponse(responseText, DraftResultSchema, 'Draft');
    if (!parsed.success) {
      console.error('[Draft] Parse failed. Raw:', responseText.substring(0, 500));
      if (contact_id) try { updateContact(contact_id, { draft_status: 'failed' } as any); } catch {}
      return NextResponse.json({ error: parsed.error, rawResponse: responseText.substring(0, 300) }, { status: 500 });
    }

    draftLog.push({ time: dElapsed(), message: `Outreach: LinkedIn ready (${parsed.data.linkedin_message.length} chars)` });
    draftLog.push({ time: dElapsed(), message: `Outreach: Email ready (${parsed.data.email_body.split(' ').length} words)` });
    const dCost = calculateCost(writingModel, inputTokens, outputTokens);
    draftLog.push({ time: dElapsed(), message: `Outreach: Done in ${dElapsed()}s · ${getModelName(writingModel)} · ${inputTokens}/${outputTokens} tok · $${dCost.toFixed(3)}` });

    const result = {
      ...parsed.data,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, model: getModelName(writingModel), estimated_cost: dCost },
      draftLog,
    };

    console.log('[Draft] Success. LinkedIn:', result.linkedin_message.length, 'chars');

    if (contact_id) {
      try {
        updateContact(contact_id, { linkedin_message: result.linkedin_message, email_subject: result.email_subject, email_body: result.email_body, draft_status: 'ready' } as any);
        console.log('[Draft] Updated contact', contact_id);
      } catch (e: any) { console.error('[Draft] DB update failed:', e?.message); }
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Draft] ERROR:', error?.message);
    console.error('[Draft] Stack:', error?.stack?.split('\n').slice(0, 3).join('\n'));
    if (contact_id) try { updateContact(contact_id, { draft_status: 'failed' } as any); } catch {}
    return NextResponse.json({ error: error?.message || 'Draft generation failed' }, { status: 500 });
  }
}
