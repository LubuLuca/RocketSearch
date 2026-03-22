"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import type { ResearchResult, ContactCategory, Settings, TalkingPoint } from "@/lib/types";

// ─── Constants ───────────────────────────────────────────
const CATS: { value: ContactCategory; label: string; short: string; color: string }[] = [
  { value: "investor_health", label: "Investor (Health)", short: "Inv\u00B7Health", color: "#AF52DE" },
  { value: "investor_consumer", label: "Investor (Consumer)", short: "Inv\u00B7Cons", color: "#7C3AED" },
  { value: "sales_pt", label: "Sales (PT)", short: "Sales", color: "#007AFF" },
  { value: "partnership", label: "Partnership", short: "Partner", color: "#5AC8FA" },
  { value: "research", label: "Research", short: "Research", color: "#5856D6" },
  { value: "advisor", label: "Advisor", short: "Advisor", color: "#FF9500" },
  { value: "other", label: "Other", short: "Other", color: "#8E8E93" },
];
const CM = Object.fromEntries(CATS.map(c => [c.value, c]));

const PROFESSIONAL_ROLES = [
  'Investor - VC', 'Investor - Angel', 'Investor - PE', 'Investor - Family Office',
  'Founder', 'CEO', 'CTO', 'COO', 'VP', 'Director', 'Manager',
  'Physician', 'Physical Therapist', 'Researcher', 'Professor',
  'Athletic Trainer', 'Coach', 'Consultant', 'Advisor', 'BD / Sales', 'Other',
];
const LUBU_RELATIONSHIPS = [
  'Investor', 'Customer', 'Partner', 'Advisor', 'Research Collaborator',
  'Distribution Partner', 'Referral', 'Mentor', 'Board Member', 'Other',
];
const FUNDRAISING_STATUSES = [
  { value: 'Not Started', color: '#8E8E93' },
  { value: 'In Conversation', color: '#F5A623' },
  { value: 'Meeting Held', color: '#F5A623' },
  { value: 'In Diligence', color: '#34C759' },
  { value: 'Committed', color: '#34C759' },
  { value: 'Pass', color: '#FF3B30' },
];
const SALES_STATUSES = [
  { value: 'Lead', color: '#8E8E93' },
  { value: 'Contacted', color: '#F5A623' },
  { value: 'Demo Scheduled', color: '#F5A623' },
  { value: 'In Trial', color: '#5AC8FA' },
  { value: 'Negotiating', color: '#F5A623' },
  { value: 'Signed', color: '#34C759' },
  { value: 'Not Interested', color: '#FF3B30' },
  { value: 'Churned', color: '#FF3B30' },
];

// ─── Helpers ─────────────────────────────────────────────
function md(t: string) {
  const trimmed = t.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('```')) {
    return '<span style="color:#AEAEB2">Research parsing failed. Raw output saved for debugging.</span>';
  }
  // Process bold first (**text**), then italic (*text*) — use [^*] to avoid conflicts
  return t
    .replace(/\*\*([^*]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+?)\*/g, '<em style="color:#6E6E73">$1</em>');
}

/** Truncate rendered HTML to ~charLimit visible chars, closing any open tags */
function mdTruncate(t: string, charLimit: number): string {
  const rendered = md(t);
  // Strip tags to measure visible text length
  const plain = rendered.replace(/<[^>]*>/g, '');
  if (plain.length <= charLimit) return rendered;
  // Truncate the source text, then render
  const truncSrc = t.slice(0, charLimit);
  // Find last complete word
  const lastSpace = truncSrc.lastIndexOf(' ');
  const clean = lastSpace > charLimit * 0.5 ? truncSrc.slice(0, lastSpace) : truncSrc;
  // Remove any unclosed markdown markers
  const balanced = clean.replace(/\*+$/, '');
  return md(balanced) + '\u2026';
}

/** Build subtitle avoiding role+company duplication */
function buildSubtitle(role?: string | null, company?: string | null): string {
  const r = role || '';
  const c = company || '';
  if (r && c && r.toLowerCase().includes(c.toLowerCase())) return r;
  if (r && c) return `${r} \u2014 ${c}`;
  return r || c;
}

// ─── Sub-components ──────────────────────────────────────
function MultiChips({ values, options, onChange }: { values: string[]; options: string[]; onChange: (v: string[]) => void }) {
  const [open, setOpen] = useState(false);
  const available = options.filter(o => !values.includes(o));
  return (
    <div className="flex items-center flex-wrap gap-1 relative">
      {values.map(v => (
        <span key={v} className="inline-flex items-center gap-1 rounded-full px-2" style={{ height: 24, fontSize: 11, background: '#F0F4FF', color: '#3B5998', border: '1px solid #D6E2FF' }}>
          {v}
          <button onClick={() => onChange(values.filter(x => x !== v))} className="hover:text-[#FF3B30] ml-0.5" style={{ fontSize: 13, lineHeight: 1 }}>&times;</button>
        </span>
      ))}
      {available.length > 0 && (
        <div className="relative">
          <button onClick={() => setOpen(!open)} className="w-5 h-5 flex items-center justify-center rounded-full text-[13px] font-bold" style={{ background: '#F0F4FF', color: '#3B5998', border: '1px solid #D6E2FF' }}>+</button>
          {open && (
            <div className="absolute top-7 left-0 z-50 rounded-lg shadow-lg overflow-auto" style={{ width: 200, maxHeight: 200, background: '#fff', border: '1px solid #E5E5EA' }}>
              {available.map(o => (
                <button key={o} onClick={() => { onChange([...values, o]); setOpen(false); }} className="w-full text-left px-3 text-[13px] hover:bg-[#F0F4FF] transition-colors" style={{ height: 32, color: '#1D1D1F' }}>{o}</button>
              ))}
            </div>
          )}
        </div>
      )}
      {open && <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />}
    </div>
  );
}

