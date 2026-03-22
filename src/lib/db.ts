import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import type { Contact, Settings, ContactCategory, ContactStatus, DocAttachment } from './types';

const DB_PATH = path.join(process.cwd(), 'data', 'outreach.db');

// Ensure data directory exists
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Run migrations
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    blurb_investment TEXT DEFAULT '',
    blurb_sales TEXT DEFAULT '',
    blurb_partnership TEXT DEFAULT '',
    blurb_research TEXT DEFAULT '',
    template_instructions_investment TEXT DEFAULT '',
    template_instructions_sales TEXT DEFAULT '',
    template_instructions_partnership TEXT DEFAULT '',
    template_instructions_research TEXT DEFAULT '',
    deck_url TEXT DEFAULT '',
    one_pager_url TEXT DEFAULT '',
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT,
    company TEXT,
    position TEXT,
    linkedin_url TEXT,
    location TEXT,
    category TEXT DEFAULT 'other',
    status TEXT DEFAULT 'not_contacted',
    warm_intro INTEGER DEFAULT 0,
    introducer_name TEXT,
    linkedin_sent INTEGER DEFAULT 0,
    linkedin_sent_at DATETIME,
    email_sent INTEGER DEFAULT 0,
    email_sent_at DATETIME,
    follow_up_due DATETIME,
    research_summary TEXT,
    linkedin_message TEXT,
    email_subject TEXT,
    email_body TEXT,
    doc_attached TEXT,
    hubspot_id TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Migration: add research_model + writing_model columns
try {
  db.prepare("SELECT research_model FROM settings LIMIT 1").get();
} catch {
  // Check if old "model" column exists to migrate from
  let hadModel = false;
  try {
    db.prepare("SELECT model FROM settings LIMIT 1").get();
    hadModel = true;
  } catch {}

  db.exec("ALTER TABLE settings ADD COLUMN research_model TEXT DEFAULT 'gemini-2.5-flash'");
  db.exec("ALTER TABLE settings ADD COLUMN writing_model TEXT DEFAULT 'claude-sonnet-4-6'");

  if (hadModel) {
    // Migrate: old model becomes the writing model
    db.exec("UPDATE settings SET writing_model = model WHERE model IS NOT NULL AND model != ''");
  }
}

// Migration: add draft_status and talking_points columns to contacts
{
  const cols = db.pragma("table_info(contacts)") as any[];
  const colNames = cols.map((c: any) => c.name);
  if (!colNames.includes('draft_status')) {
    db.exec("ALTER TABLE contacts ADD COLUMN draft_status TEXT DEFAULT 'pending'");
  }
  if (!colNames.includes('talking_points')) {
    db.exec("ALTER TABLE contacts ADD COLUMN talking_points TEXT");
  }
}

// Migration: soft-delete column and indexes
{
  const cols = db.pragma("table_info(contacts)") as any[];
  const colNames = cols.map((c: any) => c.name);
  if (!colNames.includes('deleted')) {
    db.exec("ALTER TABLE contacts ADD COLUMN deleted INTEGER DEFAULT 0");
  }
  if (!colNames.includes('deleted_at')) {
    try { db.exec("ALTER TABLE contacts ADD COLUMN deleted_at DATETIME"); } catch(e) {}
  }
}
// Migration: deleted_at on research_history
{
  const rhCols2 = (db.pragma("table_info(research_history)") as any[]).map((c: any) => c.name);
  if (!rhCols2.includes('deleted_at')) {
    try { db.exec("ALTER TABLE research_history ADD COLUMN deleted_at DATETIME"); } catch(e) {}
  }
}
db.exec("CREATE INDEX IF NOT EXISTS idx_contacts_email ON contacts(email)");
db.exec("CREATE INDEX IF NOT EXISTS idx_contacts_status ON contacts(status)");
db.exec("CREATE INDEX IF NOT EXISTS idx_contacts_category ON contacts(category)");

// Clean up ALL failed entries on startup
try {
  db.exec("UPDATE research_history SET status = 'dismissed' WHERE status = 'failed'");
  db.exec("DELETE FROM research_history WHERE person_name = 'Jarod Carter'");
  db.exec("DELETE FROM research_history WHERE research_result LIKE '%invalid x-api-key%'");
} catch {}

