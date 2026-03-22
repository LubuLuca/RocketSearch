/**
 * Apify LinkedIn Profile Scraper provider.
 * Actor: dev_fusion/Linkedin-Profile-Scraper (ID: 2SyF0bVxmgGr8IVCZ)
 *
 * Real output fields (verified from actual API responses):
 * fullName, firstName, lastName, headline, about, email, mobileNumber,
 * jobTitle, jobStartedOn, jobEndedOn, jobLocation, jobStillWorking,
 * companyName, companyIndustry, companyWebsite, companyLinkedin, companySize,
 * experiences[{title, companyName, jobDescription, jobStartedOn, jobEndedOn, jobStillWorking, jobLocation}],
 * educations[{title(=school), subtitle(=degree+field), description, period}],
 * skills[{title}], languages[], organizations[], publications[], patents[],
 * linkedinUrl, linkedinPublicUrl, followers, connections, profilePic, ...
 */

import type { LinkedInProfile } from './linkedin-provider';

const ACTOR_ID = '2SyF0bVxmgGr8IVCZ';
const POLL_INTERVAL_MS = 3000;
const MAX_POLLS = 30;

export interface ApifyScrapeResult {
  success: boolean;
  profile: LinkedInProfile | null;
  provider: 'apify';
  error?: string;
  rawResponse?: any;
  rawKeys?: string[];
}

export async function scrapeLinkedInProfileApify(linkedinUrl: string): Promise<ApifyScrapeResult> {
  const apiKey = process.env.APIFY_API_KEY;
  if (!apiKey || apiKey.length < 10) {
    return { success: false, profile: null, provider: 'apify', error: 'APIFY_API_KEY not set' };
  }

  // Clean URL: strip query params, hash fragments, normalize
  let url = linkedinUrl.trim();
  const qm = url.indexOf('?'); if (qm !== -1) url = url.substring(0, qm);
  const hh = url.indexOf('#'); if (hh !== -1) url = url.substring(0, hh);
  url = url.replace(/\/+$/, '');
  if (url.startsWith('http://')) url = url.replace('http://', 'https://');
  url = url.replace('://m.linkedin.com', '://www.linkedin.com');
  if (!url.startsWith('http')) url = 'https://' + url;
  if (!url.endsWith('/')) url += '/';

  console.log('[Apify] Starting scrape:', url);

  try {
    // 1. Start actor run
    const startResp = await fetch(
      `https://api.apify.com/v2/acts/${ACTOR_ID}/runs?token=${apiKey}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profileUrls: [url] }) }
    );

    if (!startResp.ok) {
      const err = await startResp.text();
      return { success: false, profile: null, provider: 'apify', error: `API ${startResp.status}: ${err.substring(0, 200)}` };
    }

    const startData = await startResp.json();
    const runId = startData.data?.id;
    const datasetId = startData.data?.defaultDatasetId;
    console.log('[Apify] Run started:', runId);

    if (!runId) return { success: false, profile: null, provider: 'apify', error: 'No run ID', rawResponse: startData };

    // 2. Poll until done
    for (let i = 0; i < MAX_POLLS; i++) {
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS));
      const pollResp = await fetch(`https://api.apify.com/v2/actor-runs/${runId}?token=${apiKey}`);
      const pollData = await pollResp.json();
      const status = pollData.data?.status;
      if (status === 'SUCCEEDED') { console.log(`[Apify] Run succeeded (${(i + 1) * 3}s)`); break; }
      if (status === 'FAILED' || status === 'ABORTED' || status === 'TIMED-OUT') {
        return { success: false, profile: null, provider: 'apify', error: `Run ${status}` };
      }
      if (i === MAX_POLLS - 1) return { success: false, profile: null, provider: 'apify', error: 'Polling timeout' };
    }

    // 3. Fetch dataset
    const dsResp = await fetch(`https://api.apify.com/v2/datasets/${datasetId}/items?token=${apiKey}&limit=1`);
    const items = await dsResp.json();
    if (!Array.isArray(items) || items.length === 0) return { success: false, profile: null, provider: 'apify', error: 'Empty dataset' };

    const raw = items[0];
    const rawKeys = Object.keys(raw);
    console.log('[Apify] Raw keys:', rawKeys.length, rawKeys.slice(0, 15).join(', '), '...');

    if (raw.error) {
      console.error('[Apify] Actor error:', raw.error);
      return { success: false, profile: null, provider: 'apify', error: String(raw.error), rawKeys };
    }

    const profile = normalizeApifyProfile(raw);
    return { success: true, profile, provider: 'apify', rawResponse: raw, rawKeys };

  } catch (error: any) {
    console.error('[Apify] Error:', error.message);
    return { success: false, profile: null, provider: 'apify', error: error.message };
  }
}