function ActionBtn({ label, onClick, variant = 'secondary' }: { label: string; onClick: (e: React.MouseEvent) => void; variant?: 'primary' | 'secondary' | 'success' | 'ghost' }) {
  const styles = {
    primary: { background: '#007AFF', color: '#fff', border: 'none' },
    secondary: { background: '#fff', color: '#6E6E73', border: '1px solid #E5E5EA' },
    success: { background: '#34C759', color: '#fff', border: '1px solid #34C759' },
    ghost: { background: 'none', color: '#86868B', border: 'none' },
  };
  return <button onClick={onClick} className="h-[32px] px-3 rounded-lg text-[12px] font-medium transition-all" style={styles[variant]}>{label}</button>;
}

function MarkSentBtn({ contactId, researchId, channel, already, onSent }: { contactId: number | null; researchId: number; channel: "linkedin" | "email"; already?: boolean; onSent?: () => void }) {
  const [sent, setSent] = useState(!!already);
  if (!contactId) return null;
  return <button onClick={async () => {
    if (sent) return;
    const now = new Date().toISOString();
    const d: any = { id: contactId, status: "reached_out" };
    if (channel === "linkedin") { d.linkedin_sent = true; d.linkedin_sent_at = now; } else { d.email_sent = true; d.email_sent_at = now; }
    fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
    const rhField = channel === "linkedin" ? "li_sent" : "em_sent";
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: researchId, [rhField]: 1 }) });
    setSent(true); onSent?.();
    toast.success(`${channel === "linkedin" ? "LinkedIn" : "Email"} marked sent`);
  }} className="h-[32px] px-3 rounded-lg text-[12px] font-medium transition-all flex items-center gap-1" style={sent ? { background: '#34C759', color: '#fff', border: '1px solid #34C759' } : { background: '#fff', color: '#34C759', border: '1px solid rgba(52,199,89,0.3)' }}>{sent && <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>}{sent ? 'Sent' : 'Mark sent'}</button>;
}

function RegenBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={onClick} className="w-6 h-6 flex items-center justify-center rounded-full absolute top-2 right-2 hover:bg-[#F0F0F0] transition-colors" style={{ background: '#F5F5F7', color: '#AEAEB2' }} title="Regenerate"><svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg></button>;
}

function AddCustomPointInput({ onAdd }: { onAdd: (text: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  if (!open) return <button onClick={() => setOpen(true)} className="text-[12px] hover:underline" style={{ color: '#007AFF', marginTop: 4, marginBottom: 10, display: 'block' }}>+ Add custom point</button>;
  return <div className="flex items-center gap-1.5" style={{ marginTop: 4, marginBottom: 10 }}>
    <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { onAdd(text); setText(''); setOpen(false); } if (e.key === 'Escape') { setOpen(false); setText(''); } }} placeholder="Type custom angle..." autoFocus className="flex-1 h-7 rounded px-2 text-[13px] bg-[#F5F5F7] border-0 outline-none" style={{ color: '#1D1D1F' }} />
    <button onClick={() => { if (text.trim()) { onAdd(text); setText(''); setOpen(false); } else { setOpen(false); } }} className="text-[12px] font-medium" style={{ color: '#007AFF' }}>{text.trim() ? 'Add' : 'Cancel'}</button>
  </div>;
}

function MessageSpinner() {
  return <div className="flex flex-col items-center justify-center py-6" style={{ minHeight: 100 }}>
    <div style={{ width: 16, height: 16, border: '2px solid #E5E5E5', borderTopColor: '#3B82F6', borderRadius: '50%', animation: 'msg-spin 0.8s linear infinite' }} />
    <span className="text-[12px] mt-2" style={{ color: '#86868B' }}>Generating...</span>
    <style>{`@keyframes msg-spin { to { transform: rotate(360deg); } }`}</style>
  </div>;
}

function SubjectSkeleton() {
  return <div style={{ background: '#F2F2F4', borderRadius: 6, padding: '8px 14px', marginBottom: 8, height: 36 }}>
    <div style={{ width: '60%', height: 14, borderRadius: 4, background: 'linear-gradient(90deg, #E5E5EA 25%, #F0F0F0 50%, #E5E5EA 75%)', backgroundSize: '200% 100%', animation: 'shimmer 1.5s ease-in-out infinite' }} />
  </div>;
}

function SrcBadges({ sd }: { sd: any }) {
  const liGoogleFallback = sd?.linkedin?.provider === 'google_fallback';
  return <div className="flex gap-1.5">{[{ k: 'HS', s: sd?.hubspot?.searched, f: sd?.hubspot?.found, c: '#AF52DE' }, { k: 'GM', s: sd?.gmail?.searched, f: sd?.gmail?.found, c: '#FF3B30' }, { k: 'LI', s: sd?.linkedin?.searched, f: sd?.linkedin?.found, c: liGoogleFallback ? '#F5A623' : '#0A66C2' }, { k: 'Web', s: sd?.web?.searched ?? true, f: sd?.web?.found ?? true, c: '#34C759' }].map(x => <span key={x.k} title={x.k === 'LI' && liGoogleFallback ? 'Profile recovered from Google (LinkedIn scraping failed)' : undefined} className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: x.s === false ? '#F0F0F0' : x.f ? x.c + '18' : '#F0F0F0', color: x.s === false ? '#D1D1D6' : x.f ? x.c : '#AEAEB2' }}>{x.k} {x.s === false ? '\u2014' : x.f ? (x.k === 'LI' && liGoogleFallback ? '~' : '\u2713') : '\u2717'}</span>)}</div>;
}