// Research history table
db.exec(`
  CREATE TABLE IF NOT EXISTS research_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    person_name TEXT NOT NULL,
    company TEXT,
    input_data TEXT NOT NULL,
    research_result TEXT,
    research_model TEXT,
    research_cost REAL DEFAULT 0,
    tokens_in INTEGER DEFAULT 0,
    tokens_out INTEGER DEFAULT 0,
    contact_id INTEGER,
    status TEXT DEFAULT 'queued',
    is_expanded INTEGER DEFAULT 1,
    error_message TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_rh_created ON research_history(created_at);
  CREATE INDEX IF NOT EXISTS idx_rh_status ON research_history(status);
`);
// Migration: add raw_prompt and raw_response columns
{
  const rhCols = (db.pragma("table_info(research_history)") as any[]).map((c: any) => c.name);
  if (!rhCols.includes('raw_prompt')) db.exec("ALTER TABLE research_history ADD COLUMN raw_prompt TEXT");
  if (!rhCols.includes('raw_response')) db.exec("ALTER TABLE research_history ADD COLUMN raw_response TEXT");
  if (!rhCols.includes('linkedin_raw')) db.exec("ALTER TABLE research_history ADD COLUMN linkedin_raw TEXT");
  if (!rhCols.includes('custom_points')) db.exec("ALTER TABLE research_history ADD COLUMN custom_points TEXT");
  if (!rhCols.includes('user_controls')) db.exec("ALTER TABLE research_history ADD COLUMN user_controls TEXT");
  if (!rhCols.includes('tp_checked')) db.exec("ALTER TABLE research_history ADD COLUMN tp_checked TEXT");
  if (!rhCols.includes('draft_cost')) db.exec("ALTER TABLE research_history ADD COLUMN draft_cost REAL DEFAULT 0");
  if (!rhCols.includes('draft_model')) db.exec("ALTER TABLE research_history ADD COLUMN draft_model TEXT");
  if (!rhCols.includes('linkedin_provider')) db.exec("ALTER TABLE research_history ADD COLUMN linkedin_provider TEXT");
  if (!rhCols.includes('li_sent')) db.exec("ALTER TABLE research_history ADD COLUMN li_sent INTEGER DEFAULT 0");
  if (!rhCols.includes('em_sent')) db.exec("ALTER TABLE research_history ADD COLUMN em_sent INTEGER DEFAULT 0");
}

// ---- Categories and default blurbs ----

const CATEGORIES = ['investor_health', 'investor_consumer', 'sales_pt', 'partnership', 'research', 'advisor', 'other'] as const;

const DEFAULT_BLURBS: Record<string, string> = {
  blurb_investor_health: `LUBU Technologies is the Movement Intelligence platform for musculoskeletal health. Our proprietary hardware and AI transform real-world movement data into clinical-grade biomechanical insights, giving practitioners continuous visibility into patient recovery beyond the clinic walls. Validated with pro sports organizations (MLS, Juventus), now scaling into PT clinics. $125K ARR, zero sales team, patented platform built for under $500K on 70 years of medical device expertise. Raising a $4-5M seed round.`,
  blurb_investor_consumer: `LUBU Technologies captures how people move through the world. Our AI-powered insole platform turns everyday walking and running into a rich data stream: 70+ biomechanical metrics, injury risk scoring, and personalized movement insights. Validated with pro athletes (MLS, Juventus), now bringing clinical-grade movement intelligence to consumers. $125K ARR, zero sales team, patented platform. Raising a $4-5M seed round.`,
  blurb_sales_pt: `LUBU Technologies gives PT clinics continuous visibility into patient movement between visits. Our sensor-equipped insoles capture 70+ validated biomechanical metrics (gait symmetry, load distribution, pronation, injury risk) and deliver them through an AI-powered dashboard. Clinicians use the data to personalize treatment, track recovery progress, and demonstrate outcomes. Validated with MLS and MLB organizations, now deploying in physical therapy.`,
  blurb_partnership: `LUBU Technologies builds AI-powered biomechanical assessment platforms. Our ultra-thin pressure sensors embedded in insoles capture ground reaction forces, gait dynamics, and 70+ validated movement metrics. The platform is validated with professional sports organizations and expanding into clinical rehabilitation. We are looking for strategic partners in hardware, clinical research, and health technology distribution.`,
  blurb_research: `LUBU Technologies captures real-world ground reaction force and gait data using proprietary pressure sensors embedded in insoles. Our platform delivers 70+ validated biomechanical metrics across sport and clinical categories. We work with professional sports organizations (MLS, MLB) and are expanding into post-surgical rehabilitation monitoring for PT clinics. We are interested in research collaborations that advance the science of movement analysis and clinical gait assessment.`,
  blurb_advisor: `LUBU Technologies is building the Movement Intelligence platform for musculoskeletal health. We combine proprietary sensor hardware, AI models, and a clinical software platform to deliver biomechanical insights to practitioners and patients. Validated in pro sports, scaling into PT clinics. $125K ARR, raising $4-5M seed. We are building an advisory board of domain experts in biomechanics, health tech commercialization, and clinical rehabilitation.`,
  blurb_other: `LUBU Technologies is the Movement Intelligence company. Our AI-powered insole platform captures 70+ biomechanical metrics and delivers clinical-grade movement insights for sports performance and rehabilitation. Validated with MLS and Juventus, expanding into physical therapy clinics.`,
};

