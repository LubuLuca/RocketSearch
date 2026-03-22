# LUBU Outreach Intelligence Platform: Build Plan

## CONTEXT

You are building a webapp for Luca Buratto, CEO of LUBU Technologies (lubu.ai), a Movement Intelligence company building AI-powered biomechanical assessment platforms. Luca needs a tool to manage cold outreach at scale to potential investors, partners, advisors, and research collaborators.

The app uses the Anthropic API with MCP (Model Context Protocol) servers to connect to Luca's HubSpot CRM and Gmail, plus web search for prospect research. It generates personalized outreach messages (email + LinkedIn) based on AI-powered research.

## TECH STACK

- **Framework:** Next.js 15 (App Router, TypeScript)
- **Styling:** Tailwind CSS v4 + shadcn/ui (latest)
- **Database:** SQLite via better-sqlite3 (local, zero-config, persistent)
- **AI:** Anthropic SDK (@anthropic-ai/sdk) with claude-sonnet-4-20250514
- **MCP Integration:** Anthropic API's native mcp_servers parameter for HubSpot and Gmail
- **Package manager:** pnpm

## MCP SERVER URLS (ACTIVE AND AUTHENTICATED)

These MCP servers are already authenticated in Luca's Claude.ai account. When calling the Anthropic API with mcp_servers, use these exact URLs:

```json
[
  {"type": "url", "url": "https://mcp.hubspot.com/anthropic", "name": "hubspot"},
  {"type": "url", "url": "https://gmail.mcp.claude.com/mcp", "name": "gmail"},
  {"type": "url", "url": "https://gcal.mcp.claude.com/mcp", "name": "gcal"}
]
```

IMPORTANT: MCP authentication tokens are NOT available to this app directly. The Anthropic API handles MCP auth when you pass mcp_servers in the API call. This means:
- All HubSpot/Gmail operations MUST go through the Anthropic API (Claude as intermediary), not direct API calls
- The app sends a prompt to Claude via the API with mcp_servers attached, Claude uses the tools, and returns results
- There is no separate HubSpot API key or Gmail OAuth token to configure

## DESIGN DIRECTION