function LogBlock({ log }: { log: { elapsed: number; message: string }[] }) {
  const [c, setC] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const MAX_VISIBLE = 20;
  const hasMore = log.length > MAX_VISIBLE;
  const visible = showAll ? log : log.slice(-MAX_VISIBLE);
  return <div className="relative rounded-lg p-3 max-h-[180px] overflow-y-auto" style={{ background: '#F5F5F7', fontFamily: '"SF Mono", "JetBrains Mono", ui-monospace, monospace', fontSize: 11, lineHeight: '19px', color: '#6E6E73' }}>
    <button onClick={() => { navigator.clipboard.writeText(log.map(l => `[${Math.floor(l.elapsed / 60)}:${Math.floor(l.elapsed % 60).toString().padStart(2, '0')}] ${l.message}`).join('\n')); setC(true); setTimeout(() => setC(false), 2000); }} className="absolute top-2 right-2 w-6 h-6 flex items-center justify-center rounded-md" style={{ background: c ? 'rgba(52,199,89,0.1)' : 'rgba(0,0,0,0.04)', color: c ? '#34C759' : '#AEAEB2' }}>{c ? <span className="text-[9px]">{'\u2713'}</span> : <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>}</button>
    {hasMore && !showAll && <button onClick={() => setShowAll(true)} className="mb-1 hover:underline" style={{ color: '#007AFF', fontSize: 10 }}>Show full log ({log.length} entries)</button>}
    {visible.map((l, i) => <div key={i} className="pr-8"><span style={{ color: '#AEAEB2' }}>[{Math.floor(l.elapsed / 60)}:{Math.floor(l.elapsed % 60).toString().padStart(2, '0')}]</span> {l.message}</div>)}
  </div>;
}

// ─── Types ───────────────────────────────────────────────
export interface RowData {
  id: number;
  person_name: string;
  company: string | null;
  input_data: string;
  research_result: string | null;
  status: string;
  is_expanded: number;
  error_message: string | null;
  created_at: string;
  contact_id: number | null;
  research_model: string | null;
  research_cost: number;
  tokens_in: number;
  tokens_out: number;
  _research?: ResearchResult;
  _tps?: TalkingPoint[];
  _customPoints?: { text: string; checked: boolean }[];
  _log?: { elapsed: number; message: string }[];
  _usage?: any;
  _drafts?: { linkedin_message: string; email_subject: string; email_body: string };
  _draftUsage?: any;
  _generating?: boolean;
  _category?: string;
  _warmIntro?: boolean;
  _introducer?: string;
  _attachDeck?: boolean;
  _attachPager?: boolean;
  _additionalInstructions?: string;
  _professionalRole?: string[];
  _lubuRelationship?: string[];
  _fundraisingStatus?: string | null;
  _salesStatus?: string | null;
  _liSent?: boolean;
  _emSent?: boolean;
  _quality?: string;
  _liProfile?: any;
  [k: string]: any;
}

interface ContactModalProps {
  row: RowData;
  settings: Settings | null;
  onClose: () => void;
  onProcess: (id: number) => void;
  onSaveForLater: (id: number) => void;
  onDismiss: (id: number) => void;
  onDelete: (id: number) => void;
  onToggleTP: (id: number, i: number) => void;
  onSetConf: (id: number, k: string, v: any) => void;
  onAddCustomPoint: (id: number, text: string) => void;
  onRemoveCustomPoint: (id: number, i: number) => void;
  onToggleCustomPoint: (id: number, i: number) => void;
  onSetCrmProp: (id: number, field: string, value: any) => void;
  onRegenerate: (id: number) => void;
  onRevise: (id: number, instructions: string) => void;
  onMarkLiSent: (id: number) => void;
  onMarkEmSent: (id: number) => void;
}

