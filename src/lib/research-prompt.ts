export function buildResearchPrompt(input: {
  name: string;
  email?: string;
  linkedin_url?: string;
  position?: string;
  company?: string;
  additional_context?: string;
}, extraContext?: { hubspotData?: string; gmailData?: string }): string {
  const parts: string[] = [];

  parts.push("You are researching a person for business outreach by LUBU Technologies (lubu.ai), an AI-powered biomechanical assessment platform company for PT clinics and sports organizations.");
  parts.push("");

  // PRIORITY 1: LinkedIn URL lookup
  if (input.linkedin_url) {
    const slugMatch = input.linkedin_url.match(/linkedin\.com\/in\/([a-z0-9._-]+)/i);
    const slug = slugMatch ? slugMatch[1].replace(/\/$/, '') : '';

    parts.push("CRITICAL FIRST STEP: A LinkedIn URL was provided. You MUST search for this exact profile FIRST.");
    parts.push(`LinkedIn URL: ${input.linkedin_url}`);
    parts.push("");
    parts.push("Search queries to use IN THIS ORDER:");
    parts.push(`1. "${input.linkedin_url}"`);
    if (slug) {
      parts.push(`2. "linkedin.com/in/${slug}" profile`);
      parts.push(`3. "${slug}" linkedin`);
      if (!/\d/.test(slug)) {
        const possibleName = slug.replace(/[._-]/g, ' ');
        parts.push(`4. "${possibleName}" (treating the URL slug as a possible name)`);
        if (input.company) parts.push(`5. "${possibleName}" "${input.company}"`);
      }
    }
    parts.push("");
    parts.push("From the LinkedIn profile, you MUST extract:");
    parts.push("- The person's REAL FULL NAME (NEVER use the URL slug as the name)");
    parts.push("- Current job title and company");
    parts.push("- Location");
    parts.push("- Key career highlights or previous roles");
    parts.push("");
    parts.push("After finding their real name from LinkedIn, CONTINUE researching using that name.");
    parts.push("");
  }

  // Person details
  if (input.name && input.name !== 'Unknown') {
    parts.push(`Person's name: ${input.name}`);
  } else if (input.linkedin_url) {
    parts.push("Note: No name was provided. You MUST find the real full name from the LinkedIn profile above.");
  }

  if (input.email) {
    parts.push(`Email: ${input.email}`);
    const domain = input.email.split('@')[1];
    if (domain) parts.push(`Also search for this person in context of ${domain}`);
  }

  if (input.company) {
    parts.push(`Company: ${input.company}`);
    if (input.name && input.name !== 'Unknown') {
      parts.push(`Search specifically for "${input.name}" at "${input.company}" to avoid confusion with other people.`);
    }
  }

  if (input.position) parts.push(`Known position: ${input.position}`);
  if (input.additional_context) parts.push(`Additional context: ${input.additional_context}`);

  // Always search for LinkedIn if no URL provided
  if (!input.linkedin_url && input.name && input.name !== 'Unknown') {
    parts.push("");
    parts.push(`IMPORTANT: Also search for "${input.name} LinkedIn" and "${input.name}${input.company ? ' ' + input.company : ''} site:linkedin.com" to find their LinkedIn profile.`);
  }

  // CRM/email context
  const hubspot = extraContext?.hubspotData;
  const gmail = extraContext?.gmailData;
  const hasHubspot = hubspot && !hubspot.includes('not configured') && !hubspot.startsWith('No matching') && !hubspot.startsWith('No contact');
  const hasGmail = gmail && !gmail.includes('not connected') && !gmail.startsWith('No email') && !gmail.startsWith('Gmail error');

  if (hasHubspot || hasGmail) {
    parts.push("");
    parts.push("EXISTING CRM/EMAIL DATA:");
    if (hasHubspot) parts.push(`HubSpot: ${hubspot}`);
    if (hasGmail) parts.push(`Gmail: ${gmail}`);
    if (hasGmail && (gmail!.toLowerCase().includes('no reply') || gmail!.toLowerCase().includes('no response'))) {
      parts.push('IMPORTANT: Prior unanswered outreach detected. Include a "Prior Outreach" talking point.');
    }
  }

  parts.push("");
  parts.push("Research thoroughly using all available web sources.");
  parts.push("");
  parts.push('Respond ONLY in JSON (no markdown fences, no preamble):');
  parts.push('{');
  parts.push('  "person_name": "Their REAL full name (NEVER use a URL slug or username)",');
  parts.push('  "current_role": "Current job title",');
  parts.push('  "company": "Current company",');
  parts.push('  "location": "City, Country or null",');
  parts.push('  "linkedin_url": "Confirmed LinkedIn URL or null",');
  parts.push('  "email_found": "Email if found, or null",');
  parts.push('  "confidence": "high|medium|low",');
  parts.push('  "executive_summary": "2-3 sentences. First sentence: pure fact (who they are). Second: LUBU angle. **Bold** name and company. *Italic* the angle.",');
  parts.push('  "talking_points": [{"title": "2-3 words", "text": "One sentence, 10-15 words", "source": "web|linkedin", "type": "fact|angle"}],');
  parts.push('  "suggested_category": "investor_health|investor_consumer|sales_pt|partnership|research|advisor|other",');
  parts.push('  "detailed_research": "Full notes for internal storage"');
  parts.push('}');
  parts.push("");
  parts.push("RULES:");
  parts.push("- person_name MUST be the real full name, never a URL slug or username");
  parts.push("- If you cannot find the real name, set confidence to 'low'");
  parts.push("- executive_summary: 2-3 sentences max");
  parts.push('- talking_points: 3-5 points. Mark type "fact" (verified from sources) or "angle" (strategic connection to LUBU). List facts first, then angles.');
  parts.push("- suggested_category: one of investor_health, investor_consumer, sales_pt, partnership, research, advisor, other");

  return parts.join('\n');
}