**Aesthetic:** Industrial-utilitarian meets editorial. Think Bloomberg Terminal crossed with a high-end design agency dashboard. Dark background (not pure black: use #0A0A0F or similar deep navy-black), with sharp accent colors. Primary accent: electric blue (#3B82F6). Secondary: warm amber (#F59E0B) for warnings/follow-ups. Success: emerald (#10B981).

**Typography:** Use "JetBrains Mono" for data/labels/status badges (monospace conveys precision). Use "DM Sans" for body text and headings (clean, geometric, professional). Both available via Google Fonts.

**Layout principles:**
- Sidebar navigation (collapsed by default, icon-only, expands on hover)
- Cards with subtle borders (1px rgba white 8%) and glass-morphism backgrounds (rgba white 4% with backdrop-blur)
- Status badges as pill shapes with category-specific colors
- Generous padding inside cards, tight spacing between sections
- No rounded-everything. Use border-radius: 8px for cards, 4px for buttons, 2px for inputs
- Transitions on all interactive elements (150ms ease)
- Loading states: skeleton shimmer animation, never a spinner

**Key UX principles:**
- ZERO unnecessary clicks. Every action should be reachable in 1-2 clicks max
- Copy buttons next to every generated text (with "Copied!" feedback)
- External links (LinkedIn, Gmail) open in new tabs
- Toast notifications for async operations (research complete, draft created, etc.)
- Empty states with clear CTAs (never a blank page)

---

## APPLICATION STRUCTURE

```
src/
├── app/
│   ├── layout.tsx              # Root layout with sidebar nav
│   ├── page.tsx                # Redirects to /outreach
│   ├── outreach/
│   │   └── page.tsx            # Main outreach workspace
│   ├── contacts/
│   │   └── page.tsx            # Contact database view
│   └── settings/
│       └── page.tsx            # Settings and blurbs
├── components/
│   ├── layout/
│   │   ├── Sidebar.tsx         # Icon sidebar nav
│   │   └── TopBar.tsx          # Page title + global actions
│   ├── outreach/
│   │   ├── InputPanel.tsx      # Contact input + category selector
│   │   ├── ResearchCard.tsx    # Research summary display
│   │   ├── DraftCard.tsx       # Generated messages with copy/send
│   │   └── ContactCard.tsx     # Final contact card with actions
│   ├── contacts/
│   │   ├── ContactTable.tsx    # Sortable/filterable table
│   │   ├── ContactRow.tsx      # Individual row
│   │   └── StatusBadge.tsx     # Status pill component
│   ├── settings/
│   │   ├── BlurbEditor.tsx     # Category blurb editor
│   │   ├── TemplateEditor.tsx  # Email template instructions
│   │   └── DocLinksEditor.tsx  # Deck/one-pager URL fields
│   └── ui/                     # shadcn/ui components
├── lib/
│   ├── db.ts                   # SQLite schema + queries
│   ├── anthropic.ts            # Anthropic API client + MCP calls
│   ├── research.ts             # Research orchestration logic
│   └── types.ts                # TypeScript types/interfaces
├── api/
│   ├── research/
│   │   └── route.ts            # POST: trigger research for a person
│   ├── draft/
│   │   └── route.ts            # POST: generate outreach messages
│   ├── contacts/
│   │   └── route.ts            # GET/POST/PATCH: contact CRUD
│   ├── settings/
│   │   └── route.ts            # GET/PUT: settings CRUD
│   └── gmail-draft/
│       └── route.ts            # POST: create Gmail draft via MCP
```

---

## DATABASE SCHEMA (SQLite)

```sql
-- Settings table (single row, upserted)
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

-- Contacts table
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
  -- category values: 'investor', 'sales', 'partnership', 'research', 'advisor', 'other'
  status TEXT DEFAULT 'not_contacted',
  -- status values: 'not_contacted', 'reached_out', 'responded', 'meeting_scheduled', 'no_response'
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
  -- doc_attached values: null, 'deck', 'one_pager', 'both'
  hubspot_id TEXT,
  notes TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

---

## TYPES (TypeScript)

```typescript
// lib/types.ts

export type ContactCategory = 'investor' | 'sales' | 'partnership' | 'research' | 'advisor' | 'other';

export type ContactStatus = 'not_contacted' | 'reached_out' | 'responded' | 'meeting_scheduled' | 'no_response';

export type DocAttachment = 'deck' | 'one_pager' | 'both' | null;

export interface Contact {
  id: number;
  first_name: string;
  last_name: string;
  email: string | null;
  company: string | null;
  position: string | null;
  linkedin_url: string | null;
  location: string | null;
  category: ContactCategory;
  status: ContactStatus;
  warm_intro: boolean;
  introducer_name: string | null;
  linkedin_sent: boolean;
  linkedin_sent_at: string | null;
  email_sent: boolean;
  email_sent_at: string | null;
  follow_up_due: string | null;
  research_summary: string | null;
  linkedin_message: string | null;
  email_subject: string | null;
  email_body: string | null;
  doc_attached: DocAttachment;
  hubspot_id: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface Settings {
  blurb_investment: string;
  blurb_sales: string;
  blurb_partnership: string;
  blurb_research: string;
  template_instructions_investment: string;
  template_instructions_sales: string;
  template_instructions_partnership: string;
  template_instructions_research: string;
  deck_url: string;
  one_pager_url: string;
}

export interface ResearchResult {
  person_name: string;
  confirmed_identity: string;
  current_role: string;
  company: string;
  email_found: string | null;
  linkedin_url: string | null;
  location: string | null;
  summary: string;           // 3-5 sentence research summary
  relevance_to_lubu: string; // Why this person matters
  suggested_angle: string;   // Recommended outreach approach
  suggested_category: ContactCategory;
  sources: string[];          // Where the info came from
  hubspot_found: boolean;
  gmail_found: boolean;
  raw_findings: string;       // Full research text for reference
}
```

---

## BUILD STEPS

Execute these steps IN ORDER. Each step should be a complete, working increment. Test after each step before moving to the next.

### STEP 1: Project Setup

```bash
pnpm create next-app@latest lubu-outreach --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
cd lubu-outreach
pnpm add better-sqlite3 @anthropic-ai/sdk
pnpm add -D @types/better-sqlite3
pnpm dlx shadcn@latest init
# When prompted: use default style, slate base color, CSS variables yes
pnpm dlx shadcn@latest add button card input label select textarea tabs badge table toast dialog dropdown-menu separator skeleton switch tooltip
```

Add Google Fonts to `src/app/layout.tsx`:
```html
<link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
```

Create `.env.local`:
```
ANTHROPIC_API_KEY=<luca_will_fill_this>
```

### STEP 2: Database Layer

Create `src/lib/db.ts`. Initialize SQLite with the schema above. Export helper functions:

- `getSettings(): Settings`
- `updateSettings(settings: Partial<Settings>): void`
- `getContacts(filters?: { status?, category?, search? }): Contact[]`
- `getContact(id: number): Contact | null`
- `createContact(data: Partial<Contact>): Contact`
- `updateContact(id: number, data: Partial<Contact>): Contact`
- `deleteContact(id: number): void`
- `getOverdueFollowUps(): Contact[]`

IMPORTANT: better-sqlite3 runs synchronously, which is fine for SQLite. Wrap it properly for Next.js:
```typescript
import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = path.join(process.cwd(), 'data', 'outreach.db');

// Ensure data directory exists
import fs from 'fs';
if (!fs.existsSync(path.dirname(DB_PATH))) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Run migrations on startup
db.exec(`CREATE TABLE IF NOT EXISTS ...`);
```

Add `data/` to `.gitignore`.

### STEP 3: Anthropic API + MCP Integration Layer

Create `src/lib/anthropic.ts`. This is the core intelligence layer. All AI operations go through here.

```typescript
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic(); // Uses ANTHROPIC_API_KEY env var

const MCP_SERVERS = [
  { type: "url" as const, url: "https://mcp.hubspot.com/anthropic", name: "hubspot" },
  { type: "url" as const, url: "https://gmail.mcp.claude.com/mcp", name: "gmail" },
];

// Research a person using MCP (HubSpot + Gmail) and web search
export async function researchPerson(input: {
  name: string;
  email?: string;
  linkedin_url?: string;
  position?: string;
  company?: string;
  additional_context?: string;
}): Promise<ResearchResult> {
  // Step 1: Search HubSpot and Gmail via MCP
  const mcp_response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 4096,
    mcp_servers: MCP_SERVERS,
    messages: [{
      role: "user",
      content: `You are researching a person for a business outreach campaign by LUBU Technologies (lubu.ai), a Movement Intelligence company building AI-powered biomechanical assessment platforms for PT clinics and sports organizations.

Research this person:
- Name: ${input.name}
${input.email ? `- Email: ${input.email}` : ''}
${input.linkedin_url ? `- LinkedIn: ${input.linkedin_url}` : ''}
${input.position ? `- Position: ${input.position}` : ''}
${input.company ? `- Company: ${input.company}` : ''}
${input.additional_context ? `- Additional context: ${input.additional_context}` : ''}

DO THIS IN ORDER:
1. Search HubSpot for this contact by name and/or email. Report what you find (contact properties, notes, activities).
2. Search Gmail for any email threads with this person or their email domain. Report recent exchanges.
3. Based on what you found, provide a structured summary.

Respond ONLY in this JSON format (no markdown, no backticks):
{
  "hubspot_found": true/false,
  "hubspot_data": "summary of HubSpot findings or 'No record found'",
  "gmail_found": true/false,
  "gmail_data": "summary of Gmail findings or 'No emails found'",
  "email_found": "email address if discovered, or null",
  "suggested_category": "investor|sales|partnership|research|advisor|other"
}`
    }]
  });

  // Extract text from MCP response (handle multiple content blocks)
  const mcp_text = mcp_response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('\n');

  // Step 2: Web search for public information
  const web_response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 4096,
    tools: [{ type: "web_search_20250305", name: "web_search" }],
    messages: [{
      role: "user",
      content: `Research this person for business outreach purposes. Find their current role, company, recent news, publications, talks, and anything relevant to a health technology / biomechanics / sports science / medical device company reaching out to them.

Person: ${input.name}
${input.email ? `Email: ${input.email}` : ''}
${input.linkedin_url ? `LinkedIn: ${input.linkedin_url}` : ''}
${input.position ? `Position: ${input.position}` : ''}
${input.company ? `Company: ${input.company}` : ''}

Search broadly. Check their company website, recent news, published papers, conference talks, LinkedIn activity (via search), and any public interviews or podcasts.

Respond ONLY in this JSON format (no markdown, no backticks):
{
  "person_name": "Full Name",
  "confirmed_identity": "1-2 sentence confirmation of who this person is",
  "current_role": "Current title",
  "company": "Current company",
  "location": "City, Country if found",
  "linkedin_url": "URL if found or confirmed",
  "email_found": "email if found publicly, or null",
  "key_facts": ["fact 1", "fact 2", "fact 3", "..."],
  "recent_activity": "Recent news, publications, talks, or notable activity",
  "relevance_to_lubu": "Why this person could matter for a biomechanical AI health tech company",
  "suggested_angle": "Recommended approach angle for outreach",
  "sources": ["source 1", "source 2"]
}`
    }]
  });

  const web_text = web_response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('\n');

  // Step 3: Synthesize both into a ResearchResult
  // Parse the JSON responses (with fallback for malformed JSON)
  // Merge HubSpot/Gmail intel with web research
  // Return structured ResearchResult

  // (Implementation: parse both JSON blobs, merge, return ResearchResult)
}