// ─── Modal ───────────────────────────────────────────────
export default function ContactModal({
  row, settings, onClose, onProcess, onSaveForLater, onDismiss, onDelete,
  onToggleTP, onSetConf, onAddCustomPoint, onRemoveCustomPoint, onToggleCustomPoint,
  onSetCrmProp, onRegenerate, onRevise, onMarkLiSent, onMarkEmSent,
}: ContactModalProps) {
  const r = row._research;
  const tps = row._tps || [];
  const cat = row._category || r?.suggested_category || 'other';
  const co = CM[cat];
  const hasDrafts = !!row._drafts;
  const [liTab, setLiTab] = useState<'draft' | 'stats'>('draft');
  const [aboutOpen, setAboutOpen] = useState(false);
  const [whyOpen, setWhyOpen] = useState(false);
  const [revisionText, setRevisionText] = useState('');
  const [revisionBusy, setRevisionBusy] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  // Escape to close
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      // Cmd+Enter to process/update
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        if (!hasDrafts && !row._generating && r && (row.status === 'completed' || row.status === 'saved_for_later')) {
          onProcess(row.id);
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [onClose, row.id, row.status, hasDrafts, row._generating, r]);

  // Prevent body scroll while modal open
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  // Use new split fields if available
  const hasNewFields = !!(r as any)?.about;
  const summaryBody = hasNewFields ? (r as any).about : r ? splitSummaryBody(r.executive_summary) : '';
  const summaryAngle = hasNewFields ? ((r as any).why_relevant || null) : r ? splitSummaryAngle(r.executive_summary) : null;

  const isPreDraft = (row.status === 'completed' || row.status === 'saved_for_later') && !hasDrafts && !row._generating;
  const isPostDraft = hasDrafts || row._generating;

  return (
    <div
      className="fixed inset-0 z-[999] flex items-center justify-center modal-overlay"
      style={{ background: 'rgba(0,0,0,0.5)' }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={modalRef}
        className="modal-container relative flex flex-col"
        style={{
          width: '95%',
          maxWidth: 1000,
          maxHeight: 'calc(100vh - 80px)',
          background: '#fff',
          borderRadius: 12,
          boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
          overflow: 'hidden',
        }}
      >
        {/* ── STICKY HEADER ── */}
        <div className="flex items-start justify-between px-6 py-4 shrink-0" style={{ borderBottom: '1px solid #E5E7EB', background: '#fff' }}>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span style={{ fontSize: 22, fontWeight: 700, color: '#111827', letterSpacing: '-0.01em', fontFamily: '"DM Sans", sans-serif' }}>
                {r?.person_name || row.person_name || '...'}
              </span>
              {r?.linkedin_url && (
                <a href={r.linkedin_url} target="_blank" rel="noopener noreferrer" className="text-[13px] hover:underline" style={{ color: '#007AFF' }}>
                  LinkedIn &#x2197;
                </a>
              )}
              {r?.email_found && (
                <span className="text-[13px]" style={{ color: '#007AFF' }}>{r.email_found}</span>
              )}
            </div>
            {(r?.current_role || r?.company) && (() => {
              const sub = buildSubtitle(r.current_role, r.company);
              const display = sub.length > 120 ? sub.substring(0, 117) + '...' : sub;
              return (
                <div className="text-[14px] truncate" style={{ color: '#374151', marginTop: 2, maxWidth: '100%' }} title={sub}>
                  {display}
                </div>
              );
            })()}
            {r?.location && (
              <div className="text-[13px]" style={{ color: '#6B7280' }}>{r.location}</div>
            )}
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 flex items-center justify-center rounded-lg shrink-0 ml-4 hover:bg-[#F3F4F6] transition-colors"
            style={{ color: '#9CA3AF' }}
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        {/* ── SCROLLABLE BODY ── */}
        <div className="flex-1 overflow-y-auto px-6 py-5">

          {/* Researching state */}
          {row.status === 'researching' && (
            <div>
              <div className="space-y-2 mb-4">
                <Skeleton className="h-5 w-72 rounded-lg skeleton-shimmer" />
                <Skeleton className="h-4 w-full rounded-lg skeleton-shimmer" />
                <Skeleton className="h-4 w-3/4 rounded-lg skeleton-shimmer" />
              </div>
              {(row._log || []).length > 0 && <LogBlock log={row._log || []} />}
            </div>
          )}

          {/* Failed state */}
          {row.status === 'failed' && (
            <div className="py-3 text-[13px]" style={{ color: '#FF3B30' }}>
              {row.error_message || 'Failed'}
              <button onClick={() => onDismiss(row.id)} className="ml-2 text-[12px] hover:underline" style={{ color: '#86868B' }}>Dismiss</button>
            </div>
          )}

          {/* Research done — STATE A or STATE B */}
          {r && row.status !== 'researching' && row.status !== 'failed' && (
            <div>
              {/* ── CRM PROPERTIES ── */}
              {row.contact_id && (
                <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: '8px 12px', marginBottom: 20, padding: '12px 16px', background: '#F9FAFB', borderRadius: 10, border: '1px solid #E5E7EB' }}>
                  <div>
                    <div className="text-[12px] font-medium" style={{ color: '#6B7280', marginBottom: 4 }}>Professional Role</div>
                    <MultiChips values={row._professionalRole || []} options={PROFESSIONAL_ROLES} onChange={v => onSetCrmProp(row.id, 'professionalRole', v)} />
                  </div>
                  <div>
                    <div className="text-[12px] font-medium" style={{ color: '#6B7280', marginBottom: 4 }}>LUBU Relationship</div>
                    <MultiChips values={row._lubuRelationship || []} options={LUBU_RELATIONSHIPS} onChange={v => onSetCrmProp(row.id, 'lubuRelationship', v)} />
                  </div>
                  <div>
                    <div className="text-[12px] font-medium" style={{ color: '#6B7280', marginBottom: 4 }}>Fundraising</div>
                    <select value={row._fundraisingStatus || ''} onChange={e => onSetCrmProp(row.id, 'fundraisingStatus', e.target.value || null)} className="w-full h-[36px] rounded-lg px-2 text-[13px] outline-none bg-white border border-[#E5E7EB] text-[#111827]">
                      <option value="">{'\u2014'}</option>
                      {FUNDRAISING_STATUSES.map(s => <option key={s.value} value={s.value}>{s.value}</option>)}
                    </select>
                  </div>
                  <div>
                    <div className="text-[12px] font-medium" style={{ color: '#6B7280', marginBottom: 4 }}>Sales Status</div>
                    <select value={row._salesStatus || ''} onChange={e => onSetCrmProp(row.id, 'salesStatus', e.target.value || null)} className="w-full h-[36px] rounded-lg px-2 text-[13px] outline-none bg-white border border-[#E5E7EB] text-[#111827]">
                      <option value="">{'\u2014'}</option>
                      {SALES_STATUSES.map(s => <option key={s.value} value={s.value}>{s.value}</option>)}
                    </select>
                  </div>
                </div>
              )}

              {/* ══════════════════════════════════════════════════════════ */}
              {/* STATE A: Pre-draft — single column */}
              {/* ══════════════════════════════════════════════════════════ */}
              {isPreDraft && (
                <div>
                  {/* ABOUT card — not collapsible in State A */}
                  {summaryBody && (
                    <div className="rounded-[10px]" style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', padding: 16, marginBottom: 14 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: '#6B7280', marginBottom: 6 }}>About</div>
                      <p className="text-[13px] leading-[1.6]" style={{ color: '#111827' }} dangerouslySetInnerHTML={{ __html: md(summaryBody) }} />
                    </div>
                  )}

                  {/* WHY RELEVANT card */}
                  {summaryAngle && (
                    <div className="rounded-[10px]" style={{ background: '#F0F7FF', borderLeft: '3px solid #3B82F6', padding: 16, marginBottom: 14 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: '#3B82F6', marginBottom: 6 }}>Why relevant for LUBU</div>
                      <p className="text-[13px] leading-[1.6]" style={{ color: '#111827' }} dangerouslySetInnerHTML={{ __html: md(summaryAngle) }} />
                    </div>
                  )}

                  {/* KEY POINTS with checkboxes */}
                  {tps.length > 0 && (
                    <div style={{ marginBottom: 14 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: '#6B7280', marginBottom: 8 }}>Key Points</div>
                      {tps.map((tp, i) => (
                        <label key={i} className="flex items-start gap-2.5 cursor-pointer" style={{ marginBottom: 10 }}>
                          <input type="checkbox" checked={tp.checked} onChange={() => onToggleTP(row.id, i)} className="mt-[2px] w-[16px] h-[16px] rounded-sm accent-[#007AFF] shrink-0" />
                          <span className="text-[13px]" style={{ color: tp.checked ? '#111827' : '#9CA3AF', textDecoration: tp.checked ? 'none' : 'line-through' }}>
                            <span style={{ fontWeight: 600 }}>{tp.title}</span> {'\u2014'} {tp.text} <span className="text-[11px]" style={{ color: '#9CA3AF' }}>({tp.source})</span>
                          </span>
                        </label>
                      ))}
                    </div>
                  )}

                  {/* Custom points */}
                  {(row._customPoints || []).map((cp, i) => (
                    <label key={`cp-${i}`} className="flex items-start gap-2.5 cursor-pointer" style={{ marginBottom: 10 }}>
                      <input type="checkbox" checked={cp.checked} onChange={() => onToggleCustomPoint(row.id, i)} className="mt-[2px] w-[16px] h-[16px] rounded-sm accent-[#007AFF] shrink-0" />
                      <span className="text-[13px] flex-1" style={{ color: cp.checked ? '#111827' : '#9CA3AF', textDecoration: cp.checked ? 'none' : 'line-through' }}>
                        <span style={{ fontWeight: 600 }}>Custom</span> {'\u2014'} {cp.text} <span className="text-[11px]" style={{ color: '#9CA3AF' }}>(user)</span>
                      </span>
                      <button onClick={(e) => { e.preventDefault(); onRemoveCustomPoint(row.id, i); }} className="text-[10px] shrink-0 hover:underline" style={{ color: '#9CA3AF' }}>{'\u00D7'}</button>
                    </label>
                  ))}
                  <AddCustomPointInput onAdd={(text) => onAddCustomPoint(row.id, text)} />

                  {row._quality === 'partial' && <div className="px-3 py-2 rounded-lg text-[11px]" style={{ background: '#FEF3C7', color: '#D97706', marginBottom: 10 }}>Limited results. Add more details.</div>}
                  {row._quality === 'empty' && <div className="px-3 py-2 rounded-lg text-[11px]" style={{ background: '#FEE2E2', color: '#DC2626', marginBottom: 10 }}>Not enough info found.</div>}

                  {/* MESSAGE SETTINGS */}
                  <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #E5E7EB', background: '#fff', marginTop: 16 }}>
                    <div className="px-4 py-3" style={{ borderBottom: '1px solid #F3F4F6' }}>
                      <span className="text-[13px] font-semibold" style={{ color: '#111827' }}>Message Settings</span>
                    </div>
                    <div className="p-4">
                      <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: 10 }}>
                        <div className="flex items-center gap-1.5">
                          <Switch checked={row._warmIntro || false} onCheckedChange={v => onSetConf(row.id, 'warmIntro', v)} className="scale-[0.55]" />
                          <span className="text-[12px]" style={{ color: '#6B7280' }}>Warm</span>
                          {row._warmIntro && <input value={row._introducer || ''} onChange={e => onSetConf(row.id, 'introducer', e.target.value)} placeholder="by..." className="h-7 rounded px-2 text-[12px] bg-[#F5F5F7] border-0 outline-none" style={{ width: 100 }} />}
                        </div>
                        {[{ k: 'Deck', f: 'attachDeck', u: settings?.deck_url }, { k: '1-Pager', f: 'attachPager', u: settings?.one_pager_url }].map(d => (
                          <button key={d.k} onClick={() => d.u && onSetConf(row.id, d.f, !row[`_${d.f}`])} className="h-7 px-2.5 rounded-md text-[12px] font-medium" style={{ background: row[`_${d.f}`] ? '#007AFF12' : '#F0F0F0', color: row[`_${d.f}`] ? '#007AFF' : '#9CA3AF', opacity: d.u ? 1 : 0.35 }}>{d.k}</button>
                        ))}
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        <span className="text-[10px] font-medium" style={{ color: '#9CA3AF' }}>Additional guidance</span>
                        <textarea value={row._additionalInstructions || ''} onChange={e => onSetConf(row.id, 'additionalInstructions', e.target.value)} placeholder="e.g. write in Italian, keep it short, mention UCLA research..." rows={1} className="w-full mt-1 rounded-lg px-3 py-1.5 text-[12px] outline-none resize-none bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] text-[#111827]" style={{ minHeight: 28 }} />
                      </div>
                      <div className="flex items-center gap-2">
                        {row._quality !== 'empty' && (
                          <button onClick={() => onProcess(row.id)} className="h-[40px] px-6 rounded-[10px] text-[14px] font-semibold text-white" style={{ background: '#007AFF', maxWidth: 260 }}>
                            Process & Generate
                          </button>
                        )}
                        {row._quality !== 'empty' && (
                          <button onClick={() => { onSaveForLater(row.id); onClose(); }} className="h-[40px] px-4 rounded-[10px] text-[13px] font-medium" style={{ border: '1px solid #E5E7EB', color: '#374151' }}>Later</button>
                        )}
                        <button onClick={() => onDismiss(row.id)} className="h-[40px] px-3 text-[13px] font-medium" style={{ color: '#EF4444', background: 'none', border: 'none' }}>Dismiss</button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ══════════════════════════════════════════════════════════ */}
              {/* STATE B: Post-draft — two columns */}
              {/* ══════════════════════════════════════════════════════════ */}
              {isPostDraft && (
                <div>
                  <div className="grid grid-cols-1 lg:grid-cols-[45%_1px_1fr]" style={{ gap: 0 }}>

                    {/* ═ LEFT COLUMN ═ */}
                    <div style={{ paddingRight: 24 }}>

                      {/* ABOUT — collapsible */}
                      <div className="rounded-[10px]" style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', padding: 16, marginBottom: 12 }}>
                        <button onClick={() => setAboutOpen(!aboutOpen)} className="w-full flex items-center justify-between">
                          <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: '#6B7280' }}>About</span>
                          <svg className="w-3.5 h-3.5 transition-transform duration-200" style={{ color: '#9CA3AF', transform: aboutOpen ? 'rotate(180deg)' : 'rotate(0deg)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                        </button>
                        <div style={{ overflow: 'hidden', transition: 'max-height 200ms ease-out', maxHeight: aboutOpen ? 600 : 44 }}>
                          {summaryBody && (
                            <p className="text-[13px] leading-[1.6] mt-2" style={{ color: aboutOpen ? '#111827' : '#374151' }} dangerouslySetInnerHTML={{ __html: aboutOpen ? md(summaryBody) : mdTruncate(summaryBody, 100) }} />
                          )}
                        </div>
                      </div>

                      {/* WHY RELEVANT — collapsible */}
                      {summaryAngle && (
                        <div className="rounded-[10px]" style={{ background: '#F0F7FF', borderLeft: '3px solid #3B82F6', padding: 16, marginBottom: 12 }}>
                          <button onClick={() => setWhyOpen(!whyOpen)} className="w-full flex items-center justify-between">
                            <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: '#3B82F6' }}>Why relevant for LUBU</span>
                            <svg className="w-3.5 h-3.5 transition-transform duration-200" style={{ color: '#60A5FA', transform: whyOpen ? 'rotate(180deg)' : 'rotate(0deg)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
                          </button>
                          <div style={{ overflow: 'hidden', transition: 'max-height 200ms ease-out', maxHeight: whyOpen ? 600 : 44 }}>
                            <p className="text-[13px] leading-[1.6] mt-2" style={{ color: whyOpen ? '#111827' : '#374151' }} dangerouslySetInnerHTML={{ __html: whyOpen ? md(summaryAngle) : mdTruncate(summaryAngle, 100) }} />
                          </div>
                        </div>
                      )}

                      {/* KEY POINTS (always visible, with checkboxes) */}
                      {tps.length > 0 && (
                        <div style={{ marginTop: 8 }}>
                          <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: '0.06em', color: '#6B7280', marginBottom: 8 }}>Key Points</div>
                          {tps.map((tp, i) => (
                            <label key={i} className="flex items-start gap-2.5 cursor-pointer" style={{ marginBottom: 10 }}>
                              <input type="checkbox" checked={tp.checked} onChange={() => onToggleTP(row.id, i)} className="mt-[2px] w-[16px] h-[16px] rounded-sm accent-[#007AFF] shrink-0" />
                              <span className="text-[13px]" style={{ color: tp.checked ? '#111827' : '#9CA3AF', textDecoration: tp.checked ? 'none' : 'line-through' }}>
                                <span style={{ fontWeight: 600 }}>{tp.title}</span> {'\u2014'} {tp.text} <span className="text-[11px]" style={{ color: '#9CA3AF' }}>({tp.source})</span>
                              </span>
                            </label>
                          ))}
                          {(row._customPoints || []).map((cp, i) => (
                            <label key={`cp-${i}`} className="flex items-start gap-2.5 cursor-pointer" style={{ marginBottom: 10 }}>
                              <input type="checkbox" checked={cp.checked} onChange={() => onToggleCustomPoint(row.id, i)} className="mt-[2px] w-[16px] h-[16px] rounded-sm accent-[#007AFF] shrink-0" />
                              <span className="text-[13px] flex-1" style={{ color: cp.checked ? '#111827' : '#9CA3AF', textDecoration: cp.checked ? 'none' : 'line-through' }}>
                                <span style={{ fontWeight: 600 }}>Custom</span> {'\u2014'} {cp.text}
                              </span>
                              <button onClick={(e) => { e.preventDefault(); onRemoveCustomPoint(row.id, i); }} className="text-[10px] shrink-0 hover:underline" style={{ color: '#9CA3AF' }}>{'\u00D7'}</button>
                            </label>
                          ))}
                          <AddCustomPointInput onAdd={(text) => onAddCustomPoint(row.id, text)} />
                        </div>
                      )}
                    </div>

                    {/* ═ SEPARATOR ═ */}
                    <div style={{ background: '#E5E7EB' }} />

                    {/* ═ RIGHT COLUMN ═ */}
                    <div style={{ paddingLeft: 24 }} className="space-y-4">

                      {/* LinkedIn Card */}
                      <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #E5E7EB', background: '#fff' }}>
                        <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid #F3F4F6' }}>
                          <div className="flex items-center gap-3">
                            <span className="text-[13px] font-semibold" style={{ color: '#111827' }}>LinkedIn</span>
                            <div className="flex gap-1">
                              <button onClick={() => setLiTab('draft')} className="text-[11px] font-medium px-2.5 py-0.5 rounded-md" style={liTab === 'draft' ? { background: '#007AFF', color: '#fff' } : { background: '#F5F5F7', color: '#6B7280' }}>Draft</button>
                              <button onClick={() => setLiTab('stats')} className="text-[11px] font-medium px-2.5 py-0.5 rounded-md" style={liTab === 'stats' ? { background: '#007AFF', color: '#fff' } : { background: '#F5F5F7', color: '#6B7280' }}>Quick Stats</button>
                            </div>
                          </div>
                          {liTab === 'draft' && (
                            <span className="text-[11px] tabular-nums" style={{ fontFamily: '"DM Mono", "SF Mono", ui-monospace, monospace', color: row._generating ? '#6B7280' : (row._drafts?.linkedin_message?.length || 0) > 300 ? '#DC2626' : '#16A34A' }}>
                              {row._generating ? '...' : row._drafts ? `${row._drafts.linkedin_message.length}/300` : ''}
                            </span>
                          )}
                        </div>
                        <div className="p-4">
                          {liTab === 'draft' && <>
                            {row._generating && <div style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14 }}><MessageSpinner /></div>}
                            {!row._generating && row._drafts && (
                              <div>
                                <div className="relative whitespace-pre-wrap" style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.55, color: '#111827', maxHeight: 240, overflowY: 'auto' }}>
                                  {row._drafts.linkedin_message}
                                  <RegenBtn onClick={() => onRegenerate(row.id)} />
                                </div>
                                <div className="flex items-center flex-wrap" style={{ marginTop: 8, gap: 8 }}>
                                  <ActionBtn label="Copy" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(row._drafts!.linkedin_message); toast.success("Copied"); }} />
                                  {r.linkedin_url && (
                                    <ActionBtn label="Copy + Open LinkedIn" variant="primary" onClick={async () => {
                                      await navigator.clipboard.writeText(row._drafts!.linkedin_message);
                                      window.open(r.linkedin_url!, '_blank');
                                      toast.success("Copied & opened");
                                      onMarkLiSent(row.id);
                                    }} />
                                  )}
                                  <MarkSentBtn contactId={row.contact_id} researchId={row.id} channel="linkedin" already={row._liSent} onSent={() => onMarkLiSent(row.id)} />
                                </div>
                              </div>
                            )}
                          </>}
                          {liTab === 'stats' && (
                            <div className="space-y-2" style={{ fontFamily: '"DM Mono", "SF Mono", ui-monospace, monospace', fontSize: 12, color: '#374151' }}>
                              {row._usage?.source_details?.linkedin?.provider && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Provider</span><span style={{ color: '#111827' }}>{row._usage.source_details.linkedin.provider}</span></div>}
                              {row._liProfile?.bio && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Bio length</span><span style={{ color: '#111827' }}>{row._liProfile.bio.length} chars</span></div>}
                              {row._liProfile?.experience && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Experience</span><span style={{ color: '#111827' }}>{row._liProfile.experience.length} entries</span></div>}
                              {row._liProfile?.education && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Education</span><span style={{ color: '#111827' }}>{row._liProfile.education.length} entries</span></div>}
                              {row._liProfile?.publications && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Publications</span><span style={{ color: '#111827' }}>{row._liProfile.publications.length}</span></div>}
                              {row._usage && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Research time</span><span style={{ color: '#111827' }}>{row._usage.total_time || '\u2014'}s</span></div>}
                              {row._usage && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Cost</span><span style={{ color: '#111827' }}>${row._usage.estimated_cost?.toFixed(3) || '\u2014'}</span></div>}
                              {r.confidence && <div className="flex justify-between"><span style={{ color: '#6B7280' }}>Confidence</span><span style={{ color: r.confidence === 'high' ? '#16A34A' : r.confidence === 'medium' ? '#D97706' : '#6B7280', fontWeight: 600 }}>{r.confidence.toUpperCase()}</span></div>}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Email Card */}
                      <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #E5E7EB', background: '#fff' }}>
                        <div className="px-4 py-3" style={{ borderBottom: '1px solid #F3F4F6' }}>
                          <span className="text-[13px] font-semibold" style={{ color: '#111827' }}>Email</span>
                        </div>
                        <div className="p-4">
                          {row._generating && (
                            <div><SubjectSkeleton /><div style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14 }}><MessageSpinner /></div></div>
                          )}
                          {!row._generating && row._drafts && (
                            <div>
                              <div style={{ background: '#F2F2F4', borderRadius: 6, padding: '8px 14px', marginBottom: 8, fontSize: 13, fontWeight: 600 }}>{row._drafts.email_subject}</div>
                              <div className="relative whitespace-pre-wrap" style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.55, color: '#111827', maxHeight: 240, overflowY: 'auto' }}>
                                {row._drafts.email_body}
                                <RegenBtn onClick={() => onRegenerate(row.id)} />
                              </div>
                              <div className="flex items-center flex-wrap" style={{ marginTop: 8, gap: 8 }}>
                                <ActionBtn label="Copy" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(`Subject: ${row._drafts!.email_subject}\n\n${row._drafts!.email_body}`); toast.success("Copied"); }} />
                                {r.email_found ? (
                                  <ActionBtn label="Create Gmail Draft" variant="primary" onClick={async () => {
                                    try {
                                      const resp = await fetch("/api/gmail-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: r.email_found, subject: row._drafts!.email_subject, body: row._drafts!.email_body }) });
                                      if (resp.ok) {
                                        toast.success("Gmail draft created", { action: { label: "Open Gmail", onClick: () => window.open('https://mail.google.com/#drafts', '_blank') } });
                                        onMarkEmSent(row.id);
                                      } else {
                                        const err = await resp.json().catch(() => ({}));
                                        toast.error(err.error || "Failed to create draft");
                                      }
                                    } catch { toast.error("Gmail draft failed"); }
                                  }} />
                                ) : (
                                  <span className="text-[12px] italic" style={{ color: '#6B7280' }}>No email found</span>
                                )}
                                <MarkSentBtn contactId={row.contact_id} researchId={row.id} channel="email" already={row._emSent} onSent={() => onMarkEmSent(row.id)} />
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* ── REVISION INPUT (full-width) ── */}
                  {row._drafts && !row._generating && (
                    <div className="flex items-center gap-2" style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #E5E7EB' }}>
                      <input
                        value={revisionText}
                        onChange={e => setRevisionText(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && revisionText.trim() && !revisionBusy) {
                            setRevisionBusy(true);
                            onRevise(row.id, revisionText);
                            setRevisionText('');
                            setTimeout(() => setRevisionBusy(false), 3000);
                          }
                        }}
                        placeholder="Update messages: e.g. write in Italian, make it shorter, mention UCLA..."
                        className="flex-1 h-[40px] rounded-[10px] px-4 text-[13px] bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] outline-none text-[#111827] placeholder-[#9CA3AF]"
                        disabled={revisionBusy}
                      />
                      <button
                        onClick={() => {
                          if (revisionText.trim() && !revisionBusy) {
                            setRevisionBusy(true);
                            onRevise(row.id, revisionText);
                            setRevisionText('');
                            setTimeout(() => setRevisionBusy(false), 3000);
                          }
                        }}
                        disabled={!revisionText.trim() || revisionBusy}
                        className="h-[40px] px-5 rounded-[10px] text-[13px] font-semibold shrink-0 disabled:opacity-40"
                        style={{ background: '#EF4444', color: '#fff' }}
                      >
                        {revisionBusy ? 'Updating...' : 'Update'}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* ── BOTTOM META LINE ── */}
              {row._usage && (
                <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #F0F0F0' }}>
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-1.5 flex-wrap" style={{ fontFamily: '"DM Mono", "SF Mono", ui-monospace, monospace', fontSize: 11, color: '#6B7280' }}>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase" style={{ background: r.confidence === 'high' ? '#16A34A' : r.confidence === 'medium' ? '#D97706' : '#6B7280', color: '#fff' }}>{(r.confidence || 'N/A').toUpperCase()}</span>
                      {isPreDraft ? (
                        <Select value={cat} onValueChange={v => v && onSetConf(row.id, 'category', v)}>
                          <SelectTrigger className="h-5 rounded-full px-2 text-[10px] font-bold border-0 shrink-0 uppercase" style={{ background: (co?.color || '#6B7280') + '14', color: co?.color || '#6B7280', width: 'auto', minWidth: 0 }}><SelectValue /></SelectTrigger>
                          <SelectContent>{CATS.map(c => <SelectItem key={c.value} value={c.value}><span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />{c.short}</span></SelectItem>)}</SelectContent>
                        </Select>
                      ) : (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase" style={{ background: (co?.color || '#6B7280') + '14', color: co?.color || '#6B7280' }}>{co?.short || cat}</span>
                      )}
                      <span style={{ color: '#D1D5DB' }}>{'\u00B7'}</span>
                      <span>{row._usage.model}</span>
                      <span style={{ color: '#D1D5DB' }}>{'\u00B7'}</span>
                      <span>{row._usage.input_tokens?.toLocaleString()}/{row._usage.output_tokens?.toLocaleString()} tok</span>
                      <span style={{ color: '#D1D5DB' }}>{'\u00B7'}</span>
                      <span>${row._usage.estimated_cost?.toFixed(3)}</span>
                      {row._usage.total_time && <><span style={{ color: '#D1D5DB' }}>{'\u00B7'}</span><span>{row._usage.total_time}s</span></>}
                    </div>
                    <SrcBadges sd={row._usage?.source_details} />
                  </div>

                  {(row._log || []).length > 0 && (
                    <details open={false} style={{ marginTop: 8 }}>
                      <summary className="cursor-pointer text-[11px] font-medium flex items-center gap-1" style={{ color: '#6B7280' }}>
                        <svg className="w-3 h-3 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                        Full log ({(row._log || []).length} entries)
                      </summary>
                      <div className="mt-2"><LogBlock log={row._log || []} /></div>
                    </details>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// Helpers for splitting summary (backward compat)
function splitSummaryBody(summary: string): string {
  const sentences = summary.split(/(?<=[.!?])\s+/);
  if (sentences.length >= 2) {
    const last = sentences[sentences.length - 1];
    if (last.includes('*') || /\b(LUBU|outreach|angle|connection|align|partner|collaborat)/i.test(last)) {
      return sentences.slice(0, -1).join(' ');
    }
  }
  return summary;
}

function splitSummaryAngle(summary: string): string | null {
  const sentences = summary.split(/(?<=[.!?])\s+/);
  if (sentences.length >= 2) {
    const last = sentences[sentences.length - 1];
    if (last.includes('*') || /\b(LUBU|outreach|angle|connection|align|partner|collaborat)/i.test(last)) {
      return last;
    }
  }
  return null;
}