const DEFAULT_TEMPLATES: Record<string, string> = {
  template_instructions_investor_health: `Keep it under 8 lines. Lead with what LUBU does in one sentence. Then why you are reaching out to THIS specific investor (reference their fund thesis, portfolio companies in health/medtech, or recent activity). Close with an ask for a 15-minute call. Tone: confident, direct, founder-to-investor. No hype, no exclamation marks.`,
  template_instructions_investor_consumer: `Keep it under 8 lines. Lead with the consumer angle: movement data from everyday activity. Reference the investor's consumer tech or wearable investments. Position LUBU as the next layer of personal health data after heart rate and sleep. Close with a 15-minute call ask. Tone: visionary but grounded.`,
  template_instructions_sales_pt: `Lead with the problem: clinicians lose visibility into patient movement between visits. Position LUBU as the solution in 1-2 sentences. Reference something specific about their clinic, practice area, or patient population. Close with an offer for a 10-minute demo. Tone: consultative, not salesy. Focus on patient outcomes and reimbursement potential.`,
  template_instructions_partnership: `Lead with a specific connection point (shared technology focus, complementary capabilities). Explain what LUBU does in one sentence. Explain why a partnership benefits BOTH sides. Close with a short exploratory call suggestion. Tone: peer-to-peer, collaborative.`,
  template_instructions_research: `Lead with a specific reference to the recipient's published work or lab focus. Explain what data LUBU captures and why it is relevant to their research. Do NOT pitch LUBU as a product. Frame as a potential data collaboration or research partnership. Close with a 20-minute call request. Tone: academic-adjacent, respectful of their time.`,
  template_instructions_advisor: `Lead with why you specifically want THEIR expertise (not generic flattery). One sentence on LUBU. One sentence on what kind of advisory input you need. Close with a casual ask: coffee, call, or in-person if local. Tone: warm, direct, humble but confident.`,
  template_instructions_other: `Brief and direct. One sentence on LUBU. One sentence on why reaching out. One sentence call to action. Keep it under 6 lines total.`,
};

// Migration: add new blurb/template columns
{
  const settingsCols = (db.pragma("table_info(settings)") as any[]).map((c: any) => c.name);
  for (const cat of CATEGORIES) {
    const blurbCol = `blurb_${cat}`;
    const tmplCol = `template_instructions_${cat}`;
    if (!settingsCols.includes(blurbCol)) {
      db.exec(`ALTER TABLE settings ADD COLUMN ${blurbCol} TEXT DEFAULT ''`);
    }
    if (!settingsCols.includes(tmplCol)) {
      db.exec(`ALTER TABLE settings ADD COLUMN ${tmplCol} TEXT DEFAULT ''`);
    }
  }
  // Migrate old categories: investment → investor_health, sales → sales_pt
  if (settingsCols.includes('blurb_investment') && settingsCols.includes('blurb_investor_health')) {
    db.exec("UPDATE settings SET blurb_investor_health = blurb_investment WHERE (blurb_investor_health IS NULL OR blurb_investor_health = '') AND blurb_investment != ''");
    db.exec("UPDATE settings SET template_instructions_investor_health = template_instructions_investment WHERE (template_instructions_investor_health IS NULL OR template_instructions_investor_health = '') AND template_instructions_investment != ''");
  }
  if (settingsCols.includes('blurb_sales') && settingsCols.includes('blurb_sales_pt')) {
    db.exec("UPDATE settings SET blurb_sales_pt = blurb_sales WHERE (blurb_sales_pt IS NULL OR blurb_sales_pt = '') AND blurb_sales != ''");
    db.exec("UPDATE settings SET template_instructions_sales_pt = template_instructions_sales WHERE (template_instructions_sales_pt IS NULL OR template_instructions_sales_pt = '') AND template_instructions_sales != ''");
  }
}

// Migration: email_signature
{
  const sc = (db.pragma("table_info(settings)") as any[]).map((c: any) => c.name);
  if (!sc.includes('email_signature')) db.exec("ALTER TABLE settings ADD COLUMN email_signature TEXT DEFAULT ''");
}