// Generate outreach messages
export async function generateOutreach(input: {
  research: ResearchResult;
  category: ContactCategory;
  blurb: string;
  template_instructions: string;
  doc_urls: { deck?: string; one_pager?: string };
  doc_to_attach: DocAttachment;
  warm_intro?: { introducer: string };
}): Promise<{ linkedin_message: string; email_subject: string; email_body: string }> {

  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    messages: [{
      role: "user",
      content: `You are writing cold outreach for Luca Buratto, CEO of LUBU Technologies (lubu.ai).

ABOUT LUBU (use this as context, do not copy verbatim):
${input.blurb}

TEMPLATE INSTRUCTIONS (follow these strictly for tone and structure):
${input.template_instructions}

RESEARCH ON THE RECIPIENT:
${JSON.stringify(input.research, null, 2)}

OUTREACH CATEGORY: ${input.category}
${input.warm_intro ? `WARM INTRO: Introduced by ${input.warm_intro.introducer}. Reference this naturally.` : 'COLD OUTREACH: No prior connection.'}
${input.doc_to_attach === 'deck' ? `INCLUDE THIS LINK naturally in the email: ${input.doc_urls.deck}` : ''}
${input.doc_to_attach === 'one_pager' ? `INCLUDE THIS LINK naturally in the email: ${input.doc_urls.one_pager}` : ''}
${input.doc_to_attach === 'both' ? `INCLUDE THESE LINKS naturally in the email: Deck: ${input.doc_urls.deck} | One-pager: ${input.doc_urls.one_pager}` : ''}

GENERATE TWO PIECES:

1. LINKEDIN CONNECTION NOTE:
- MAXIMUM 300 characters (this is a hard LinkedIn limit, count carefully)
- Personal, specific to this person (reference something from the research)
- No generic "I'd love to connect" filler
- No exclamation marks
- Sign off with just "Luca" or no sign-off

2. EMAIL:
- Subject line: short, specific, no clickbait
- Body: concise, direct, no hype, no exclamation marks
- Reference something specific about the person (from research)
- Make clear why you are reaching out and what the connection point is
- NEVER use em dashes. Use colons, commas, parentheses, or periods instead
- Sign off with "Warm regards,\\nLuca"
- Do NOT include any email signature block beyond the name

Respond ONLY in this JSON format (no markdown, no backticks):
{
  "linkedin_message": "...",
  "email_subject": "...",
  "email_body": "..."
}`
    }]
  });

  const text = response.content
    .filter(block => block.type === 'text')
    .map(block => block.text)
    .join('');

  // Parse and return
  const clean = text.replace(/```json|```/g, '').trim();
  return JSON.parse(clean);
}

