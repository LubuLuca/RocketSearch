/**
 * Unified LinkedIn provider — tries Apify first, falls back to Bright Data.
 */

import type { LinkedInProfile } from './linkedin-provider';
import { scrapeLinkedInProfile } from './linkedin-provider';
import { scrapeLinkedInProfileApify, isStrongProfile } from './linkedin-provider-apify';

export interface UnifiedScrapeResult {
  success: boolean;
  profile: LinkedInProfile | null;
  provider: 'apify' | 'brightdata' | 'google_fallback' | 'none';
  error?: string;
}

export async function scrapeLinkedInUnified(linkedinUrl: string): Promise<UnifiedScrapeResult> {
  console.log('[Unified] Starting LinkedIn scrape:', linkedinUrl);

  // Try Apify first
  try {
    const apify = await scrapeLinkedInProfileApify(linkedinUrl);
    if (apify.success && isStrongProfile(apify.profile)) {
      logProfileSummary('apify', apify.profile!);
      return { success: true, profile: apify.profile, provider: 'apify' };
    }
    console.log(`[Unified] Apify ${apify.success ? 'weak profile' : 'failed'}: ${apify.error || 'insufficient data'}`);
  } catch (e: any) {
    console.log(`[Unified] Apify error: ${e.message}`);
  }

  // Fallback to Bright Data
  try {
    const bd = await scrapeLinkedInProfile(linkedinUrl);
    if (bd.success && bd.profile) {
      logProfileSummary('brightdata', bd.profile);
      return { success: true, profile: bd.profile, provider: 'brightdata' };
    }
    console.log(`[Unified] Bright Data failed: ${bd.error || 'no data'}`);
  } catch (e: any) {
    console.log(`[Unified] Bright Data error: ${e.message}`);
  }

  return { success: false, profile: null, provider: 'none', error: 'Both providers failed' };
}

function logProfileSummary(provider: string, p: LinkedInProfile) {
  console.log(`[LinkedIn] Provider selected: ${provider}`);
  console.log(`[LinkedIn] role_display: ${p.role_display}`);
  console.log(`[LinkedIn] bio: ${p.about?.length || 0} chars`);
  console.log(`[LinkedIn] experience: ${p.experience?.length || 0}`);
  console.log(`[LinkedIn] education: ${p.education?.length || 0}`);
  console.log(`[LinkedIn] organizations: ${p.organizations?.length || 0}`);
}