// Migration: CRM metadata columns on contacts
{
  const cc = (db.pragma("table_info(contacts)") as any[]).map((c: any) => c.name);
  if (!cc.includes('professional_role')) db.exec("ALTER TABLE contacts ADD COLUMN professional_role TEXT");
  if (!cc.includes('lubu_relationship')) db.exec("ALTER TABLE contacts ADD COLUMN lubu_relationship TEXT");
  if (!cc.includes('fundraising_status')) db.exec("ALTER TABLE contacts ADD COLUMN fundraising_status TEXT");
  if (!cc.includes('sales_status')) db.exec("ALTER TABLE contacts ADD COLUMN sales_status TEXT");
}

// Migrate old contact categories
db.exec("UPDATE contacts SET category = 'investor_health' WHERE category = 'investor' OR category = 'investment'");
db.exec("UPDATE contacts SET category = 'sales_pt' WHERE category = 'sales'");

// Seed settings if empty
const existingSettings = db.prepare('SELECT id FROM settings WHERE id = 1').get();
if (!existingSettings) {
  db.prepare("INSERT INTO settings (id) VALUES (1)").run();
}

// Fill empty blurb/template fields with defaults
for (const [key, val] of Object.entries({ ...DEFAULT_BLURBS, ...DEFAULT_TEMPLATES })) {
  db.prepare(`UPDATE settings SET ${key} = @val WHERE id = 1 AND (${key} IS NULL OR ${key} = '')`).run({ val });
}

// ── Prompt Templates ─────────────────────────────────────

db.exec(`
  CREATE TABLE IF NOT EXISTS prompt_templates (
    key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    category TEXT NOT NULL,
    value TEXT NOT NULL,
    default_value TEXT NOT NULL,
    description TEXT,
    updated_at DATETIME DEFAULT (datetime('now'))
  );
`);

function seedTemplate(key: string, label: string, category: string, defaultValue: string, description: string) {
  db.prepare(`INSERT OR IGNORE INTO prompt_templates (key, label, category, value, default_value, description) VALUES (@key, @label, @category, @value, @default_value, @description)`)
    .run({ key, label, category, value: defaultValue, default_value: defaultValue, description });
}

// Seed all prompt templates
seedTemplate('tone_style', 'Tone & Style', 'global',
  'Concise and direct. No hype. No exclamation marks. Warm but professional. Less is more. Never use em dashes.',
  'General tone instructions applied to all outreach messages');
seedTemplate('sender_context', 'Sender Context', 'global',
  'You are writing on behalf of Luca Buratto, CEO and Co-Founder of LUBU Technologies (lubu.ai).',
  'Who is the sender — used in all outreach prompts');
seedTemplate('company_context', 'Company Context', 'global',
  'LUBU Technologies is the Movement Intelligence platform for musculoskeletal health. Proprietary hardware and AI transform real-world movement data into clinical-grade biomechanical insights. Validated with MLS and Juventus, scaling into PT clinics. $125K ARR, zero sales team, patented platform.',
  'Master company description used across all prompts');
seedTemplate('ask_default', 'Default Ask', 'global',
  '15-minute call',
  'Default call-to-action appended to outreach');
seedTemplate('linkedin_char_limit', 'LinkedIn Char Limit', 'global',
  '300',
  'Maximum characters for LinkedIn connection notes');
seedTemplate('email_max_lines', 'Email Max Lines', 'global',
  '8',
  'Suggested maximum lines for email body');

seedTemplate('research_discovery', 'Search Discovery', 'research',
  `Research this person for business outreach by LUBU Technologies (AI-powered biomechanical assessment platform for PT clinics and sports organizations).

{{linkedin_section}}

Person: {{name}}
{{company_line}}
{{disambig_hint}}

Search for:
1. "{{name}}{{company_suffix}}"
2. "{{name}} LinkedIn"
3. "{{name}}" + domain keywords (biomechanics, orthopedics, health tech, investing, physical therapy)
{{company_search_line}}

Return JSON ONLY (no markdown fences):
{
  "findings": "Detailed text describing what you discovered from search results. Include specific facts, titles, affiliations, research areas, publications, news mentions. Be thorough.",
  "urls_found": [
    {"url": "https://...", "title": "Page title", "type": "university_profile|lab_page|publication|company_page|news|conference|portfolio|directory|other", "relevance": "high|medium|low"}
  ],
  "has_rich_data": true or false
}

has_rich_data = true ONLY if: current role is clearly identified AND at least 3 distinct facts about their work AND data goes beyond basic biography.`,
  'Prompt sent to Gemini for Google search discovery phase');

