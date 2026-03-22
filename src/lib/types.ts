export type ContactCategory = 'investor_health' | 'investor_consumer' | 'sales_pt' | 'partnership' | 'research' | 'advisor' | 'other';

export type ContactStatus = 'not_contacted' | 'reached_out' | 'responded' | 'meeting_scheduled' | 'no_response';

export type DocAttachment = 'deck' | 'one_pager' | 'both' | null;

export type DraftStatus = 'pending' | 'generating' | 'ready' | 'failed';

export interface TalkingPoint {
  title: string;
  text: string;
  source: 'hubspot' | 'gmail' | 'web' | 'linkedin';
  type: 'fact' | 'angle';
  checked: boolean;
}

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
  draft_status: DraftStatus;
  talking_points: string | null;
  doc_attached: DocAttachment;
  hubspot_id: string | null;
  notes: string | null;
  professional_role: string | null;
  lubu_relationship: string | null;
  fundraising_status: string | null;
  sales_status: string | null;
  created_at: string;
  updated_at: string;
}

export interface Settings {
  research_model: string;
  writing_model: string;
  deck_url: string;
  one_pager_url: string;
  [key: string]: string; // blurb_* and template_instructions_* fields
}

export interface TokenUsage {
  input_tokens: number;
  output_tokens: number;
  model: string;
  estimated_cost: number;
}

export interface ResearchResult {
  person_name: string;
  current_role: string;
  company: string;
  location: string | null;
  linkedin_url: string | null;
  email_found: string | null;
  confidence: 'high' | 'medium' | 'low';
  executive_summary: string;
  about?: string;
  why_relevant?: string;
  talking_points: { title: string; text: string; source: string }[];
  suggested_category: ContactCategory;
  sources_used: { hubspot: boolean; gmail: boolean; web: boolean };
  detailed_research: string;
}
