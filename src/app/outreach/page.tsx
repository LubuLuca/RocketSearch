"use client";

import { useState, useEffect, useCallback } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { useSession } from "next-auth/react";
import type { ResearchResult, ContactCategory, Settings, TalkingPoint } from "@/lib/types";

// ─── Helpers ─────────────────────────────────────────────
function extractNameFromLinkedIn(url: string): string | null {
  const m = url.match(/linkedin\.com\/in\/([a-z0-9._-]+)/i);
  if (!m) return null;
  const slug = m[1].replace(/\/$/, '').replace(/-[a-f0-9]{6,}$/i, '');
  if (!slug.includes('-') && !slug.includes('.') && !slug.includes('_')) return null;
  return slug.replace(/[._-]/g, ' ').split(' ').filter(Boolean).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}
function canResearch(n: string, e: string, l: string) { return !!(n.trim() || e.trim() || l.trim()); }
function relTime(iso: string) { const d = (Date.now() - new Date(iso).getTime()) / 1000; if (d < 60) return 'now'; if (d < 3600) return `${Math.floor(d / 60)}m`; if (d < 86400) return `${Math.floor(d / 3600)}h`; if (d < 172800) return '1d'; return `${Math.floor(d / 86400)}d`; }
function md(t: string) {
  const trimmed = t.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[') || trimmed.startsWith('```')) {
    return '<span style="color:#AEAEB2">Research parsing failed. Raw output saved for debugging.</span>';
  }
  return t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em style="color:#6E6E73">$1</em>');
}

/** Split summary into factual body + LUBU angle (last italic sentence) */
function splitSummary(summary: string): { body: string; angle: string | null } {
  // Try to detect last sentence that contains italic markers or LUBU/outreach keywords
  const sentences = summary.split(/(?<=[.!?])\s+/);
  if (sentences.length >= 2) {
    const last = sentences[sentences.length - 1];
    if (last.includes('*') || /\b(LUBU|outreach|angle|connection|align|partner|collaborat)/i.test(last)) {
      return { body: sentences.slice(0, -1).join(' '), angle: last };
    }
  }
  return { body: summary, angle: null };
}

const CATS: { value: ContactCategory; label: string; short: string; color: string }[] = [
  { value: "investor_health", label: "Investor (Health)", short: "Inv·Health", color: "#AF52DE" },
  { value: "investor_consumer", label: "Investor (Consumer)", short: "Inv·Cons", color: "#7C3AED" },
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

interface Row { id: number; person_name: string; company: string | null; input_data: string; research_result: string | null; status: string; is_expanded: number; error_message: string | null; created_at: string; contact_id: number | null; research_model: string | null; research_cost: number; tokens_in: number; tokens_out: number; _research?: ResearchResult; _tps?: TalkingPoint[]; _customPoints?: { text: string; checked: boolean }[]; _log?: { elapsed: number; message: string }[]; _usage?: any; _drafts?: { linkedin_message: string; email_subject: string; email_body: string }; _draftUsage?: any; _generating?: boolean; _category?: string; _warmIntro?: boolean; _introducer?: string; _attachDeck?: boolean; _attachPager?: boolean; _additionalInstructions?: string; _professionalRole?: string[]; _lubuRelationship?: string[]; _fundraisingStatus?: string | null; _salesStatus?: string | null; [k: string]: any; }

// ─── Tiny components ─────────────────────────────────────
function ActionBtn({ label, onClick, variant = 'secondary' }: { label: string; onClick: (e: React.MouseEvent) => void; variant?: 'primary' | 'secondary' | 'success' | 'ghost' }) {
  const styles = {
    primary: { background: '#007AFF', color: '#fff', border: 'none' },
    secondary: { background: '#fff', color: '#6E6E73', border: '1px solid #E5E5EA' },
    success: { background: '#34C759', color: '#fff', border: '1px solid #34C759' },
    ghost: { background: 'none', color: '#86868B', border: 'none' },
  };
  const s = styles[variant];
  return <button onClick={e => { e.stopPropagation(); onClick(e); }} className="h-[32px] px-3 rounded-lg text-[12px] font-medium transition-all" style={s}>{label}</button>;
}
function MarkSentBtn({ contactId, researchId, channel, already, onSent }: { contactId: number | null; researchId: number; channel: "linkedin" | "email"; already?: boolean; onSent?: () => void }) {
  const [sent, setSent] = useState(!!already);
  if (!contactId) return null;
  return <button onClick={async (e) => {
    e.stopPropagation();
    if (sent) return;
    const now = new Date().toISOString();
    const d: any = { id: contactId, status: "reached_out" };
    if (channel === "linkedin") { d.linkedin_sent = true; d.linkedin_sent_at = now; } else { d.email_sent = true; d.email_sent_at = now; }
    fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) });
    const rhField = channel === "linkedin" ? "li_sent" : "em_sent";
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: researchId, [rhField]: 1 }) });
    console.log(`[Sent] ${channel === "linkedin" ? "LinkedIn" : "Email"} marked sent, persisted to DB`);
    setSent(true); onSent?.();
    toast.success(`${channel === "linkedin" ? "LinkedIn" : "Email"} marked sent`);
  }} className="h-[32px] px-3 rounded-lg text-[12px] font-medium transition-all flex items-center gap-1" style={sent ? { background: '#34C759', color: '#fff', border: '1px solid #34C759' } : { background: '#fff', color: '#34C759', border: '1px solid rgba(52,199,89,0.3)' }}>{sent && <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" /></svg>}{sent ? 'Sent' : 'Mark sent'}</button>;
}
function RegenBtn({ onClick }: { onClick: () => void }) {
  return <button onClick={(e) => { e.stopPropagation(); onClick(); }} className="w-6 h-6 flex items-center justify-center rounded-full absolute top-2 right-2 hover:bg-[#F0F0F0] transition-colors" style={{ background: '#F5F5F7', color: '#AEAEB2' }} title="Regenerate"><svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg></button>;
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
function RevisionInput({ onRevise }: { onRevise: (text: string) => void }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return <div className="flex items-center gap-2" style={{ marginTop: 16, paddingTop: 16, borderTop: '1px solid #F0F0F0' }}>
    <input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && text.trim() && !busy) { setBusy(true); onRevise(text); setText(''); setTimeout(() => setBusy(false), 3000); } }} placeholder="Update messages: e.g. write in Italian, make it shorter, mention UCLA..." className="flex-1 h-[40px] rounded-[10px] px-4 text-[13px] bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] outline-none text-[#1D1D1F] placeholder-[#AEAEB2]" disabled={busy} />
    <button onClick={() => { if (text.trim() && !busy) { setBusy(true); onRevise(text); setText(''); setTimeout(() => setBusy(false), 3000); } }} disabled={!text.trim() || busy} className="h-[40px] px-5 rounded-[10px] text-[13px] font-semibold shrink-0 disabled:opacity-40" style={{ background: '#FF6B6B', color: '#fff' }}>{busy ? 'Updating...' : 'Update messages'}</button>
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
    <style>{`@keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }`}</style>
  </div>;
}
function SrcDots({ sd, r }: { sd: any; r: any }) {
  const liGoogleFallback = sd?.linkedin?.provider === 'google_fallback';
  return <div className="flex gap-[3px]">{[{ k: 'HS', s: sd?.hubspot?.searched, f: sd?.hubspot?.found, c: '#AF52DE' }, { k: 'GM', s: sd?.gmail?.searched, f: sd?.gmail?.found, c: '#FF3B30' }, { k: 'LI', s: sd?.linkedin?.searched, f: sd?.linkedin?.found, c: liGoogleFallback ? '#F5A623' : '#0A66C2' }, { k: 'G', s: sd?.web?.searched ?? true, f: sd?.web?.found ?? true, c: '#34C759' }].map(x => <span key={x.k} title={`${x.k}: ${!r ? '...' : x.s === false ? 'skip' : x.f ? (x.k === 'LI' && liGoogleFallback ? '~ (Google fallback)' : '✓') : '✗'}`} className="w-[7px] h-[7px] rounded-full" style={{ background: !r ? '#D1D1D6' : x.s === false ? '#E5E5EA' : x.f ? x.c : '#D1D1D6' }} />)}</div>;
}
function SrcBadges({ sd }: { sd: any }) {
  const liGoogleFallback = sd?.linkedin?.provider === 'google_fallback';
  return <div className="flex gap-1.5">{[{ k: 'HS', s: sd?.hubspot?.searched, f: sd?.hubspot?.found, c: '#AF52DE' }, { k: 'GM', s: sd?.gmail?.searched, f: sd?.gmail?.found, c: '#FF3B30' }, { k: 'LI', s: sd?.linkedin?.searched, f: sd?.linkedin?.found, c: liGoogleFallback ? '#F5A623' : '#0A66C2' }, { k: 'Web', s: sd?.web?.searched ?? true, f: sd?.web?.found ?? true, c: '#34C759' }].map(x => <span key={x.k} title={x.k === 'LI' && liGoogleFallback ? 'Profile recovered from Google (LinkedIn scraping failed)' : undefined} className="text-[10px] font-semibold px-1.5 py-0.5 rounded" style={{ background: x.s === false ? '#F0F0F0' : x.f ? x.c + '18' : '#F0F0F0', color: x.s === false ? '#D1D1D6' : x.f ? x.c : '#AEAEB2' }}>{x.k} {x.s === false ? '—' : x.f ? (x.k === 'LI' && liGoogleFallback ? '~' : '✓') : '✗'}</span>)}</div>;
}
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
function LogBlock({ log }: { log: { elapsed: number; message: string }[] }) {
  const [c, setC] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const MAX_VISIBLE = 20;
  const hasMore = log.length > MAX_VISIBLE;
  const visible = showAll ? log : log.slice(-MAX_VISIBLE);
  return <div className="relative rounded-lg p-3 max-h-[180px] overflow-y-auto" style={{ background: '#F5F5F7', fontFamily: '"SF Mono", "JetBrains Mono", ui-monospace, monospace', fontSize: 11, lineHeight: '19px', color: '#6E6E73' }}>
    <button onClick={() => { navigator.clipboard.writeText(log.map(l => `[${Math.floor(l.elapsed / 60)}:${Math.floor(l.elapsed % 60).toString().padStart(2, '0')}] ${l.message}`).join('\n')); setC(true); setTimeout(() => setC(false), 2000); }} className="absolute top-2 right-2 w-6 h-6 flex items-center justify-center rounded-md" style={{ background: c ? 'rgba(52,199,89,0.1)' : 'rgba(0,0,0,0.04)', color: c ? '#34C759' : '#AEAEB2' }}>{c ? <span className="text-[9px]">✓</span> : <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>}</button>
    {hasMore && !showAll && <button onClick={() => setShowAll(true)} className="mb-1 hover:underline" style={{ color: '#007AFF', fontSize: 10 }}>Show full log ({log.length} entries)</button>}
    {visible.map((l, i) => <div key={i} className="pr-8"><span style={{ color: '#AEAEB2' }}>[{Math.floor(l.elapsed / 60)}:{Math.floor(l.elapsed % 60).toString().padStart(2, '0')}]</span> {l.message}</div>)}
  </div>;
}

// ─── Main ────────────────────────────────────────────────
export default function OutreachPage() {
  const [name, setName] = useState(""); const [company, setCompany] = useState(""); const [li, setLi] = useState(""); const [email, setEmail] = useState(""); const [ctx, setCtx] = useState(""); const [showCtx, setShowCtx] = useState(false); const [searching, setSearching] = useState(false);
  const { data: authSession } = useSession(); const [validError, setValidError] = useState(false);
  const [intOn, setIntOn] = useState(false); const [extOn, setExtOn] = useState(true); const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); try { const si = sessionStorage.getItem('lubu_int'); const se = sessionStorage.getItem('lubu_ext'); if (si !== null) setIntOn(si === 'true'); if (se !== null) setExtOn(se === 'true'); } catch {} }, []);
  useEffect(() => { if (mounted) { try { sessionStorage.setItem('lubu_int', String(intOn)); sessionStorage.setItem('lubu_ext', String(extOn)); } catch {} } }, [intOn, extOn, mounted]);

  const [rows, setRows] = useState<Row[]>([]); const [expandedId, setExpandedId] = useState<number | null>(null); const [liTab, setLiTab] = useState<Record<number, 'draft' | 'stats'>>({});
  const [settings, setSettings] = useState<Settings | null>(null); const [filter, setFilter] = useState<'today' | 'week' | 'all'>('today');
  const [stats, setStats] = useState({ today: 0, queued: 0, generating: 0, ready: 0 });

  useEffect(() => { fetch("/api/settings").then(r => r.json()).then(setSettings).catch(() => {}); }, []);
  const refresh = useCallback(async () => { try { const [fR, sR] = await Promise.all([fetch(`/api/research-history?filter=${filter}`), fetch('/api/research-history?stats=true')]); const data: Row[] = await fR.json(); setStats(await sR.json()); setRows(prev => data.map(r => { const ex = prev.find(p => p.id === r.id);

      // Always preserve local transient state from prev row
      if (ex?._log?.length || ex?._generating || ex?._drafts) {
        return { ...r, _research: ex._research, _tps: ex._tps, _customPoints: ex._customPoints, _log: ex._log, _usage: ex._usage, _drafts: ex._drafts, _draftUsage: ex._draftUsage, _generating: ex._generating, _category: ex._category, _warmIntro: ex._warmIntro, _introducer: ex._introducer, _attachDeck: ex._attachDeck, _attachPager: ex._attachPager, _liProfile: ex._liProfile, _additionalInstructions: ex._additionalInstructions, _liSent: ex._liSent, _emSent: ex._emSent, status: ex.status === 'researching' ? 'researching' : r.status };
      }

      // Parse research result if needed (first load from DB)
      if (r.research_result && !r._research) {
        try {
          r._research = JSON.parse(r.research_result);
          // Load persisted TP checked state from DB
          let checkedMap: Record<string, boolean> | null = null;
          if (r.tp_checked) { try { checkedMap = JSON.parse(r.tp_checked as any); } catch {} }
          r._tps = (r._research!.talking_points || []).map((tp: any) => {
            const key = `${tp.title || 'Info'}|${tp.text}`;
            const persisted = checkedMap?.[key];
            return { title: tp.title || 'Info', text: tp.text, source: (tp.source || 'web') as any, type: (tp.type || 'fact') as any, checked: persisted !== undefined ? persisted : true };
          });
        } catch {}
      }

      // Always preserve local _tps if they exist (user may have toggled checkboxes)
      if (ex?._tps) { r._tps = ex._tps; }

      // Restore custom points from DB if not already in local state
      if (!ex?._customPoints && r.custom_points) { try { const parsed = JSON.parse(r.custom_points as any); r._customPoints = Array.isArray(parsed) ? parsed.map((cp: any) => typeof cp === 'string' ? { text: cp, checked: true } : cp) : []; } catch {} }

      // Restore user controls from DB if not in local state
      if (!ex?._category && r.user_controls) {
        try {
          const uc = JSON.parse(r.user_controls as any);
          if (uc.category) r._category = uc.category;
          if (uc.warmIntro !== undefined) { r._warmIntro = uc.warmIntro; r._introducer = uc.introducer; }
          if (uc.attachDeck !== undefined) r._attachDeck = uc.attachDeck;
          if (uc.attachPager !== undefined) r._attachPager = uc.attachPager;
          if (uc.additionalInstructions) r._additionalInstructions = uc.additionalInstructions;
        } catch {}
      }

      // Restore sent state from DB
      if (!ex?._liSent && r.li_sent) { r._liSent = true; }
      if (!ex?._emSent && r.em_sent) { r._emSent = true; }

      // Preserve local state that polling shouldn't overwrite
      if (ex?._liSent) { r._liSent = true; }
      if (ex?._emSent) { r._emSent = true; }
      if (ex?._customPoints) { r._customPoints = ex._customPoints; }
      if (ex?._additionalInstructions) { r._additionalInstructions = ex._additionalInstructions; }
      if (ex?._category) { r._category = ex._category; }
      if (ex?._warmIntro !== undefined) { r._warmIntro = ex._warmIntro; r._introducer = ex._introducer; }
      if (ex?._attachDeck !== undefined) { r._attachDeck = ex._attachDeck; }
      if (ex?._attachPager !== undefined) { r._attachPager = ex._attachPager; }
      if (ex?._professionalRole) { r._professionalRole = ex._professionalRole; }
      if (ex?._lubuRelationship) { r._lubuRelationship = ex._lubuRelationship; }
      if (ex?._fundraisingStatus !== undefined) { r._fundraisingStatus = ex._fundraisingStatus; }
      if (ex?._salesStatus !== undefined) { r._salesStatus = ex._salesStatus; }

      return r; })); } catch {} }, [filter]);
  useEffect(() => { refresh(); }, [refresh]); useEffect(() => { const i = setInterval(refresh, 4000); return () => clearInterval(i); }, [refresh]);

  // ── Research ──
  const doResearch = async () => { if (!canResearch(name, email, li)) { setValidError(true); setTimeout(() => setValidError(false), 1500); return; } let resolvedName = name; if (!resolvedName && li) { resolvedName = extractNameFromLinkedIn(li) || ''; setName(resolvedName); } setSearching(true); const initName = resolvedName || email || (li ? `LI: ${li.split('/in/')[1]?.replace(/\/$/, '').slice(-20) || ''}` : 'Unknown'); let entryId: number; try { const res = await fetch("/api/research-history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ person_name: initName, company, input_data: JSON.stringify({ name: resolvedName, company, li, email, ctx }), status: 'researching' }) }); entryId = (await res.json()).id; } catch { toast.error("Failed"); setSearching(false); return; }
    setRows(prev => [{ id: entryId, person_name: initName, company, input_data: '', research_result: null, status: 'researching', is_expanded: 0, error_message: null, created_at: new Date().toISOString(), contact_id: null, research_model: null, research_cost: 0, tokens_in: 0, tokens_out: 0, _log: [] } as Row, ...prev]); setExpandedId(entryId);
    const saved = { name: resolvedName, email, li, company, ctx }; setTimeout(() => { setName(""); setCompany(""); setLi(""); setEmail(""); setCtx(""); setShowCtx(false); setSearching(false); }, 1000);
    try { const res = await fetch("/api/research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: saved.name, email: saved.email || undefined, linkedin_url: saved.li || undefined, company: saved.company || undefined, additional_context: saved.ctx || undefined, gmailAccessToken: (authSession as any)?.accessToken || undefined, searchInternal: intOn, searchExternal: extOn }) }); if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || "Failed"); } const reader = res.body?.getReader(); if (!reader) throw new Error("No stream"); const dec = new TextDecoder(); let buf = '';
      while (true) { const { done, value } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); const lines = buf.split('\n'); buf = lines.pop() || '';
        for (const line of lines) { if (!line.startsWith('data: ')) continue; try { const ev = JSON.parse(line.slice(6));
          if (ev.type === 'progress') setRows(p => p.map(r => r.id === entryId ? { ...r, _log: [...(r._log || []), { elapsed: ev.elapsed, message: ev.message }] } : r));
          else if (ev.type === 'result') { const res = ev.data as ResearchResult; const tps: TalkingPoint[] = (res.talking_points || []).map((tp: any) => ({ title: tp.title || 'Info', text: tp.text, source: (tp.source || 'web') as any, type: (tp.type || 'fact') as any, checked: true })); const rn = res.person_name || '';
            fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: entryId, status: 'completed', person_name: rn, company: res.company || undefined, research_result: JSON.stringify(res), research_model: ev.usage?.model, research_cost: ev.usage?.estimated_cost || 0, tokens_in: ev.usage?.input_tokens || 0, tokens_out: ev.usage?.output_tokens || 0, linkedin_provider: ev.usage?.source_details?.linkedin?.provider || undefined }) });
            setRows(p => p.map(r => r.id === entryId ? { ...r, status: 'completed', person_name: rn || r.person_name, company: res.company || r.company, _research: res, _tps: tps, _usage: ev.usage, _category: res.suggested_category || 'other', _quality: ev.quality || 'good', _liProfile: ev.linkedinProfile || null } : r));
            toast.success(ev.quality === 'good' ? `Done: ${rn}` : `Limited: ${rn}`);
          } else if (ev.type === 'error') throw new Error(ev.error);
        } catch (pe: any) { if (pe?.message && !pe.message.includes('JSON')) throw pe; } } }
    } catch (err: any) { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: entryId, status: 'failed', error_message: err?.message }) }); setRows(p => p.map(r => r.id === entryId ? { ...r, status: 'failed', error_message: err?.message } : r)); toast.error(err?.message || "Failed"); } };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter") { e.preventDefault(); doResearch(); } };
  const onLiBlur = () => { if (li && !name) { const n = extractNameFromLinkedIn(li); if (n) setName(n); } };

  // ── Actions ──
  const processRow = async (id: number) => { const row = rows.find(r => r.id === id); if (!row?._research) return; const r = row._research; const tps = row._tps || [];
    const aiChecked = tps.filter(t => t.checked); const customChecked = (row._customPoints || []).filter(cp => cp.checked);
    const selectedTP = [...aiChecked.map(t => `${t.title}: ${t.text}`), ...customChecked.map(cp => `Custom angle: ${cp.text}`)];
    console.log(`[Draft] Active talking points: ${aiChecked.length} AI, ${customChecked.length} custom`);
    const allTP = tps.map(t => ({ title: t.title, text: t.text, source: t.source, type: t.type, used: t.checked }));
    const cat = row._category || r.suggested_category || 'other'; const docAttach = row._attachDeck && row._attachPager ? 'both' : row._attachDeck ? 'deck' : row._attachPager ? 'one_pager' : null;
    const parts = r.person_name.split(" "); const inp = JSON.parse(row.input_data || '{}');
    let cId: number | null = null;
    try { const res = await fetch("/api/contacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ first_name: parts[0], last_name: parts.slice(1).join(" "), email: r.email_found || inp.email || null, company: r.company || inp.company || null, position: r.current_role || null, linkedin_url: r.linkedin_url || inp.li || null, location: r.location || null, category: cat, status: "not_contacted", warm_intro: row._warmIntro || false, introducer_name: row._warmIntro ? row._introducer : null, research_summary: r.executive_summary, talking_points: JSON.stringify(allTP), doc_attached: docAttach, draft_status: 'generating' }) }); if (!res.ok) throw new Error(); cId = (await res.json()).id; } catch { toast.error("Save failed"); return; }
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'saved', contact_id: cId }) });
    setRows(p => p.map(r => r.id === id ? { ...r, status: 'saved', contact_id: cId, _generating: true } : r)); toast.success("Generating...");
    fetch("/api/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact_id: cId, research: r, category: cat, doc_to_attach: docAttach, warm_intro: row._warmIntro ? row._introducer : null, selected_talking_points: selectedTP, custom_angle: row._additionalInstructions || undefined }) }).then(async res => {
      if (res.ok) { const data = await res.json(); const dLog = data.draftLog || []; fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'processed' }) }); setRows(p => p.map(r => r.id === id ? { ...r, status: 'processed', _generating: false, _drafts: data, _draftUsage: data.usage, _log: [...(r._log || []), ...dLog.map((l: any) => ({ elapsed: parseFloat(l.time) || 0, message: l.message }))] } : r)); toast.success(`Messages ready`); }
      else { const err = (await res.json().catch(() => ({}))).error; fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'failed', error_message: err }) }); setRows(p => p.map(r => r.id === id ? { ...r, status: 'failed', _generating: false, error_message: err } : r)); toast.error(`Failed: ${err}`); }
    }).catch(() => { setRows(p => p.map(r => r.id === id ? { ...r, status: 'failed', _generating: false } : r)); }); };

  const saveForLater = (id: number) => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'saved_for_later' }) }); setRows(p => p.map(r => r.id === id ? { ...r, status: 'saved_for_later' } : r)); setExpandedId(null); toast.success("Saved"); };
  const dismiss = (id: number) => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'dismissed' }) }); setRows(p => p.filter(r => r.id !== id)); if (expandedId === id) setExpandedId(null); toast("Dismissed", { action: { label: "Undo", onClick: () => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'completed', is_expanded: 1 }) }); refresh(); } } }); };
  const toggleTP = (id: number, i: number) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = r._tps?.map((t, j) => j === i ? { ...t, checked: !t.checked } : t) || [];
      console.log(`[TP] Toggle: "${updated[i]?.title}" => ${updated[i]?.checked}`);
      // Persist checked state: map of "title|text" → checked
      const checkedMap: Record<string, boolean> = {};
      for (const tp of updated) { checkedMap[`${tp.title}|${tp.text}`] = tp.checked; }
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, tp_checked: JSON.stringify(checkedMap) }) });
      console.log('[TP] Persisted checked state to DB');
      return { ...r, _tps: updated };
    }));
  };
  const setConf = (id: number, k: string, v: any) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, [`_${k}`]: v };
      // Persist user controls to DB
      const controls = {
        category: updated._category, warmIntro: updated._warmIntro, introducer: updated._introducer,
        attachDeck: updated._attachDeck, attachPager: updated._attachPager, additionalInstructions: updated._additionalInstructions,
      };
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, user_controls: JSON.stringify(controls) }) });
      return updated;
    }));
  };

  // Custom points — persist to DB immediately
  const addCustomPoint = (id: number, text: string) => {
    if (!text.trim()) return;
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = [...(r._customPoints || []), { text: text.trim(), checked: true }];
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, custom_points: JSON.stringify(updated) }) });
      return { ...r, _customPoints: updated };
    }));
  };
  const removeCustomPoint = (id: number, i: number) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = (r._customPoints || []).filter((_, j) => j !== i);
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, custom_points: JSON.stringify(updated) }) });
      return { ...r, _customPoints: updated };
    }));
  };
  const toggleCustomPoint = (id: number, i: number) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = (r._customPoints || []).map((cp, j) => j === i ? { ...cp, checked: !cp.checked } : cp);
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, custom_points: JSON.stringify(updated) }) });
      return { ...r, _customPoints: updated };
    }));
  };

  // CRM property update helper
  const crmFieldMap: Record<string, string> = { professionalRole: 'professional_role', lubuRelationship: 'lubu_relationship', fundraisingStatus: 'fundraising_status', salesStatus: 'sales_status' };
  const setCrmProp = (id: number, field: string, value: any) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, [`_${field}`]: value };
      if (r.contact_id) {
        const dbField = crmFieldMap[field] || field;
        const dbValue = Array.isArray(value) ? JSON.stringify(value) : value;
        fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.contact_id, [dbField]: dbValue }) });
      }
      return updated;
    }));
  };

  // Shared draft call helper
  const callDraftAPI = async (id: number, extraParams?: Record<string, any>) => {
    const row = rows.find(r => r.id === id);
    if (!row?._research || !row.contact_id) return;
    const r = row._research; const tps = row._tps || [];
    const selectedTP = [...tps.filter(t => t.checked).map(t => `${t.title}: ${t.text}`), ...(row._customPoints || []).filter(cp => cp.checked).map(cp => `Custom angle: ${cp.text}`)];
    const cat = row._category || r.suggested_category || 'other';
    const docAttach = row._attachDeck && row._attachPager ? 'both' : row._attachDeck ? 'deck' : row._attachPager ? 'one_pager' : null;
    setRows(p => p.map(r => r.id === id ? { ...r, _generating: true } : r));
    try {
      const res = await fetch("/api/draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contact_id: row.contact_id, research: r, category: cat, doc_to_attach: docAttach, warm_intro: row._warmIntro ? row._introducer : null, selected_talking_points: selectedTP, custom_angle: row._additionalInstructions || undefined, ...extraParams }) });
      if (res.ok) {
        const data = await res.json(); const dLog = data.draftLog || [];
        // Persist draft cost to DB
        if (data.usage?.estimated_cost) {
          fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, draft_cost: data.usage.estimated_cost, draft_model: data.usage.model }) });
        }
        setRows(p => p.map(r => r.id === id ? { ...r, _generating: false, _drafts: data, _draftUsage: data.usage, _log: [...(r._log || []), ...dLog.map((l: any) => ({ elapsed: parseFloat(l.time) || 0, message: l.message }))] } : r)); return true;
      } else { setRows(p => p.map(r => r.id === id ? { ...r, _generating: false } : r)); return false; }
    } catch { setRows(p => p.map(r => r.id === id ? { ...r, _generating: false } : r)); return false; }
  };

  // Regenerate from scratch
  const regenerateDrafts = async (id: number) => {
    toast.success("Regenerating...");
    const ok = await callDraftAPI(id);
    if (ok) toast.success("Messages regenerated"); else toast.error("Failed");
  };

  // Revise existing messages with instructions
  const reviseDrafts = async (id: number, instructions: string) => {
    const row = rows.find(r => r.id === id);
    if (!row?._drafts || !instructions.trim()) return;
    toast.success("Updating messages...");
    const ok = await callDraftAPI(id, {
      existing_drafts: { linkedin_message: row._drafts.linkedin_message, email_subject: row._drafts.email_subject, email_body: row._drafts.email_body },
      revision_instructions: instructions.trim(),
    });
    if (ok) toast.success("Messages updated"); else toast.error("Update failed");
  };

  // Load messages from contacts table on expand
  useEffect(() => {
    if (!expandedId) return;
    const row = rows.find(r => r.id === expandedId);
    if (!row || row._drafts || row._generating) return;
    if (row.contact_id) {
      fetch(`/api/contacts?search=`).then(r => r.json()).then((contacts: any[]) => {
        const contact = contacts.find((c: any) => c.id === row.contact_id);
        if (contact) {
          setRows(p => p.map(r => {
            if (r.id !== expandedId) return r;
            const updates: any = {};
            if (contact.linkedin_message || contact.email_body) {
              updates._drafts = { linkedin_message: contact.linkedin_message || '', email_subject: contact.email_subject || '', email_body: contact.email_body || '' };
            }
            // Load CRM props if not already set locally
            if (!r._professionalRole && contact.professional_role) { try { updates._professionalRole = JSON.parse(contact.professional_role); } catch { updates._professionalRole = []; } }
            if (!r._lubuRelationship && contact.lubu_relationship) { try { updates._lubuRelationship = JSON.parse(contact.lubu_relationship); } catch { updates._lubuRelationship = []; } }
            if (r._fundraisingStatus === undefined && contact.fundraising_status) { updates._fundraisingStatus = contact.fundraising_status; }
            if (r._salesStatus === undefined && contact.sales_status) { updates._salesStatus = contact.sales_status; }
            return Object.keys(updates).length > 0 ? { ...r, ...updates } : r;
          }));
        }
      }).catch(() => {});
    }
  }, [expandedId]);

  // Delete row
  const deleteRow = async (id: number) => {
    const row = rows.find(r => r.id === id); const rName = row?.person_name || 'contact'; const contactId = row?.contact_id;
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'dismissed' }) });
    if (contactId) fetch(`/api/contacts?id=${contactId}`, { method: "DELETE" });
    setRows(p => p.filter(r => r.id !== id)); if (expandedId === id) setExpandedId(null);
    toast(`Deleted ${rName}`, { action: { label: "Undo", onClick: () => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: row?.status || 'completed', is_expanded: 1 }) }); if (contactId) fetch(`/api/contacts?id=${contactId}&undo=true`, { method: "DELETE" }); refresh(); } }, duration: 5000 });
  };

  const visible = rows.filter(r => r.status !== 'dismissed');
  const ipt = "h-9 rounded-lg px-3 text-[14px] outline-none bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] text-[#1D1D1F] placeholder-[#AEAEB2] transition-all";
  const GRID = '36px 70px 80px 90px 160px 130px 1fr 36px 36px 80px 32px';

  return (
    <div className="px-6" style={{ maxWidth: 1400, margin: '0 auto' }}>
      {/* ═ INPUT BAR ═ */}
      <div className="sticky top-[52px] z-40 -mx-6 px-6 py-3 flex flex-wrap items-center gap-2" style={{ background: 'rgba(250,250,252,0.92)', backdropFilter: 'blur(12px)', borderBottom: '1px solid #E5E5EA' }}>
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={onKey} placeholder="Full Name" className={`${ipt} flex-[2] min-w-[130px] ${validError && !name && !email && !li ? 'border-[#FF3B30]' : ''}`} />
        <input value={company} onChange={e => setCompany(e.target.value)} onKeyDown={onKey} placeholder="Company" className={`${ipt} flex-[1.5] min-w-[100px]`} />
        <input value={li} onChange={e => setLi(e.target.value)} onKeyDown={onKey} onBlur={onLiBlur} placeholder="LinkedIn URL" className={`${ipt} flex-[2] min-w-[130px] ${validError && !name && !email && !li ? 'border-[#FF3B30]' : ''}`} />
        <input value={email} onChange={e => setEmail(e.target.value)} onKeyDown={onKey} placeholder="Email" className={`${ipt} flex-[2] min-w-[120px] ${validError && !name && !email && !li ? 'border-[#FF3B30]' : ''}`} />
        <button onClick={() => setIntOn(!intOn)} title="HubSpot + Gmail" className="h-7 px-2 rounded text-[10px] font-bold shrink-0 uppercase tracking-wider" style={{ background: intOn ? '#5856D618' : '#F0F0F0', color: intOn ? '#5856D6' : '#AEAEB2', border: intOn ? '1px solid #5856D640' : '1px solid transparent' }}>Int{intOn ? ' ✓' : ''}</button>
        <button onClick={() => setExtOn(!extOn)} title="LinkedIn + Google" className="h-7 px-2 rounded text-[10px] font-bold shrink-0 uppercase tracking-wider" style={{ background: extOn ? '#007AFF12' : '#F0F0F0', color: extOn ? '#007AFF' : '#AEAEB2', border: extOn ? '1px solid #007AFF30' : '1px solid transparent' }}>Ext{extOn ? ' ✓' : ''}</button>
        <button onClick={() => setShowCtx(!showCtx)} className="h-9 w-9 flex items-center justify-center rounded-lg shrink-0" style={{ background: '#F5F5F7', color: showCtx ? '#007AFF' : '#AEAEB2' }}><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showCtx ? "M6 18L18 6M6 6l12 12" : "M12 4v16m8-8H4"} /></svg></button>
        <button onClick={doResearch} disabled={searching} className="h-9 px-5 rounded-lg text-[14px] font-semibold text-white shrink-0 disabled:opacity-50" style={{ background: '#007AFF' }}>{searching ? "..." : "Research"}</button>
        {showCtx && <textarea value={ctx} onChange={e => setCtx(e.target.value)} placeholder="Additional context..." rows={2} className="w-full rounded-lg px-3 py-2 text-[13px] outline-none resize-none bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] text-[#1D1D1F] mt-1" />}
        {validError && <span className="text-[11px] text-[#FF3B30] w-full">Enter a name, email, or LinkedIn URL</span>}
      </div>

      {/* ═ TABLE ═ */}
      <div className="mt-1">
        <div className="grid items-center text-[10px] font-bold uppercase tracking-[0.06em] sticky top-[104px] z-30" style={{ gridTemplateColumns: GRID, background: '#F5F5F7', color: '#86868B', height: 36, borderBottom: '1px solid #E5E5EA' }}>
          <div></div><div className="px-2">Searched</div><div className="px-2">Contacted</div><div className="px-2">Type</div><div className="px-2">Name</div><div className="px-2">Company</div><div className="px-2">Role</div><div className="text-center">LI</div><div className="text-center">EM</div><div className="text-center">Src</div><div></div>
        </div>

        {visible.length === 0 && <div className="py-20 text-center text-[14px]" style={{ color: '#AEAEB2' }}>Research your first prospect above</div>}

        {visible.map((row, idx) => {
          const r = row._research; const tps = row._tps || []; const isExp = expandedId === row.id;
          const cat = row._category || r?.suggested_category || 'other'; const co = CM[cat];
          const hasDrafts = !!row._drafts;
          const borderColor = row.status === 'processed' ? '#34C759' : row.status === 'failed' ? '#FF3B30' : (row.status === 'saved' || row._generating) ? '#7C3AED' : '#007AFF';

          return (
            <div key={row.id}>
              {/* Collapsed Row */}
              <div onClick={() => setExpandedId(isExp ? null : row.id)} className="group grid items-center cursor-pointer transition-all duration-150" style={{ gridTemplateColumns: GRID, height: 52, background: isExp ? '#F0F4FF' : undefined, borderBottom: '1px solid #F0F0F0', borderLeft: isExp ? `3px solid ${borderColor}` : '3px solid transparent' }} onMouseEnter={e => { if (!isExp) (e.currentTarget as HTMLElement).style.background = '#F8FAFF'; }} onMouseLeave={e => { if (!isExp) (e.currentTarget as HTMLElement).style.background = ''; }}>
                <div className="flex justify-center">
                  {row.status === 'researching' ? <span className="w-3 h-3 rounded-full border-2 border-[#007AFF] border-t-transparent animate-spin" /> : row.status === 'completed' || row.status === 'saved_for_later' ? <span className="w-[10px] h-[10px] rounded-full animate-pulse" style={{ background: '#007AFF' }} /> : row.status === 'saved' ? <span className="w-[10px] h-[10px] rounded-full animate-pulse" style={{ background: '#7C3AED' }} /> : row.status === 'processed' ? <span className="w-[10px] h-[10px] rounded-full" style={{ background: '#34C759' }} /> : row.status === 'failed' ? <span className="w-[10px] h-[10px] rounded-full" style={{ background: '#FF3B30' }} /> : <span className="w-[10px] h-[10px] rounded-full" style={{ background: '#D1D1D6' }} />}
                </div>
                <div className="px-2 text-[12px] tabular-nums" style={{ color: '#86868B', fontFamily: 'ui-monospace, monospace' }}>{relTime(row.created_at)}</div>
                <div className="px-2 text-[12px] tabular-nums" style={{ color: '#AEAEB2', fontFamily: 'ui-monospace, monospace' }}>—</div>
                <div className="px-2">{(() => { const lr = row._lubuRelationship; const typeLabel = lr && lr.length > 0 ? lr[0] : (co?.short || cat); const typeColor = lr && lr.length > 0 ? '#3B5998' : (co?.color || '#8E8E93'); return <span className="text-[10px] font-bold px-1.5 py-[2px] rounded-sm uppercase" style={{ background: typeColor + '14', color: typeColor }}>{typeLabel}</span>; })()}</div>
                <div className="px-2 text-[14px] font-semibold truncate" style={{ color: '#1D1D1F' }}>{row.person_name || '...'}</div>
                <div className="px-2 text-[13px] truncate" style={{ color: '#6E6E73' }}>{r?.company || row.company || '—'}</div>
                <div className="px-2 text-[13px] truncate" style={{ color: '#86868B' }}>{r?.current_role || '—'}</div>
                <div className="text-center text-[12px]" title="LinkedIn">{row._liSent ? <span style={{ color: '#34C759' }}>✓</span> : hasDrafts ? <span style={{ color: '#007AFF' }}>●</span> : <span style={{ color: '#D1D1D6' }}>○</span>}</div>
                <div className="text-center text-[12px]" title="Email">{row._emSent ? <span style={{ color: '#34C759' }}>✓</span> : hasDrafts ? <span style={{ color: '#007AFF' }}>●</span> : <span style={{ color: '#D1D1D6' }}>○</span>}</div>
                <div className="flex justify-center"><SrcDots sd={row._usage?.source_details} r={r} /></div>
                <div className="flex justify-center"><button onClick={(e) => { e.stopPropagation(); if (confirm(`Delete ${row.person_name || 'this contact'}?`)) deleteRow(row.id); }} className="w-6 h-6 flex items-center justify-center rounded-md opacity-0 group-hover:opacity-100 hover:bg-[#FF3B3010] transition-all" style={{ color: '#AEAEB2' }} title="Delete"><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button></div>
              </div>

              {/* ═ EXPANDED CARD ═ */}
              {isExp && (
                <div className="transition-all duration-200 ease-out" style={{ padding: 24, borderBottom: '2px solid #E5E5EA', borderLeft: `4px solid ${borderColor}`, background: '#FFFFFF' }}>

                  {/* Researching */}
                  {row.status === 'researching' && (<div><div className="space-y-2 mb-4"><Skeleton className="h-5 w-72 rounded-lg skeleton-shimmer" /><Skeleton className="h-4 w-full rounded-lg skeleton-shimmer" /><Skeleton className="h-4 w-3/4 rounded-lg skeleton-shimmer" /></div>{(row._log || []).length > 0 && <LogBlock log={row._log || []} />}</div>)}

                  {/* Research done */}
                  {r && row.status !== 'researching' && row.status !== 'failed' && (() => {
                    // Use new split fields if available, fall back to splitSummary for old data
                    const hasNewFields = !!(r as any).about;
                    const summaryBody = hasNewFields ? (r as any).about : splitSummary(r.executive_summary).body;
                    const summaryAngle = hasNewFields ? ((r as any).why_relevant || null) : splitSummary(r.executive_summary).angle;
                    const activeTab = liTab[row.id] || 'draft';
                    return (
                    <div>
                      {/* ── COMPACT HEADER ── */}
                      <div style={{ marginBottom: 16 }}>
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="text-[20px] font-bold" style={{ color: '#1D1D1F', letterSpacing: '-0.01em' }}>{r.person_name}</span>
                          {r.linkedin_url && <a href={r.linkedin_url} target="_blank" rel="noopener noreferrer" className="text-[12px] hover:underline" style={{ color: '#007AFF' }} onClick={e => e.stopPropagation()}>LinkedIn</a>}
                          {r.email_found && <span className="text-[12px]" style={{ color: '#007AFF' }}>{r.email_found}</span>}
                        </div>
                        {(r.current_role || r.company) && <div className="text-[13px]" style={{ color: '#6E6E73', marginTop: 2 }}>{r.current_role}{r.current_role && r.company ? ' — ' : ''}{r.company}</div>}
                        {r.location && <div className="text-[12px]" style={{ color: '#86868B' }}>{r.location}</div>}
                      </div>

                      {/* ── CRM PROPERTIES ── */}
                      {row.contact_id && (
                        <div className="grid grid-cols-2 lg:grid-cols-4" style={{ gap: '10px 12px', marginBottom: 16, padding: '12px 16px', background: '#F8F9FB', borderRadius: 10, border: '1px solid #EDEDF0' }}>
                          <div>
                            <div className="text-[12px] font-medium" style={{ color: '#86868B', marginBottom: 4 }}>Professional Role</div>
                            <MultiChips values={row._professionalRole || []} options={PROFESSIONAL_ROLES} onChange={v => setCrmProp(row.id, 'professionalRole', v)} />
                          </div>
                          <div>
                            <div className="text-[12px] font-medium" style={{ color: '#86868B', marginBottom: 4 }}>LUBU Relationship</div>
                            <MultiChips values={row._lubuRelationship || []} options={LUBU_RELATIONSHIPS} onChange={v => setCrmProp(row.id, 'lubuRelationship', v)} />
                          </div>
                          <div>
                            <div className="text-[12px] font-medium" style={{ color: '#86868B', marginBottom: 4 }}>Fundraising</div>
                            <select value={row._fundraisingStatus || ''} onChange={e => setCrmProp(row.id, 'fundraisingStatus', e.target.value || null)} className="w-full h-[36px] rounded-lg px-2 text-[13px] outline-none bg-white border border-[#E5E5EA] text-[#1D1D1F]" onClick={e => e.stopPropagation()}>
                              <option value="">—</option>
                              {FUNDRAISING_STATUSES.map(s => <option key={s.value} value={s.value}>{s.value}</option>)}
                            </select>
                          </div>
                          <div>
                            <div className="text-[12px] font-medium" style={{ color: '#86868B', marginBottom: 4 }}>Sales Status</div>
                            <select value={row._salesStatus || ''} onChange={e => setCrmProp(row.id, 'salesStatus', e.target.value || null)} className="w-full h-[36px] rounded-lg px-2 text-[13px] outline-none bg-white border border-[#E5E5EA] text-[#1D1D1F]" onClick={e => e.stopPropagation()}>
                              <option value="">—</option>
                              {SALES_STATUSES.map(s => <option key={s.value} value={s.value}>{s.value}</option>)}
                            </select>
                          </div>
                        </div>
                      )}

                      {/* ── 2-COLUMN BENTO LAYOUT ── */}
                      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1px_1fr]" style={{ gap: 0 }}>

                        {/* ═ LEFT COLUMN ═ */}
                        <div style={{ paddingRight: 24 }}>

                          {/* ABOUT card */}
                          <div className="rounded-lg" style={{ background: '#F8F9FB', border: '1px solid #EDEDF0', padding: '12px 16px', marginBottom: 12 }}>
                            <div className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: '#86868B', marginBottom: 6 }}>About</div>
                            <p className="text-[13px] leading-[1.6]" style={{ color: '#1D1D1F' }} dangerouslySetInnerHTML={{ __html: md(summaryBody) }} />
                          </div>

                          {/* WHY RELEVANT card */}
                          {summaryAngle && (
                            <div className="rounded-lg" style={{ background: '#F0F4FF', border: '1px solid #D6E2FF', borderLeft: '3px solid #007AFF', padding: '12px 16px', marginBottom: 12 }}>
                              <div className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: '#5B7DB1', marginBottom: 6 }}>Why relevant for LUBU</div>
                              <p className="text-[13px] leading-[1.6]" style={{ color: '#1D1D1F' }} dangerouslySetInnerHTML={{ __html: md(summaryAngle) }} />
                            </div>
                          )}

                          {row._quality === 'partial' && <div className="px-3 py-2 rounded-lg text-[11px]" style={{ background: '#FFF8E1', color: '#F57F17', marginBottom: 10 }}>Limited results. Add more details.</div>}
                          {row._quality === 'empty' && <div className="px-3 py-2 rounded-lg text-[11px]" style={{ background: '#FFEBEE', color: '#C62828', marginBottom: 10 }}>Not enough info found.</div>}

                          {/* KEY POINTS */}
                          {tps.length > 0 && (row.status === 'completed' || row.status === 'saved_for_later') && <div style={{ marginTop: 16 }}>
                            <div className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: '#86868B', marginBottom: 8 }}>Key Points</div>
                            {tps.map((tp, i) => (
                              <label key={i} className="flex items-start gap-2 cursor-pointer" style={{ marginBottom: 5 }}>
                                <input type="checkbox" checked={tp.checked} onChange={() => toggleTP(row.id, i)} className="mt-[3px] w-[14px] h-[14px] rounded-sm accent-[#007AFF] shrink-0" />
                                <span className="text-[13px]" style={{ color: tp.checked ? '#1D1D1F' : '#AEAEB2', textDecoration: tp.checked ? 'none' : 'line-through' }}><span className="font-semibold">{tp.title}</span> — {tp.text} <span className="text-[9px]" style={{ color: '#AEAEB2' }}>({tp.source})</span></span>
                              </label>))}
                          </div>}

                          {/* Custom points */}
                          {(row.status === 'completed' || row.status === 'saved_for_later') && <>
                            {(row._customPoints || []).map((cp, i) => (
                              <label key={`cp-${i}`} className="flex items-start gap-2 cursor-pointer" style={{ marginBottom: 5 }}>
                                <input type="checkbox" checked={cp.checked} onChange={() => toggleCustomPoint(row.id, i)} className="mt-[3px] w-[14px] h-[14px] rounded-sm accent-[#007AFF] shrink-0" />
                                <span className="text-[13px] flex-1" style={{ color: cp.checked ? '#1D1D1F' : '#AEAEB2', textDecoration: cp.checked ? 'none' : 'line-through' }}><span className="font-semibold">Custom</span> — {cp.text} <span className="text-[9px]" style={{ color: '#AEAEB2' }}>(user)</span></span>
                                <button onClick={(e) => { e.preventDefault(); removeCustomPoint(row.id, i); }} className="text-[10px] shrink-0 hover:underline" style={{ color: '#AEAEB2' }}>×</button>
                              </label>
                            ))}
                            <AddCustomPointInput onAdd={(text) => addCustomPoint(row.id, text)} />
                          </>}

                          {/* Read-only talking points (saved/processed) */}
                          {tps.length > 0 && (row.status === 'saved' || row.status === 'processed') && <div style={{ marginTop: 16 }}>
                            <div className="text-[11px] font-bold uppercase tracking-[0.06em]" style={{ color: '#86868B', marginBottom: 8 }}>Key Points</div>
                            {tps.map((tp, i) => (
                              <div key={i} className="text-[13px]" style={{ marginBottom: 3 }}><span className="font-semibold">{tp.title}</span> — {tp.text}</div>))}
                          </div>}
                        </div>

                        {/* ═ SEPARATOR ═ */}
                        <div style={{ background: '#E5E5EA' }} />

                        {/* ═ RIGHT COLUMN ═ */}
                        <div style={{ paddingLeft: 24 }} className="space-y-4">

                          {/* Message Config (pre-draft) */}
                          {(row.status === 'completed' || row.status === 'saved_for_later') && (
                            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #E5E5EA', background: '#fff' }}>
                              <div className="px-4 py-3" style={{ borderBottom: '1px solid #F0F0F0' }}>
                                <span className="text-[13px] font-semibold" style={{ color: '#1D1D1F' }}>Message Settings</span>
                              </div>
                              <div className="p-4">
                                <div className="flex items-center gap-2 flex-wrap" style={{ marginBottom: 10 }}>
                                  <div className="flex items-center gap-1.5"><Switch checked={row._warmIntro || false} onCheckedChange={v => setConf(row.id, 'warmIntro', v)} className="scale-[0.55]" /><span className="text-[12px]" style={{ color: '#86868B' }}>Warm</span>{row._warmIntro && <input value={row._introducer || ''} onChange={e => setConf(row.id, 'introducer', e.target.value)} placeholder="by..." className="h-7 rounded px-2 text-[12px] bg-[#F5F5F7] border-0 outline-none" style={{ width: 100 }} />}</div>
                                  {[{ k: 'Deck', f: 'attachDeck', u: settings?.deck_url }, { k: '1-Pager', f: 'attachPager', u: settings?.one_pager_url }].map(d => <button key={d.k} onClick={() => d.u && setConf(row.id, d.f, !row[`_${d.f}`])} className="h-7 px-2.5 rounded-md text-[12px] font-medium" style={{ background: row[`_${d.f}`] ? '#007AFF12' : '#F0F0F0', color: row[`_${d.f}`] ? '#007AFF' : '#AEAEB2', opacity: d.u ? 1 : 0.35 }}>{d.k}</button>)}
                                </div>
                                <div style={{ marginBottom: 12 }}>
                                  <span className="text-[10px] font-medium" style={{ color: '#AEAEB2' }}>Additional guidance</span>
                                  <textarea value={row._additionalInstructions || ''} onChange={e => setConf(row.id, 'additionalInstructions', e.target.value)} placeholder="e.g. write in Italian, keep it short, mention UCLA research..." rows={1} className="w-full mt-1 rounded-lg px-3 py-1.5 text-[12px] outline-none resize-none bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] text-[#1D1D1F]" style={{ minHeight: 28 }} />
                                </div>
                                <div className="flex items-center gap-2">
                                  {row._quality !== 'empty' && <button onClick={() => processRow(row.id)} className="h-[36px] px-6 rounded-lg text-[13px] font-semibold text-white" style={{ background: '#007AFF' }}>Process & Generate</button>}
                                  {row._quality !== 'empty' && <button onClick={() => saveForLater(row.id)} className="h-[36px] px-4 rounded-lg text-[13px] font-medium" style={{ border: '1px solid #E5E5EA', color: '#6E6E73' }}>Later</button>}
                                  <button onClick={() => dismiss(row.id)} className="h-[36px] px-3 text-[13px] font-medium" style={{ color: '#AEAEB2', background: 'none', border: 'none' }}>Dismiss</button>
                                </div>
                              </div>
                            </div>
                          )}

                          {/* LinkedIn Card */}
                          {(row._drafts || row._generating) && (
                            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #E5E5EA', background: '#fff' }}>
                              <div className="px-4 py-3 flex items-center justify-between" style={{ borderBottom: '1px solid #F0F0F0' }}>
                                <div className="flex items-center gap-3">
                                  <span className="text-[13px] font-semibold" style={{ color: '#1D1D1F' }}>LinkedIn</span>
                                  <div className="flex gap-1">
                                    <button onClick={() => setLiTab(p => ({ ...p, [row.id]: 'draft' }))} className="text-[11px] font-medium px-2.5 py-0.5 rounded-md" style={activeTab === 'draft' ? { background: '#007AFF', color: '#fff' } : { background: '#F5F5F7', color: '#86868B' }}>Draft</button>
                                    <button onClick={() => setLiTab(p => ({ ...p, [row.id]: 'stats' }))} className="text-[11px] font-medium px-2.5 py-0.5 rounded-md" style={activeTab === 'stats' ? { background: '#007AFF', color: '#fff' } : { background: '#F5F5F7', color: '#86868B' }}>Quick Stats</button>
                                  </div>
                                </div>
                                {activeTab === 'draft' && <span className="text-[11px] tabular-nums" style={{ fontFamily: '"SF Mono", ui-monospace, monospace', color: row._generating ? '#86868B' : (row._drafts?.linkedin_message?.length || 0) > 300 ? '#FF3B30' : '#34C759' }}>{row._generating ? '...' : row._drafts ? `${row._drafts.linkedin_message.length}/300` : ''}</span>}
                              </div>
                              <div className="p-4">
                                {activeTab === 'draft' && <>
                                  {row._generating && (<div style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14 }}><MessageSpinner /></div>)}
                                  {!row._generating && row._drafts && (<div><div className="relative whitespace-pre-wrap" style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.55, color: '#1D1D1F', maxHeight: 240, overflowY: 'auto' }}>{row._drafts.linkedin_message}<RegenBtn onClick={() => regenerateDrafts(row.id)} /></div><div className="flex items-center flex-wrap" style={{ marginTop: 8, gap: 8 }}>
                                    <ActionBtn label="Copy" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(row._drafts!.linkedin_message); toast.success("Copied"); }} />
                                    {r.linkedin_url && <ActionBtn label="Copy + Open LinkedIn" variant="primary" onClick={async () => { await navigator.clipboard.writeText(row._drafts!.linkedin_message); window.open(r.linkedin_url!, '_blank'); toast.success("Copied & opened"); setRows(p => p.map(rr => rr.id === row.id ? { ...rr, _liSent: true } : rr)); fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.id, li_sent: 1 }) }); if (row.contact_id) fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.contact_id, linkedin_sent: true, linkedin_sent_at: new Date().toISOString(), status: 'reached_out' }) }); console.log('[Sent] LinkedIn marked sent'); }} />}
                                    <MarkSentBtn contactId={row.contact_id} researchId={row.id} channel="linkedin" already={row._liSent} onSent={() => setRows(p => p.map(rr => rr.id === row.id ? { ...rr, _liSent: true } : rr))} />
                                  </div></div>)}
                                </>}
                                {activeTab === 'stats' && (
                                  <div className="space-y-2" style={{ fontFamily: '"SF Mono", ui-monospace, monospace', fontSize: 12, color: '#6E6E73' }}>
                                    {row._usage?.source_details?.linkedin?.provider && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Provider</span><span style={{ color: '#1D1D1F' }}>{row._usage.source_details.linkedin.provider}</span></div>}
                                    {row._liProfile?.bio && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Bio length</span><span style={{ color: '#1D1D1F' }}>{row._liProfile.bio.length} chars</span></div>}
                                    {row._liProfile?.experience && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Experience</span><span style={{ color: '#1D1D1F' }}>{row._liProfile.experience.length} entries</span></div>}
                                    {row._liProfile?.education && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Education</span><span style={{ color: '#1D1D1F' }}>{row._liProfile.education.length} entries</span></div>}
                                    {row._liProfile?.publications && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Publications</span><span style={{ color: '#1D1D1F' }}>{row._liProfile.publications.length}</span></div>}
                                    {row._usage && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Research time</span><span style={{ color: '#1D1D1F' }}>{row._usage.total_time || '—'}s</span></div>}
                                    {row._usage && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Cost</span><span style={{ color: '#1D1D1F' }}>${row._usage.estimated_cost?.toFixed(3) || '—'}</span></div>}
                                    {r.confidence && <div className="flex justify-between"><span style={{ color: '#86868B' }}>Confidence</span><span style={{ color: r.confidence === 'high' ? '#2E7D32' : r.confidence === 'medium' ? '#F57F17' : '#8E8E93', fontWeight: 600 }}>{r.confidence.toUpperCase()}</span></div>}
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Email Card */}
                          {(row._drafts || row._generating) && (
                            <div className="rounded-xl overflow-hidden" style={{ border: '1px solid #E5E5EA', background: '#fff' }}>
                              <div className="px-4 py-3" style={{ borderBottom: '1px solid #F0F0F0' }}>
                                <span className="text-[13px] font-semibold" style={{ color: '#1D1D1F' }}>Email</span>
                              </div>
                              <div className="p-4">
                                {row._generating && (<div><SubjectSkeleton /><div style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14 }}><MessageSpinner /></div></div>)}
                                {!row._generating && row._drafts && (<div><div className="text-[13px] font-semibold" style={{ background: '#F2F2F4', borderRadius: 6, padding: '8px 14px', marginBottom: 8 }}>{row._drafts.email_subject}</div><div className="relative whitespace-pre-wrap" style={{ background: '#F8F8FA', border: '1px solid #EEEEEE', borderRadius: 8, padding: 14, fontSize: 13, lineHeight: 1.55, color: '#1D1D1F', maxHeight: 240, overflowY: 'auto' }}>{row._drafts.email_body}<RegenBtn onClick={() => regenerateDrafts(row.id)} /></div><div className="flex items-center flex-wrap" style={{ marginTop: 8, gap: 8 }}>
                                  <ActionBtn label="Copy" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(`Subject: ${row._drafts!.email_subject}\n\n${row._drafts!.email_body}`); toast.success("Copied"); }} />
                                  {r.email_found ? (
                                    <ActionBtn label="Create Gmail Draft" variant="primary" onClick={async () => {
                                      try {
                                        const resp = await fetch("/api/gmail-draft", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ to: r.email_found, subject: row._drafts!.email_subject, body: row._drafts!.email_body }) });
                                        if (resp.ok) {
                                          toast.success("Gmail draft created", { action: { label: "Open Gmail", onClick: () => window.open('https://mail.google.com/#drafts', '_blank') } });
                                          setRows(p => p.map(rr => rr.id === row.id ? { ...rr, _emSent: true } : rr));
                                          fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.id, em_sent: 1 }) });
                                          if (row.contact_id) fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.contact_id, email_sent: true, email_sent_at: new Date().toISOString(), status: 'reached_out' }) });
                                          console.log('[Sent] Email marked sent');
                                        } else {
                                          const err = await resp.json().catch(() => ({}));
                                          toast.error(err.error || "Failed to create draft");
                                        }
                                      } catch { toast.error("Gmail draft failed"); }
                                    }} />
                                  ) : (
                                    <span className="text-[12px] italic" style={{ color: '#86868B' }}>No email found</span>
                                  )}
                                  <MarkSentBtn contactId={row.contact_id} researchId={row.id} channel="email" already={row._emSent} onSent={() => setRows(p => p.map(rr => rr.id === row.id ? { ...rr, _emSent: true } : rr))} />
                                </div></div>)}
                              </div>
                            </div>
                          )}

                        </div>
                      </div>

                      {/* ── REVISION INPUT (full-width, after messages) ── */}
                      {row._drafts && !row._generating && <RevisionInput onRevise={(text) => reviseDrafts(row.id, text)} />}

                      {/* ── BOTTOM META LINE ── */}
                      {row._usage && (
                        <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #F0F0F0' }}>
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <div className="flex items-center gap-1.5 flex-wrap" style={{ fontFamily: '"SF Mono", ui-monospace, monospace', fontSize: 11, color: '#86868B' }}>
                              {/* Confidence pill */}
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase" style={{ background: r.confidence === 'high' ? '#2E7D32' : r.confidence === 'medium' ? '#F5A623' : '#8E8E93', color: '#fff' }}>{(r.confidence || 'N/A').toUpperCase()}</span>
                              {/* Category pill */}
                              {(row.status === 'completed' || row.status === 'saved_for_later') ? (
                                <Select value={cat} onValueChange={v => v && setConf(row.id, 'category', v)}><SelectTrigger className="h-5 rounded-full px-2 text-[10px] font-bold border-0 shrink-0 uppercase" style={{ background: (co?.color || '#8E8E93') + '14', color: co?.color || '#8E8E93', width: 'auto', minWidth: 0 }}><SelectValue /></SelectTrigger><SelectContent>{CATS.map(c => <SelectItem key={c.value} value={c.value}><span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full" style={{ background: c.color }} />{c.short}</span></SelectItem>)}</SelectContent></Select>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full uppercase" style={{ background: (co?.color || '#8E8E93') + '14', color: co?.color || '#8E8E93' }}>{co?.short || cat}</span>
                              )}
                              <span style={{ color: '#D1D1D6' }}>·</span>
                              <span>{row._usage.model}</span>
                              <span style={{ color: '#D1D1D6' }}>·</span>
                              <span>{row._usage.input_tokens?.toLocaleString()}/{row._usage.output_tokens?.toLocaleString()} tok</span>
                              <span style={{ color: '#D1D1D6' }}>·</span>
                              <span>${row._usage.estimated_cost?.toFixed(3)}</span>
                              {row._usage.total_time && <><span style={{ color: '#D1D1D6' }}>·</span><span>{row._usage.total_time}s</span></>}
                            </div>
                            <SrcBadges sd={row._usage?.source_details} />
                          </div>

                          {/* ── EXPANDABLE LOG ── */}
                          {(row._log || []).length > 0 && (
                            <details open={false} style={{ marginTop: 8 }}>
                              <summary className="cursor-pointer text-[11px] font-medium flex items-center gap-1" style={{ color: '#86868B' }}>
                                <svg className="w-3 h-3 transition-transform" style={{ transform: 'rotate(0deg)' }} fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                                Full log ({(row._log || []).length} entries)
                              </summary>
                              <div className="mt-2"><LogBlock log={row._log || []} /></div>
                            </details>
                          )}
                        </div>
                      )}
                    </div>
                  );})()}

                  {/* Failed */}
                  {row.status === 'failed' && <div className="py-3 text-[13px]" style={{ color: '#FF3B30' }}>{row.error_message || 'Failed'} <button onClick={() => dismiss(row.id)} className="ml-2 text-[12px] hover:underline" style={{ color: '#86868B' }}>Dismiss</button></div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* ═ FOOTER ═ */}
      <div className="flex items-center justify-between py-3 mt-1" style={{ borderTop: '1px solid #F0F0F0' }}>
        <div className="flex gap-1">{(['today', 'week', 'all'] as const).map(f => <button key={f} onClick={() => setFilter(f)} className="px-3 py-1 text-[11px] font-semibold rounded-full" style={{ background: filter === f ? '#007AFF' : 'transparent', color: filter === f ? '#fff' : '#86868B' }}>{f === 'today' ? 'Today' : f === 'week' ? 'Week' : 'All'}</button>)}</div>
        <div className="text-[11px]" style={{ color: '#86868B' }}>{stats.today} researched{stats.generating > 0 ? ` · ${stats.generating} gen` : ''}{stats.ready > 0 ? <> · <a href="/contacts" style={{ color: '#007AFF', fontWeight: 600 }}>{stats.ready} ready</a></> : ''}</div>
      </div>
    </div>
  );
}