seedTemplate('research_synthesis_a', 'Synthesis: Identity', 'research',
  `{{data_context}}
Based on the data above, write a research profile for business outreach by LUBU Technologies (AI-powered biomechanical assessment platform for PT clinics and sports).

Respond ONLY in JSON (no markdown fences):
{
  "person_name": "Full real name",
  "current_role": "Most accurate current title",
  "company": "Current organization",
  "location": "City, Country",
  "confidence": "high",
  "about": "3-4 sentences describing who this person is professionally. Use **bold** sparingly: only bold their name once (first mention) and their company once. Do NOT bold the same word twice. Do NOT bold generic terms. Keep it factual and specific.",
  "why_relevant": "Be honest. If there is a clear connection to biomechanics, movement analysis, PT, sports medicine, or health tech, explain it in 1-2 sentences. If the connection is weak or nonexistent, say so plainly (e.g. 'No direct overlap with LUBU's domain') and suggest one brief angle if any exists. Do NOT invent or stretch relevance."
}`,
  'Call A: extracts identity, about section, and why relevant');

seedTemplate('research_synthesis_b', 'Synthesis: Points', 'research',
  `Person: {{name}}
Role: {{role}}
Company: {{company}}

Evidence:
{{evidence_lines}}

Generate 4-6 talking points for outreach by LUBU Technologies (biomechanical assessment platform for PT clinics and sports).

Return ONLY this JSON (no markdown, no extra text):
{"talking_points":[{"title":"Specific Title","text":"One sentence fact","source":"linkedin","type":"fact"},{"title":"LUBU Angle","text":"Connection to biomechanics/PT","source":"web","type":"angle"}]}

First 3-4 = facts, last 1-2 = LUBU angles. Titles must be specific (e.g. "UCLA Ortho Lab"), never generic (e.g. "Bio").`,
  'Call B: generates talking points from compact evidence');

seedTemplate('draft_linkedin', 'LinkedIn Message', 'outreach',
  `{{sender_context}}

{{tone_style}}

ABOUT LUBU:
{{company_context}}

{{category_blurb}}

TEMPLATE INSTRUCTIONS:
{{writing_instructions}}

ABOUT THE RECIPIENT:
Name: {{name}}
Role: {{role}} at {{company}}
{{email_line}}

RESEARCH SUMMARY:
{{about}}

{{why_relevant_section}}

{{talking_points_section}}

{{warm_intro_section}}

GENERATE a LinkedIn connection note.
- MAXIMUM {{linkedin_char_limit}} characters (hard LinkedIn limit)
- Personal, reference something specific
- No exclamation marks, no em dashes
- Close with: {{ask_default}}

Respond ONLY in JSON (no markdown fences):
{"linkedin_message": "..."}`,
  'Template for LinkedIn message generation');

seedTemplate('draft_email', 'Email Draft', 'outreach',
  `{{sender_context}}

{{tone_style}}

ABOUT LUBU:
{{company_context}}

{{category_blurb}}

TEMPLATE INSTRUCTIONS:
{{writing_instructions}}

ABOUT THE RECIPIENT:
Name: {{name}}
Role: {{role}} at {{company}}
{{email_line}}

RESEARCH SUMMARY:
{{about}}

{{why_relevant_section}}

{{talking_points_section}}

{{warm_intro_section}}
{{deck_section}}
{{pager_section}}

GENERATE an email.
- Subject: short, specific
- Body: concise, direct, no hype, no exclamation marks, no em dashes
- Keep under {{email_max_lines}} lines
- Sign off: "Warm regards,\\nLuca"
- Close with: {{ask_default}}

Respond ONLY in JSON (no markdown fences):
{"email_subject": "...", "email_body": "..."}`,
  'Template for email draft generation');

// Seed category blurbs and instructions into prompt_templates
for (const cat of CATEGORIES) {
  const blurbKey = `blurb_${cat}`;
  const instrKey = `instructions_${cat}`;
  const catLabel = cat.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  seedTemplate(blurbKey, `${catLabel}: Blurb`, 'categories', DEFAULT_BLURBS[blurbKey] || '', `Company blurb for ${catLabel} outreach`);
  seedTemplate(instrKey, `${catLabel}: Instructions`, 'categories', DEFAULT_TEMPLATES[`template_instructions_${cat}`] || '', `Writing instructions for ${catLabel} outreach`);
}

export function getPromptTemplate(key: string): string {
  const row = db.prepare('SELECT value FROM prompt_templates WHERE key = ?').get(key) as any;
  return row?.value || '';
}