// Create Gmail draft via MCP
export async function createGmailDraft(input: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ success: boolean; draft_id?: string; error?: string }> {
  try {
    const response = await client.messages.create({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1024,
      mcp_servers: [
        { type: "url" as const, url: "https://gmail.mcp.claude.com/mcp", name: "gmail" }
      ],
      messages: [{
        role: "user",
        content: `Create a Gmail draft with these exact details:
To: ${input.to}
Subject: ${input.subject}
Body:
${input.body}

Create the draft now. Confirm when done.`
      }]
    });

    return { success: true };
  } catch (error) {
    return { success: false, error: String(error) };
  }
}
```

CRITICAL IMPLEMENTATION NOTES for the Anthropic API + MCP calls:
- The mcp_servers parameter is passed at the top level of the messages.create() call
- MCP tool results come back as content blocks with type "mcp_tool_result"
- Always filter content blocks by type to extract text vs tool results
- JSON parsing from Claude responses needs defensive handling (strip markdown fences, handle malformed JSON)
- Add try/catch around all API calls with meaningful error messages
- Add a 60-second timeout for research calls (MCP can be slow)

### STEP 4: API Routes

Create Next.js API routes under `src/app/api/`:

**`api/research/route.ts`** (POST)
- Accepts: `{ name, email?, linkedin_url?, position?, company?, additional_context? }`
- Calls `researchPerson()` from anthropic.ts
- Returns: ResearchResult JSON
- This is a long-running call (10-30 seconds). Use streaming or return immediately with a job ID and poll. Simplest approach: just let it take time and show a skeleton loader on the frontend.

**`api/draft/route.ts`** (POST)
- Accepts: `{ research: ResearchResult, category, doc_to_attach, warm_intro? }`
- Fetches settings from DB to get the right blurb and template_instructions for the category
- Calls `generateOutreach()`
- Returns: `{ linkedin_message, email_subject, email_body }`

**`api/gmail-draft/route.ts`** (POST)
- Accepts: `{ to, subject, body }`
- Calls `createGmailDraft()`
- Returns: `{ success, draft_id?, error? }`

**`api/contacts/route.ts`** (GET, POST, PATCH)
- GET: returns all contacts with optional query params for filtering (status, category, search)
- POST: creates a new contact
- PATCH: updates a contact (requires id in body)

**`api/settings/route.ts`** (GET, PUT)
- GET: returns current settings
- PUT: updates settings

### STEP 5: Settings Page (`/settings`)

Three sections, each as a card:

**SECTION 1: Outreach Blurbs**
Four textarea fields, one per category (Investment, Sales, Partnership, Research). Each has:
- A label with the category name
- A textarea (8 rows) for the blurb
- A helper text: "This context about LUBU will be used when generating outreach for [category] contacts"
- Prepopulate with sensible defaults:

Investment blurb default:
```
LUBU Technologies is the Movement Intelligence platform for musculoskeletal health. Our proprietary hardware and AI transform real-world movement data into clinical-grade biomechanical insights, giving practitioners continuous visibility into patient recovery beyond the clinic walls. Validated with pro sports organizations (MLS, Juventus), now scaling into PT clinics. $125K ARR, zero sales team, patented platform built for under $500K on 70 years of medical device expertise. Raising a $4-5M seed round.
```

Sales blurb default:
```
LUBU Technologies gives PT clinics continuous visibility into patient movement between visits. Our sensor-equipped insoles capture 70+ validated biomechanical metrics (gait symmetry, load distribution, pronation, injury risk) and deliver them through an AI-powered dashboard. Clinicians use the data to personalize treatment, track recovery progress, and demonstrate outcomes. Validated with MLS and MLB organizations, now deploying in physical therapy.
```

Partnership blurb default:
```
LUBU Technologies builds AI-powered biomechanical assessment platforms. Our ultra-thin pressure sensors embedded in insoles capture ground reaction forces, gait dynamics, and 70+ validated movement metrics. The platform is validated with professional sports organizations and expanding into clinical rehabilitation. We are looking for strategic partners in hardware, clinical research, and health technology distribution.
```

Research blurb default:
```
LUBU Technologies captures real-world ground reaction force and gait data using proprietary pressure sensors embedded in insoles. Our platform delivers 70+ validated biomechanical metrics across sport and clinical categories. We work with professional sports organizations (MLS, MLB) and are expanding into post-surgical rehabilitation monitoring for PT clinics. We are interested in research collaborations that advance the science of movement analysis and clinical gait assessment.
```

**SECTION 2: Template Instructions**
Four textarea fields (one per category) for email style/structure instructions. These are meta-instructions that tell the AI HOW to write, not WHAT to write.

Investment default:
```
Keep it under 8 lines. Lead with what LUBU does in one sentence. Then why you are reaching out to this specific person (reference their fund thesis, portfolio, or recent activity). Close with a specific ask (15-min call, or offer to send the deck). No pitch deck attached unless toggled. Tone: confident, direct, founder-to-investor. No hype.
```

Sales default:
```
Lead with the problem the recipient's clinic or organization faces (loss of visibility between patient visits, subjective assessments, reimbursement pressure). Then position LUBU as the solution in 1-2 sentences. Reference something specific about their practice or organization. Close with an offer to show a 10-minute demo. Tone: consultative, not salesy.
```

Partnership default:
```
Lead with a specific connection point (shared technology focus, complementary capabilities, mutual contact). Explain what LUBU does in one sentence. Explain why a partnership makes sense for BOTH sides (not just for LUBU). Close with a suggestion for a short exploratory call. Tone: peer-to-peer, collaborative.
```

Research default:
```
Lead with a specific reference to the recipient's published research, lab focus, or recent work. Explain what data LUBU captures and why it could be relevant to their research. Do NOT pitch LUBU as a product. Frame this as a potential data collaboration or research partnership. Close with a request for a 20-minute conversation to explore fit. Tone: academic-adjacent, respectful of their time and expertise.
```

**SECTION 3: Document Links**
Two input fields:
- "Pitch Deck URL" (text input)
- "One-Pager URL" (text input)
- Helper text: "These links can be optionally included in outreach emails"

All fields auto-save on blur (no explicit save button needed). Show a subtle "Saved" toast when settings update.

### STEP 6: Outreach Page (`/outreach`) - THE MAIN WORKSPACE

This is the core of the app. It has a multi-step flow within a single page:

**STATE MACHINE:**
```
idle → inputting → researching → review_research → generating → review_drafts → done
```

**LAYOUT:** Single column, centered (max-w-3xl), with cards stacking vertically as the workflow progresses.

**CARD 1: Input Panel** (always visible)

Fields:
- **Full name** (text input, required)
- **Email** (text input, optional)
- **LinkedIn URL** (text input, optional)
- **Position / Role** (text input, optional, placeholder: "e.g. Professor of Bioengineering")
- **Company / Organization** (text input, optional, placeholder: "e.g. Stanford University")
- **Category** (single-select dropdown: Investor, Sales Lead, Partner, Research Collaborator, Advisor, Other)
- **Warm intro toggle** (switch). When ON, shows an additional text input: "Introduced by" (text input for introducer name)
- **Additional context** (textarea, optional, placeholder: "Any other info to help with research. e.g. 'Met at PMWC conference' or 'Referred by Stuart Jenkins'")
- **Attach document** (radio group: None, Pitch Deck, One-Pager, Both). Show the actual URLs from settings next to each option so Luca can verify. If no URLs are configured in settings, show a warning: "Configure document links in Settings first"

**Button:** "Research This Person" (primary, full-width at bottom of card)

**CARD 2: Research Summary** (appears after research completes)

Shows a structured research card with:
- **Header:** Person's name (large), current role and company below
- **Badges:** Source indicators (HubSpot: green badge if found, gray if not. Gmail: green/gray. Web: always green)
- **Section: Identity Confirmed** - 1-2 sentences confirming who this person is
- **Section: Key Findings** - bullet points of the most relevant facts
- **Section: Relevance to LUBU** - why this person matters
- **Section: Suggested Approach** - recommended outreach angle
- **Section: Suggested Category** - with option to override (dropdown)

If research found an email not in the input, show it prominently with a "Use this email" button that populates the email field.

**Buttons at bottom of research card:**
- "Generate Outreach" (primary) - proceeds to draft generation
- "Edit Input & Re-Research" (secondary) - goes back to input, preserves data
- "Adjust Angle" (text button) - opens an inline textarea where Luca can type custom angle instructions that will be appended to the prompt

**CARD 3: Draft Review** (appears after drafts are generated)

Two sub-cards side by side (on desktop) or stacked (on mobile):

**LinkedIn Message sub-card:**
- Character count displayed (e.g., "247 / 300")
- If over 300, show in red with warning
- The message text in a styled container
- "Copy" button (copies to clipboard, shows "Copied!" for 2 seconds)
- "Open LinkedIn Profile" button (opens linkedin_url in new tab). Only show if linkedin_url exists.
- Small "Regenerate" button

**Email sub-card:**
- Subject line displayed separately in a highlighted bar
- Email body in a styled container
- "Copy Email" button (copies subject + body)
- "Create Gmail Draft" button (calls api/gmail-draft, then shows "Draft created! Open Gmail" link)
- Small "Regenerate" button

**Below both sub-cards:**
- "Save Contact" button (primary, full-width). This saves everything to the database: contact info, research summary, generated messages, category, warm intro, etc. Status defaults to "not_contacted".
- After saving, the card transforms into a confirmation with:
  - "Mark LinkedIn Sent" button (sets linkedin_sent = true, linkedin_sent_at = now, updates status to "reached_out")
  - "Mark Email Sent" button (sets email_sent = true, email_sent_at = now, updates status to "reached_out", sets follow_up_due = now + 7 days)
  - "View in Contacts" link

**CARD 4: Quick Queue** (persistent at the bottom of the outreach page)

A small, collapsed card that shows: "[N] contacts saved today | [M] follow-ups overdue"
Click to expand and see a mini-table of today's contacts with their status.

### STEP 7: Contacts Page (`/contacts`)

A full-width data table with:

**Filters bar (top):**
- Search input (searches name, company, email)
- Category filter (multi-select: all categories)
- Status filter (multi-select: all statuses)
- "Overdue follow-ups only" toggle

**Table columns:**
| Column | Width | Content |
|--------|-------|---------|
| Name | 200px | First + Last name, clickable (opens contact detail) |
| Company | 150px | Company name |
| Position | 150px | Role/title |
| Category | 100px | Color-coded badge |
| Status | 120px | Color-coded badge with dropdown to change |
| LinkedIn | 60px | Checkmark icon (green if sent, gray if not). Click to toggle. |
| Email | 60px | Checkmark icon (green if sent, gray if not). Click to toggle. |
| Warm Intro | 80px | Introducer name or "-" |
| Last Contact | 100px | Most recent of linkedin_sent_at or email_sent_at, relative time ("3d ago") |
| Follow-up | 100px | Due date. RED if overdue. Green if upcoming. Gray if not set. |
| Actions | 80px | "..." menu: View research, Copy LinkedIn msg, Copy email, Open LinkedIn, Delete |

**Status badge colors:**
- not_contacted: gray
- reached_out: blue
- responded: green
- meeting_scheduled: emerald
- no_response: amber/warning

**Category badge colors:**
- investor: purple
- sales: blue
- partnership: teal
- research: indigo
- advisor: amber
- other: gray

**Row behavior:**
- Clicking a row opens a slide-over panel (or modal) with the full contact detail:
  - All contact fields (editable)
  - Research summary (read-only, with "Re-research" button)
  - LinkedIn message (read-only, with copy button)
  - Email (read-only, with copy button and "Create new Gmail draft" button)
  - Activity timeline: when created, when LinkedIn sent, when email sent, status changes
  - Notes textarea (free text, auto-saves)

**Empty state:** "No contacts yet. Start by researching someone on the Outreach page." with a button linking to /outreach.

### STEP 8: Global Layout and Navigation

**Sidebar (left, 60px wide, expands to 200px on hover):**
- LUBU logo at top (just the letter "L" in a square when collapsed, "LUBU" when expanded)
- Nav items with icons:
  - Outreach (icon: Send/PaperPlane)
  - Contacts (icon: Users)
  - Settings (icon: Gear)
- At bottom: overdue follow-up count badge (red circle with number)

**Top bar:** Page title on the left. On the right: quick stats ("12 contacts | 3 overdue | 5 reached out")

### STEP 9: Polish and Error Handling

- Add loading skeletons for all async operations (research, draft generation, Gmail draft creation)
- Add error toasts for failed API calls with retry buttons
- Add empty states for all pages
- Add keyboard shortcuts: Cmd+K to focus search on contacts page
- Add responsive design: sidebar collapses to bottom nav on mobile
- Add proper favicon (simple "L" in brand blue)
- Ensure all external links have target="_blank" rel="noopener noreferrer"
- Add copy-to-clipboard feedback animation (button text changes, subtle green flash)

### STEP 10: Default Data Seeding

On first run (when settings table is empty), auto-populate with the default blurbs and template instructions defined in Step 5. This way Luca has a working app immediately without configuring anything first.

---

## CRITICAL REMINDERS

1. **Never use em dashes (—) in any generated text.** This is a hard rule. Use colons, commas, parentheses, or periods instead. Enforce this in all prompts to the Anthropic API.

2. **LinkedIn messages MUST be under 300 characters.** Count characters on the frontend and show a warning if exceeded. Enforce in the API prompt.

3. **All MCP operations go through the Anthropic API.** There are no direct HubSpot or Gmail API calls. Claude is the intermediary.

4. **JSON parsing from Claude responses needs defensive handling.** Always strip markdown code fences, handle partial JSON, and have fallback error messages.

5. **The app should work offline for the contacts database.** SQLite is local. Only research and draft generation require network.

6. **Settings should auto-save.** No explicit save button. Debounce inputs (500ms) and save on blur.

7. **The tone of all generated content must be: direct, warm, no hype, no exclamation marks, no AI-sounding filler.** Reinforce this in every API prompt.

---

## OPTIONAL ENHANCEMENTS (AFTER CORE IS WORKING)

These are NOT part of the initial build. Only add these if the core is solid:

1. **Batch import:** Upload a CSV of names/emails/LinkedIn URLs and queue them for research
2. **HubSpot sync button:** Push a contact's data to HubSpot (create or update) via MCP
3. **Follow-up drafts:** When a follow-up is overdue, generate a follow-up email with one click
4. **Analytics dashboard:** Outreach stats (sent this week, response rate, by category)
5. **Export to CSV:** Download the contacts table as a spreadsheet
6. **LinkedIn PDF upload:** Allow uploading a LinkedIn "Save to PDF" export to extract richer profile data during research
