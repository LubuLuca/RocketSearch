export interface LinkedInProfile {
  raw: any;
  name: string | null;
  first_name: string | null;
  last_name: string | null;
  headline: string | null;
  current_company: string | null;
  current_company_url: string | null;
  current_title: string | null;
  role_display: string | null;
  location: string | null;
  about: string | null;
  experience: Array<{ title: string; company: string; duration: string; description?: string }>;
  education: Array<{ school: string; degree?: string; field?: string }>;
  education_summary: string | null;
  skills: string[];
  languages: string[];
  organizations: Array<{ name: string; role: string | null; description: string | null }>;
  profile_url: string;
  avatar_url: string | null;
  followers: number | null;
  connections: number | null;
  people_also_viewed: Array<{ name: string; company: string; profile_url: string }>;
}

export async function scrapeLinkedInProfile(linkedinUrl: string): Promise<{
  success: boolean;
  profile: LinkedInProfile | null;
  error?: string;
  rawResponse?: any;
  responseStatus?: number;
  availableFields?: string[];
}> {
  const apiKey = process.env.BRIGHTDATA_API_KEY;
  if (!apiKey) return { success: false, profile: null, error: "BRIGHTDATA_API_KEY not set" };

  // Clean URL: strip query params, hash fragments, normalize
  let url = linkedinUrl.trim();
  const qm = url.indexOf('?'); if (qm !== -1) url = url.substring(0, qm);
  const hh = url.indexOf('#'); if (hh !== -1) url = url.substring(0, hh);
  url = url.replace(/\/+$/, '');
  if (url.startsWith('http://')) url = url.replace('http://', 'https://');
  url = url.replace('://m.linkedin.com', '://www.linkedin.com');
  if (!url.startsWith("http")) url = "https://" + url;
  if (!url.endsWith("/")) url += "/";

  console.log("[LinkedIn] Scraping:", url);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25000);

    const response = await fetch(
      "https://api.brightdata.com/datasets/v3/scrape?dataset_id=gd_l1viktl72bvl7bjuj0&include_errors=true",
      {
        method: "POST",
        headers: { "Authorization": `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify([{ url }]),
        signal: controller.signal,
      }
    );

    clearTimeout(timeout);
    console.log("[LinkedIn] Status:", response.status);

    if (!response.ok) {
      const err = await response.text();
      console.error("[LinkedIn] Error:", response.status, err.substring(0, 300));
      return { success: false, profile: null, error: `API ${response.status}: ${err.substring(0, 200)}`, responseStatus: response.status };
    }

    const data = await response.json();
    const result = Array.isArray(data) ? data[0] : data;
    if (!result) return { success: false, profile: null, error: "Empty response", rawResponse: data };

    const fields = Object.keys(result);
    console.log("[LinkedIn] Fields:", fields.join(", "));
    console.log("[LinkedIn] Name:", result.name, "| Company:", result.current_company_name || result.current_company, "| City:", result.city);

    // Log all long text fields for debugging
    for (const [key, value] of Object.entries(result)) {
      if (typeof value === 'string' && value.length > 50) {
        console.log(`[LinkedIn] Long text field: ${key} (${value.length} chars): ${value.substring(0, 100)}...`);
      }
    }

    // Find the best available bio text (Bright Data sometimes truncates "about")
    const bioFields = [result.about, result.summary, result.description];
    for (const [key, value] of Object.entries(result)) {
      if (typeof value === 'string' && value.length > 100 && !['url', 'input_url', 'avatar', 'banner_image'].includes(key)) {
        bioFields.push(value);
      }
    }
    const bestBio = bioFields
      .filter(Boolean)
      .sort((a, b) => (b?.length || 0) - (a?.length || 0))[0] || null;

    const profile: LinkedInProfile = {
      raw: result,
      name: result.name || null,
      first_name: result.first_name || null,
      last_name: result.last_name || null,
      headline: result.headline || null,
      current_company: result.current_company_name || (typeof result.current_company === 'string' ? result.current_company : result.current_company?.name) || null,
      current_company_url: result.current_company?.link || null,
      current_title: result.current_title || null,
      role_display: null, // derived after construction
      location: result.city || result.location || null,
      about: bestBio,
      experience: normExp(result.experience),
      education: normEdu(result.education),
      education_summary: result.educations_details || null,
      skills: normSkills(result.skills),
      languages: (Array.isArray(result.languages) ? result.languages : []).map((l: any) => typeof l === 'string' ? l : l.title || '').filter(Boolean),
      organizations: (Array.isArray(result.organizations) ? result.organizations : []).map((o: any) => ({
        name: o.title || o.name || '',
        role: o.membership_type || null,
        description: o.description || null,
      })).filter((o: any) => o.name),
      profile_url: result.url || result.input_url || url,
      avatar_url: result.avatar || null,
      followers: result.followers || null,
      connections: result.connections || null,
      people_also_viewed: (Array.isArray(result.people_also_viewed) ? result.people_also_viewed : []).slice(0, 5).map((p: any) => ({
        name: p.name || '', company: p.about || '', profile_url: p.profile_link || '',
      })),
    };

    // Derive role_display: best available professional title
    let roleSource = 'none';
    if (profile.current_title && profile.current_title.length > 3) {
      profile.role_display = profile.current_title;
      roleSource = 'current_title';
    } else if (profile.headline && profile.headline.length > 3) {
      profile.role_display = profile.headline;
      roleSource = 'headline';
    } else if (profile.experience.length > 0) {
      const exp0 = profile.experience[0];
      profile.role_display = `${exp0.title} at ${exp0.company}`;
      roleSource = 'experience[0]';
    } else if (profile.current_company) {
      profile.role_display = profile.current_company;
      roleSource = 'company';
    } else {
      profile.role_display = null;
    }
    console.log(`[LinkedIn] role_display selected from: ${roleSource} → "${profile.role_display}"`);

    console.log("[LinkedIn] Normalized:", profile.name, "|", profile.role_display, "|", profile.current_company);
    return { success: true, profile, rawResponse: result, responseStatus: response.status, availableFields: fields };
  } catch (error: any) {
    if (error.name === 'AbortError') return { success: false, profile: null, error: "Timed out (25s)" };
    console.error("[LinkedIn] Error:", error.message);
    return { success: false, profile: null, error: error.message };
  }
}

function normExp(raw: any): LinkedInProfile['experience'] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 10).map((i: any) => ({
    title: i.title || i.role || 'Unknown',
    company: typeof i.company === 'string' ? i.company : i.company?.name || i.organization || 'Unknown',
    duration: i.duration || i.date_range || '',
    description: i.description || undefined,
  }));
}

function normEdu(raw: any): LinkedInProfile['education'] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 5).map((i: any) => ({
    school: i.school || i.institution || i.name || 'Unknown',
    degree: i.degree || i.degree_name || undefined,
    field: i.field_of_study || i.field || undefined,
  }));
}

function normSkills(raw: any): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 15).map((i: any) => typeof i === 'string' ? i : i.name || '').filter(Boolean);
}