export function getAllPromptTemplates(): any[] {
  return db.prepare('SELECT * FROM prompt_templates ORDER BY category, key').all();
}

export function updatePromptTemplate(key: string, value: string): void {
  db.prepare("UPDATE prompt_templates SET value = @value, updated_at = datetime('now') WHERE key = @key").run({ key, value });
}

export function resetPromptTemplate(key: string): void {
  db.prepare("UPDATE prompt_templates SET value = default_value, updated_at = datetime('now') WHERE key = @key").run({ key });
}

export function renderTemplate(template: string, vars: Record<string, string>): string {
  let result = template;
  for (const [key, val] of Object.entries(vars)) {
    result = result.replaceAll(`{{${key}}}`, val || '');
  }
  // Clean up any remaining unreplaced variables
  result = result.replace(/\{\{[a-z_]+\}\}/g, '');
  // Clean up empty lines from removed optional sections
  result = result.replace(/\n{3,}/g, '\n\n');
  return result.trim();
}

// ---- Helper functions ----

function rowToContact(row: Record<string, unknown>): Contact {
  return {
    ...row,
    warm_intro: Boolean(row.warm_intro),
    linkedin_sent: Boolean(row.linkedin_sent),
    email_sent: Boolean(row.email_sent),
  } as Contact;
}

export function getSettings(): Settings {
  const row = db.prepare('SELECT * FROM settings WHERE id = 1').get() as Record<string, unknown> | undefined;
  if (!row) {
    return { ...DEFAULT_BLURBS, ...DEFAULT_TEMPLATES, research_model: 'gemini-2.5-flash', writing_model: 'claude-sonnet-4-6', deck_url: '', one_pager_url: '' } as Settings;
  }
  const result: Record<string, string> = {
    research_model: (row.research_model as string) || 'gemini-2.5-flash',
    writing_model: (row.writing_model as string) || 'claude-sonnet-4-6',
    deck_url: (row.deck_url as string) || '',
    one_pager_url: (row.one_pager_url as string) || '',
  };
  // Copy all blurb_* and template_instructions_* fields
  for (const [key, val] of Object.entries(row)) {
    if ((key.startsWith('blurb_') || key.startsWith('template_instructions_')) && typeof val === 'string') {
      result[key] = val || (DEFAULT_BLURBS[key] || DEFAULT_TEMPLATES[key] || '');
    }
  }
  // Copy email_signature
  if (typeof row.email_signature === 'string') {
    result.email_signature = row.email_signature;
  }
  return result as Settings;
}

export function updateSettings(settings: Partial<Settings>): void {
  const fields = Object.keys(settings);
  if (fields.length === 0) return;
  const setClauses = fields.map(f => `${f} = @${f}`).join(', ');
  db.prepare(`UPDATE settings SET ${setClauses}, updated_at = CURRENT_TIMESTAMP WHERE id = 1`).run(settings);
}

export function getContacts(filters?: { status?: ContactStatus; category?: ContactCategory; search?: string }): Contact[] {
  let query = 'SELECT * FROM contacts';
  const conditions: string[] = ['(deleted IS NULL OR deleted = 0)', 'deleted_at IS NULL'];
  const params: Record<string, unknown> = {};

  if (filters?.status) {
    conditions.push('status = @status');
    params.status = filters.status;
  }
  if (filters?.category) {
    conditions.push('category = @category');
    params.category = filters.category;
  }
  if (filters?.search) {
    conditions.push('(first_name || \' \' || last_name LIKE @search OR company LIKE @search OR email LIKE @search)');
    params.search = `%${filters.search}%`;
  }

  query += ' WHERE ' + conditions.join(' AND ');
  query += ' ORDER BY updated_at DESC';

  const rows = db.prepare(query).all(params) as Record<string, unknown>[];
  return rows.map(rowToContact);
}

export function getContact(id: number): Contact | null {
  const row = db.prepare('SELECT * FROM contacts WHERE id = @id').get({ id }) as Record<string, unknown> | undefined;
  return row ? rowToContact(row) : null;
}