function normalizeApifyProfile(raw: any): LinkedInProfile {
  // ── Identity ──
  const fullName = raw.fullName || raw.name || null;
  const firstName = raw.firstName || fullName?.split(' ')[0] || null;
  const lastName = raw.lastName || (fullName ? fullName.split(' ').slice(1).join(' ') : null);
  const headline = raw.headline || null;

  // ── Experience ──
  const rawExps: any[] = Array.isArray(raw.experiences) ? raw.experiences : [];
  const experience = rawExps.slice(0, 10).map((e: any) => {
    const isCurrent = !!(e.jobStillWorking || e.isCurrent || e.isCurrentJob || e.currentJob || (!e.jobEndedOn && !e.endDate && !e.dateTo));
    return {
      title: e.title || e.jobTitle || e.role || 'Unknown',
      company: e.companyName || e.company || 'Unknown',
      duration: e.jobStartedOn ? `${e.jobStartedOn}${e.jobEndedOn ? ' – ' + e.jobEndedOn : ' – Present'}` : '',
      description: e.jobDescription || e.description || undefined,
      _isCurrent: isCurrent,
    };
  });

  const currentRoles = experience.filter(e => e._isCurrent);
  console.log(`[Apify] current_roles count: ${currentRoles.length}`);

  // ── Title / Company ──
  const currentTitle = raw.jobTitle || (currentRoles.length > 0 ? currentRoles[0].title : null) || (experience.length > 0 ? experience[0].title : null);
  const currentCompany = raw.companyName || (currentRoles.length > 0 ? currentRoles[0].company : null) || (experience.length > 0 ? experience[0].company : null);

  // ── role_display: headline first (richest), then join current roles, then title+company ──
  let roleDisplay: string | null = null;
  if (headline && headline.length > 10) {
    roleDisplay = headline;
  } else if (currentRoles.length > 0) {
    roleDisplay = currentRoles.slice(0, 2).map(r => `${r.title} — ${r.company}`).join('; ');
  } else if (currentTitle) {
    roleDisplay = currentCompany ? `${currentTitle} at ${currentCompany}` : currentTitle;
  } else if (currentCompany) {
    roleDisplay = currentCompany;
  }
  console.log(`[Apify] role_display: "${roleDisplay}"`);

  // ── Location ──
  const location = raw.jobLocation || raw.addressWithCountry || raw.addressWithoutCountry || raw.location || raw.city || null;

  // ── Bio: pick longest useful text ──
  const bioFields = [raw.about, raw.summary, raw.description, headline].filter(Boolean) as string[];
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.length > 100 && !['linkedinUrl', 'linkedinPublicUrl', 'profilePic', 'profilePicHighQuality', 'backgroundPic', 'urn', 'companyLinkedin'].includes(k)) {
      bioFields.push(v);
    }
  }
  const bestBio = bioFields.sort((a, b) => b.length - a.length)[0] || null;
  console.log(`[Apify] best_bio length: ${bestBio?.length || 0}`);

  // ── Education: title=school, subtitle=degree+field ──
  const rawEdus: any[] = Array.isArray(raw.educations) ? raw.educations : [];
  const education = rawEdus.slice(0, 5).map((e: any) => {
    const school = e.title || e.schoolName || e.school || e.institutionName || e.name || 'Unknown';
    // subtitle often contains "MBA" or "BA , Pre-Medicine/Pre-Medical Studies"
    let degree: string | undefined;
    let field: string | undefined;
    if (e.subtitle) {
      const parts = e.subtitle.split(/\s*,\s*/);
      degree = parts[0]?.trim() || undefined;
      field = parts.slice(1).join(', ').trim() || undefined;
    }
    if (!degree) degree = e.degreeName || e.degree || undefined;
    if (!field) field = e.fieldOfStudy || e.field || undefined;
    return { school, degree, field };
  });
  const educationSummary = education.length > 0
    ? education.map(e => [e.degree, e.field, `at ${e.school}`].filter(Boolean).join(' ')).join('; ')
    : null;
  console.log(`[Apify] education count: ${education.length}, summary: "${educationSummary?.substring(0, 100)}"`);

  // ── Skills ──
  const skills = (Array.isArray(raw.skills) ? raw.skills : []).slice(0, 15).map((s: any) => s.title || s.name || s).filter(Boolean);

  // ── Languages ──
  const languages = (Array.isArray(raw.languages) ? raw.languages : []).map((l: any) => typeof l === 'string' ? l : l.title || l.name || l.language || '').filter(Boolean);

  // ── Organizations ──
  const rawOrgs: any[] = Array.isArray(raw.organizations) ? raw.organizations : [];
  const organizations = rawOrgs.map((o: any) => ({
    name: o.title || o.name || o.organization || '',
    role: o.role || o.membershipType || null,
    description: o.description || null,
  })).filter(o => o.name);
  console.log(`[Apify] organizations count: ${organizations.length}`);

  // ── Publications ──
  const rawPubs: any[] = Array.isArray(raw.publications) ? raw.publications : [];
  const publications = rawPubs.map((p: any) => ({
    title: p.title || '',
    publisher: p.subtitle || p.publisher || p.journal || '',
    url: p.url || '',
  })).filter(p => p.title);
  console.log(`[Apify] publications count: ${publications.length}`);

  // ── People also viewed ──
  const pav = (Array.isArray(raw.peopleAlsoViewed) ? raw.peopleAlsoViewed : []).slice(0, 5).map((p: any) => ({
    name: `${p.first_name || ''} ${p.last_name || ''}`.trim(), company: p.headline || '', profile_url: '',
  }));

  const profile: LinkedInProfile = {
    raw,
    name: fullName,
    first_name: firstName,
    last_name: lastName,
    headline,
    current_company: currentCompany,
    current_company_url: raw.companyLinkedin || null,
    current_title: currentTitle,
    role_display: roleDisplay,
    location,
    about: bestBio,
    experience: experience.map(({ _isCurrent, ...rest }) => rest),
    education,
    education_summary: educationSummary,
    skills,
    languages,
    organizations,
    profile_url: raw.linkedinUrl || raw.linkedinPublicUrl || '',
    avatar_url: raw.profilePicHighQuality || raw.profilePic || null,
    followers: raw.followers || null,
    connections: raw.connections || null,
    people_also_viewed: pav,
  };

  return profile;
}

/** Strong profile = sufficient data for high-quality research */
export function isStrongProfile(profile: LinkedInProfile | null): boolean {
  if (!profile) return false;
  if (!profile.name) return false;
  if (!profile.role_display) return false;
  if (!profile.current_company) return false;
  if (!profile.about || profile.about.length < 250) return false;
  const hasCurrentRoles = profile.experience?.some((e: any) => e._isCurrent) || false;
  const hasEnoughExp = (profile.experience?.length || 0) >= 3;
  if (!hasCurrentRoles && !hasEnoughExp) return false;
  return true;
}
