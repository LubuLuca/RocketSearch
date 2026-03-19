import { NextRequest, NextResponse } from 'next/server';
import { scrapeLinkedInProfileApify, isStrongProfile } from '@/lib/linkedin-provider-apify';
import { scrapeLinkedInProfile } from '@/lib/linkedin-provider';
import { scrapeLinkedInUnified } from '@/lib/linkedin-unified';
import type { LinkedInProfile } from '@/lib/linkedin-provider';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get('url');
  const mode = searchParams.get('mode') || 'unified';

  if (!url) return NextResponse.json({ error: 'Missing ?url= parameter' }, { status: 400 });

  try {
    if (mode === 'apify') {
      const result = await scrapeLinkedInProfileApify(url);
      return NextResponse.json({ provider: 'apify', success: result.success, error: result.error || null, raw_keys: result.rawKeys, normalized: result.profile ? profileSummary(result.profile) : null });
    }
    if (mode === 'brightdata') {
      const result = await scrapeLinkedInProfile(url);
      return NextResponse.json({ provider: 'brightdata', success: result.success, error: result.error || null, normalized: result.profile ? profileSummary(result.profile) : null });
    }
    // Unified
    const result = await scrapeLinkedInUnified(url);
    return NextResponse.json({ winner: result.provider, success: result.success, error: result.error || null, profile: result.profile ? profileSummary(result.profile) : null });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

function profileSummary(p: LinkedInProfile) {
  return {
    full_name: p.name, headline: p.headline, current_title: p.current_title, current_company: p.current_company,
    role_display: p.role_display, location: p.location,
    best_bio_length: p.about?.length || 0, best_bio_preview: p.about?.substring(0, 150) || null,
    experience_count: p.experience?.length || 0, education_count: p.education?.length || 0,
    education_summary: p.education_summary, skills_count: p.skills?.length || 0,
    organizations_count: p.organizations?.length || 0, languages: p.languages,
    followers: p.followers, connections: p.connections, is_strong: isStrongProfile(p),
  };
}