export function createContact(data: Partial<Contact>): Contact {
  const fields = [
    'first_name', 'last_name', 'email', 'company', 'position', 'linkedin_url',
    'location', 'category', 'status', 'warm_intro', 'introducer_name',
    'linkedin_sent', 'linkedin_sent_at', 'email_sent', 'email_sent_at',
    'follow_up_due', 'research_summary', 'linkedin_message', 'email_subject',
    'email_body', 'doc_attached', 'hubspot_id', 'notes',
    'professional_role', 'lubu_relationship', 'fundraising_status', 'sales_status',
  ];

  const presentFields = fields.filter(f => (data as Record<string, unknown>)[f] !== undefined);
  const columns = presentFields.join(', ');
  const placeholders = presentFields.map(f => `@${f}`).join(', ');

  const params: Record<string, unknown> = {};
  for (const f of presentFields) {
    let val = (data as Record<string, unknown>)[f];
    // Convert booleans to integers for SQLite
    if (typeof val === 'boolean') val = val ? 1 : 0;
    params[f] = val;
  }

  const result = db.prepare(`INSERT INTO contacts (${columns}) VALUES (${placeholders})`).run(params);
  return getContact(result.lastInsertRowid as number)!;
}

export function updateContact(id: number, data: Partial<Contact>): Contact {
  const fields = Object.keys(data).filter(f => f !== 'id' && f !== 'created_at');
  if (fields.length === 0) return getContact(id)!;

  const params: Record<string, unknown> = { id };
  for (const f of fields) {
    let val = (data as Record<string, unknown>)[f];
    if (typeof val === 'boolean') val = val ? 1 : 0;
    params[f] = val;
  }

  const setClauses = fields.map(f => `${f} = @${f}`).join(', ');
  db.prepare(`UPDATE contacts SET ${setClauses}, updated_at = CURRENT_TIMESTAMP WHERE id = @id`).run(params);
  return getContact(id)!;
}

export function deleteContact(id: number): void {
  console.log('[DB] Soft-deleting contact', id);
  db.prepare("UPDATE contacts SET deleted = 1, deleted_at = datetime('now'), updated_at = CURRENT_TIMESTAMP WHERE id = @id").run({ id });
  db.prepare("UPDATE research_history SET deleted_at = datetime('now'), status = 'dismissed' WHERE contact_id = @id").run({ id });
}

export function undeleteContact(id: number): void {
  console.log('[DB] Restoring contact', id);
  db.prepare("UPDATE contacts SET deleted = 0, deleted_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = @id").run({ id });
  db.prepare("UPDATE research_history SET deleted_at = NULL, status = 'processed' WHERE contact_id = @id").run({ id });
}

export function getOverdueFollowUps(): Contact[] {
  const rows = db.prepare(
    "SELECT * FROM contacts WHERE follow_up_due IS NOT NULL AND follow_up_due < datetime('now') AND status != 'responded' AND status != 'meeting_scheduled' ORDER BY follow_up_due ASC"
  ).all() as Record<string, unknown>[];
  return rows.map(rowToContact);
}

export function getTodayContacts(): Contact[] {
  const rows = db.prepare(
    "SELECT * FROM contacts WHERE date(created_at) = date('now') ORDER BY created_at DESC"
  ).all() as Record<string, unknown>[];
  return rows.map(rowToContact);
}

// ---- Research History ----

export function createResearchEntry(data: { person_name: string; company?: string; input_data: string; status?: string }): number {
  const result = db.prepare(
    "INSERT INTO research_history (person_name, company, input_data, status) VALUES (@person_name, @company, @input_data, @status)"
  ).run({ person_name: data.person_name, company: data.company || null, input_data: data.input_data, status: data.status || 'queued' });
  return result.lastInsertRowid as number;
}

export function updateResearchEntry(id: number, data: Record<string, unknown>): void {
  const fields = Object.keys(data);
  if (fields.length === 0) return;
  const params: Record<string, unknown> = { id };
  for (const f of fields) params[f] = data[f];
  const setClauses = fields.map(f => `${f} = @${f}`).join(', ');
  db.prepare(`UPDATE research_history SET ${setClauses} WHERE id = @id`).run(params);
}

export function getResearchHistory(filter: 'today' | 'week' | 'all' = 'today'): any[] {
  let dateFilter = "WHERE status != 'dismissed' AND deleted_at IS NULL";
  if (filter === 'today') dateFilter += " AND date(created_at, 'localtime') = date('now', 'localtime')";
  else if (filter === 'week') dateFilter += " AND created_at >= datetime('now', '-7 days')";
  const query = `SELECT * FROM research_history ${dateFilter} ORDER BY created_at DESC`;
  console.log('[DB] getResearchHistory query:', query);
  const results = db.prepare(query).all();
  console.log('[DB] getResearchHistory results:', results.length);
  return results;
}

export function getResearchStats(): { today: number; queued: number; generating: number; ready: number } {
  const today = (db.prepare("SELECT COUNT(*) as c FROM research_history WHERE status != 'dismissed' AND date(created_at, 'localtime') = date('now', 'localtime')").get() as any)?.c || 0;
  const queued = (db.prepare("SELECT COUNT(*) as c FROM research_history WHERE status IN ('queued', 'researching')").get() as any)?.c || 0;
  const generating = (db.prepare("SELECT COUNT(*) as c FROM research_history WHERE status = 'saved'").get() as any)?.c || 0;
  const ready = (db.prepare("SELECT COUNT(*) as c FROM research_history WHERE status = 'processed'").get() as any)?.c || 0;
  return { today, queued, generating, ready };
}

export function getCostAnalytics(range: 'today' | '7d' | '30d' | 'all' = 'all'): any {
  let dateFilter = '';
  if (range === 'today') dateFilter = "AND date(created_at, 'localtime') = date('now', 'localtime')";
  else if (range === '7d') dateFilter = "AND created_at >= datetime('now', '-7 days')";
  else if (range === '30d') dateFilter = "AND created_at >= datetime('now', '-30 days')";

  const base = `FROM research_history WHERE status != 'dismissed' AND deleted_at IS NULL ${dateFilter}`;

  const researchCost = (db.prepare(`SELECT COALESCE(SUM(research_cost), 0) as total ${base}`).get() as any)?.total || 0;
  const draftCost = (db.prepare(`SELECT COALESCE(SUM(draft_cost), 0) as total ${base}`).get() as any)?.total || 0;
  const contactCount = (db.prepare(`SELECT COUNT(*) as c ${base}`).get() as any)?.c || 0;
  const processedCount = (db.prepare(`SELECT COUNT(*) as c ${base} AND status IN ('saved','processed')`).get() as any)?.c || 0;

  // Gemini cost: research calls where model contains "Gemini" or "gemini"
  const geminiCost = (db.prepare(`SELECT COALESCE(SUM(research_cost), 0) as total ${base} AND (research_model LIKE '%Gemini%' OR research_model LIKE '%gemini%')`).get() as any)?.total || 0;
  const geminiCalls = (db.prepare(`SELECT COUNT(*) as c ${base} AND (research_model LIKE '%Gemini%' OR research_model LIKE '%gemini%')`).get() as any)?.c || 0;

  // Anthropic cost: draft calls where model contains "Claude" or "claude" or "sonnet" or "opus" or "haiku"
  const anthropicCost = (db.prepare(`SELECT COALESCE(SUM(draft_cost), 0) as total ${base} AND (draft_model LIKE '%Claude%' OR draft_model LIKE '%Sonnet%' OR draft_model LIKE '%Opus%' OR draft_model LIKE '%Haiku%')`).get() as any)?.total || 0;
  const anthropicCalls = (db.prepare(`SELECT COUNT(*) as c ${base} AND draft_model IS NOT NULL AND (draft_model LIKE '%Claude%' OR draft_model LIKE '%Sonnet%' OR draft_model LIKE '%Opus%' OR draft_model LIKE '%Haiku%')`).get() as any)?.c || 0;

  // Apify: count of profiles scraped via apify
  const apifyCalls = (db.prepare(`SELECT COUNT(*) as c ${base} AND linkedin_provider = 'apify'`).get() as any)?.c || 0;
  // Apify cost: ~$0.01 per profile (pay-per-result)
  const apifyCost = apifyCalls * 0.01;

  // Bright Data: count of profiles scraped via brightdata
  const brightdataCalls = (db.prepare(`SELECT COUNT(*) as c ${base} AND linkedin_provider = 'brightdata'`).get() as any)?.c || 0;
  // Bright Data cost: estimate ~$0.005 per profile
  const brightdataCost = brightdataCalls * 0.005;

  const totalCost = researchCost + draftCost + apifyCost + brightdataCost;
  const avgPerContact = contactCount > 0 ? totalCost / contactCount : 0;
  const avgPerOutreach = processedCount > 0 ? totalCost / processedCount : 0;

  return {
    range,
    total_cost: totalCost,
    contact_count: contactCount,
    processed_count: processedCount,
    avg_per_contact: avgPerContact,
    avg_per_outreach: avgPerOutreach,
    providers: {
      gemini: { cost: geminiCost, calls: geminiCalls, label: 'Gemini (Research)' },
      anthropic: { cost: anthropicCost, calls: anthropicCalls, label: 'Anthropic (Writing)' },
      apify: { cost: apifyCost, calls: apifyCalls, label: 'Apify (LinkedIn)' },
      brightdata: { cost: brightdataCost, calls: brightdataCalls, label: 'Bright Data (LinkedIn)' },
    },
  };
}
