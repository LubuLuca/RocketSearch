"use client";

import { useState, useEffect, useCallback } from "react";
import { toast } from "sonner";
import { useSession } from "next-auth/react";
import type { ResearchResult, ContactCategory, Settings, TalkingPoint } from "@/lib/types";
import ContactModal, { type RowData } from "@/components/ContactModal";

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

type Row = RowData;

function SrcDots({ sd, r }: { sd: any; r: any }) {
  const liGoogleFallback = sd?.linkedin?.provider === 'google_fallback';
  return <div className="flex gap-[3px]">{[{ k: 'HS', s: sd?.hubspot?.searched, f: sd?.hubspot?.found, c: '#AF52DE' }, { k: 'GM', s: sd?.gmail?.searched, f: sd?.gmail?.found, c: '#FF3B30' }, { k: 'LI', s: sd?.linkedin?.searched, f: sd?.linkedin?.found, c: liGoogleFallback ? '#F5A623' : '#0A66C2' }, { k: 'G', s: sd?.web?.searched ?? true, f: sd?.web?.found ?? true, c: '#34C759' }].map(x => <span key={x.k} title={`${x.k}: ${!r ? '...' : x.s === false ? 'skip' : x.f ? (x.k === 'LI' && liGoogleFallback ? '~ (Google fallback)' : '\u2713') : '\u2717'}`} className="w-[7px] h-[7px] rounded-full" style={{ background: !r ? '#D1D1D6' : x.s === false ? '#E5E5EA' : x.f ? x.c : '#D1D1D6' }} />)}</div>;
}

// ─── Main ────────────────────────────────────────────────
export default function OutreachPage() {
  const [name, setName] = useState(""); const [company, setCompany] = useState(""); const [li, setLi] = useState(""); const [email, setEmail] = useState(""); const [ctx, setCtx] = useState(""); const [showCtx, setShowCtx] = useState(false); const [searching, setSearching] = useState(false);
  const { data: authSession } = useSession(); const [validError, setValidError] = useState(false);
  const [intOn, setIntOn] = useState(false); const [extOn, setExtOn] = useState(true); const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); try { const si = sessionStorage.getItem('lubu_int'); const se = sessionStorage.getItem('lubu_ext'); if (si !== null) setIntOn(si === 'true'); if (se !== null) setExtOn(se === 'true'); } catch {} }, []);
  useEffect(() => { if (mounted) { try { sessionStorage.setItem('lubu_int', String(intOn)); sessionStorage.setItem('lubu_ext', String(extOn)); } catch {} } }, [intOn, extOn, mounted]);

  const [rows, setRows] = useState<Row[]>([]);
  const [modalContactId, setModalContactId] = useState<number | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [filter, setFilter] = useState<'today' | 'week' | 'all'>('today');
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
          let checkedMap: Record<string, boolean> | null = null;
          if (r.tp_checked) { try { checkedMap = JSON.parse(r.tp_checked as any); } catch {} }
          r._tps = (r._research!.talking_points || []).map((tp: any) => {
            const key = `${tp.title || 'Info'}|${tp.text}`;
            const persisted = checkedMap?.[key];
            return { title: tp.title || 'Info', text: tp.text, source: (tp.source || 'web') as any, type: (tp.type || 'fact') as any, checked: persisted !== undefined ? persisted : true };
          });
        } catch {}
      }

      if (ex?._tps) { r._tps = ex._tps; }
      if (!ex?._customPoints && r.custom_points) { try { const parsed = JSON.parse(r.custom_points as any); r._customPoints = Array.isArray(parsed) ? parsed.map((cp: any) => typeof cp === 'string' ? { text: cp, checked: true } : cp) : []; } catch {} }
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
      if (!ex?._liSent && r.li_sent) { r._liSent = true; }
      if (!ex?._emSent && r.em_sent) { r._emSent = true; }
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

  // ── Load contact data when modal opens ──
  useEffect(() => {
    if (!modalContactId) return;
    const row = rows.find(r => r.id === modalContactId);
    if (!row || row._drafts || row._generating) return;
    if (row.contact_id) {
      fetch(`/api/contacts?search=`).then(r => r.json()).then((contacts: any[]) => {
        const contact = contacts.find((c: any) => c.id === row.contact_id);
        if (contact) {
          setRows(p => p.map(r => {
            if (r.id !== modalContactId) return r;
            const updates: any = {};
            if (contact.linkedin_message || contact.email_body) {
              updates._drafts = { linkedin_message: contact.linkedin_message || '', email_subject: contact.email_subject || '', email_body: contact.email_body || '' };
            }
            if (!r._professionalRole && contact.professional_role) { try { updates._professionalRole = JSON.parse(contact.professional_role); } catch { updates._professionalRole = []; } }
            if (!r._lubuRelationship && contact.lubu_relationship) { try { updates._lubuRelationship = JSON.parse(contact.lubu_relationship); } catch { updates._lubuRelationship = []; } }
            if (r._fundraisingStatus === undefined && contact.fundraising_status) { updates._fundraisingStatus = contact.fundraising_status; }
            if (r._salesStatus === undefined && contact.sales_status) { updates._salesStatus = contact.sales_status; }
            return Object.keys(updates).length > 0 ? { ...r, ...updates } : r;
          }));
        }
      }).catch(() => {});
    }
  }, [modalContactId]);

  // ── Research ──
  const doResearch = async () => { if (!canResearch(name, email, li)) { setValidError(true); setTimeout(() => setValidError(false), 1500); return; } let resolvedName = name; if (!resolvedName && li) { resolvedName = extractNameFromLinkedIn(li) || ''; setName(resolvedName); } setSearching(true); const initName = resolvedName || email || (li ? `LI: ${li.split('/in/')[1]?.replace(/\/$/, '').slice(-20) || ''}` : 'Unknown'); let entryId: number; try { const res = await fetch("/api/research-history", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ person_name: initName, company, input_data: JSON.stringify({ name: resolvedName, company, li, email, ctx }), status: 'researching' }) }); entryId = (await res.json()).id; } catch { toast.error("Failed"); setSearching(false); return; }
    setRows(prev => [{ id: entryId, person_name: initName, company, input_data: '', research_result: null, status: 'researching', is_expanded: 0, error_message: null, created_at: new Date().toISOString(), contact_id: null, research_model: null, research_cost: 0, tokens_in: 0, tokens_out: 0, _log: [] } as Row, ...prev]); setModalContactId(entryId);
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

  const saveForLater = (id: number) => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'saved_for_later' }) }); setRows(p => p.map(r => r.id === id ? { ...r, status: 'saved_for_later' } : r)); toast.success("Saved"); };
  const dismiss = (id: number) => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'dismissed' }) }); setRows(p => p.filter(r => r.id !== id)); if (modalContactId === id) setModalContactId(null); toast("Dismissed", { action: { label: "Undo", onClick: () => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'completed', is_expanded: 1 }) }); refresh(); } } }); };

  const toggleTP = (id: number, i: number) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = r._tps?.map((t, j) => j === i ? { ...t, checked: !t.checked } : t) || [];
      const checkedMap: Record<string, boolean> = {};
      for (const tp of updated) { checkedMap[`${tp.title}|${tp.text}`] = tp.checked; }
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, tp_checked: JSON.stringify(checkedMap) }) });
      return { ...r, _tps: updated };
    }));
  };

  const setConf = (id: number, k: string, v: any) => {
    setRows(p => p.map(r => {
      if (r.id !== id) return r;
      const updated = { ...r, [`_${k}`]: v };
      const controls = {
        category: updated._category, warmIntro: updated._warmIntro, introducer: updated._introducer,
        attachDeck: updated._attachDeck, attachPager: updated._attachPager, additionalInstructions: updated._additionalInstructions,
      };
      fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, user_controls: JSON.stringify(controls) }) });
      return updated;
    }));
  };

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
        if (data.usage?.estimated_cost) {
          fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, draft_cost: data.usage.estimated_cost, draft_model: data.usage.model }) });
        }
        setRows(p => p.map(r => r.id === id ? { ...r, _generating: false, _drafts: data, _draftUsage: data.usage, _log: [...(r._log || []), ...dLog.map((l: any) => ({ elapsed: parseFloat(l.time) || 0, message: l.message }))] } : r)); return true;
      } else { setRows(p => p.map(r => r.id === id ? { ...r, _generating: false } : r)); return false; }
    } catch { setRows(p => p.map(r => r.id === id ? { ...r, _generating: false } : r)); return false; }
  };

  const regenerateDrafts = async (id: number) => {
    toast.success("Regenerating...");
    const ok = await callDraftAPI(id);
    if (ok) toast.success("Messages regenerated"); else toast.error("Failed");
  };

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

  const deleteRow = async (id: number) => {
    const row = rows.find(r => r.id === id); const rName = row?.person_name || 'contact'; const contactId = row?.contact_id;
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: 'dismissed' }) });
    if (contactId) fetch(`/api/contacts?id=${contactId}`, { method: "DELETE" });
    setRows(p => p.filter(r => r.id !== id)); if (modalContactId === id) setModalContactId(null);
    toast(`Deleted ${rName}`, { action: { label: "Undo", onClick: () => { fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, status: row?.status || 'completed', is_expanded: 1 }) }); if (contactId) fetch(`/api/contacts?id=${contactId}&undo=true`, { method: "DELETE" }); refresh(); } }, duration: 5000 });
  };

  const markLiSent = (id: number) => {
    const row = rows.find(r => r.id === id);
    setRows(p => p.map(rr => rr.id === id ? { ...rr, _liSent: true } : rr));
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, li_sent: 1 }) });
    if (row?.contact_id) fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.contact_id, linkedin_sent: true, linkedin_sent_at: new Date().toISOString(), status: 'reached_out' }) });
  };

  const markEmSent = (id: number) => {
    const row = rows.find(r => r.id === id);
    setRows(p => p.map(rr => rr.id === id ? { ...rr, _emSent: true } : rr));
    fetch("/api/research-history", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, em_sent: 1 }) });
    if (row?.contact_id) fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.contact_id, email_sent: true, email_sent_at: new Date().toISOString(), status: 'reached_out' }) });
  };

  const visible = rows.filter(r => r.status !== 'dismissed');
  const modalRow = modalContactId ? rows.find(r => r.id === modalContactId) : null;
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
        <button onClick={() => setIntOn(!intOn)} title="HubSpot + Gmail" className="h-7 px-2 rounded text-[10px] font-bold shrink-0 uppercase tracking-wider" style={{ background: intOn ? '#5856D618' : '#F0F0F0', color: intOn ? '#5856D6' : '#AEAEB2', border: intOn ? '1px solid #5856D640' : '1px solid transparent' }}>Int{intOn ? ' \u2713' : ''}</button>
        <button onClick={() => setExtOn(!extOn)} title="LinkedIn + Google" className="h-7 px-2 rounded text-[10px] font-bold shrink-0 uppercase tracking-wider" style={{ background: extOn ? '#007AFF12' : '#F0F0F0', color: extOn ? '#007AFF' : '#AEAEB2', border: extOn ? '1px solid #007AFF30' : '1px solid transparent' }}>Ext{extOn ? ' \u2713' : ''}</button>
        <button onClick={() => setShowCtx(!showCtx)} className="h-9 w-9 flex items-center justify-center rounded-lg shrink-0" style={{ background: '#F5F5F7', color: showCtx ? '#007AFF' : '#AEAEB2' }}><svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showCtx ? "M6 18L18 6M6 6l12 12" : "M12 4v16m8-8H4"} /></svg></button>
        <button onClick={doResearch} disabled={searching} className="h-9 px-5 rounded-lg text-[14px] font-semibold text-white shrink-0 disabled:opacity-50" style={{ background: '#007AFF' }}>{searching ? "..." : "Research"}</button>
        {showCtx && <textarea value={ctx} onChange={e => setCtx(e.target.value)} placeholder="Additional context..." rows={2} className="w-full rounded-lg px-3 py-2 text-[13px] outline-none resize-none bg-[#F5F5F7] border border-transparent focus:border-[#007AFF] text-[#1D1D1F] mt-1" />}
        {validError && <span className="text-[11px] text-[#FF3B30] w-full">Enter a name, email, or LinkedIn URL</span>}
      </div>

      {/* ═ TABLE ═ */}
      <div className="mt-1">
        <div className="grid items-center text-[10px] font-semibold uppercase sticky top-[104px] z-30" style={{ gridTemplateColumns: GRID, background: '#F5F5F7', color: '#86868B', height: 36, borderBottom: '1px solid #E5E5EA', letterSpacing: '1.2px', fontFamily: '"DM Sans", sans-serif' }}>
          <div></div><div className="px-2">Searched</div><div className="px-2">Contacted</div><div className="px-2">Type</div><div className="px-2">Name</div><div className="px-2">Company</div><div className="px-2">Role</div><div className="text-center">LI</div><div className="text-center">EM</div><div className="text-center">Src</div><div></div>
        </div>

        {visible.length === 0 && <div className="py-20 text-center text-[14px]" style={{ color: '#AEAEB2' }}>Research your first prospect above</div>}

        {visible.map((row) => {
          const r = row._research;
          const hasDrafts = !!row._drafts;
          const cat = row._category || r?.suggested_category || 'other';
          const co = CM[cat];

          return (
            <div
              key={row.id}
              onClick={() => setModalContactId(row.id)}
              className="group grid items-center cursor-pointer transition-colors duration-150 hover:bg-[#F3F4F6]"
              style={{ gridTemplateColumns: GRID, height: 52, borderBottom: '1px solid #F0F0F0', fontFamily: '"DM Sans", sans-serif' }}
            >
              <div className="flex justify-center">
                {row.status === 'researching' ? <span className="w-3 h-3 rounded-full border-2 border-[#007AFF] border-t-transparent animate-spin" /> : row.status === 'completed' || row.status === 'saved_for_later' ? <span className="w-[10px] h-[10px] rounded-full animate-pulse" style={{ background: '#007AFF' }} /> : row.status === 'saved' ? <span className="w-[10px] h-[10px] rounded-full animate-pulse" style={{ background: '#7C3AED' }} /> : row.status === 'processed' ? <span className="w-[10px] h-[10px] rounded-full" style={{ background: '#34C759' }} /> : row.status === 'failed' ? <span className="w-[10px] h-[10px] rounded-full" style={{ background: '#FF3B30' }} /> : <span className="w-[10px] h-[10px] rounded-full" style={{ background: '#D1D1D6' }} />}
              </div>
              <div className="px-2 text-[12px] tabular-nums" style={{ color: '#86868B', fontFamily: '"DM Mono", ui-monospace, monospace' }}>{relTime(row.created_at)}</div>
              <div className="px-2 text-[12px] tabular-nums" style={{ color: '#AEAEB2', fontFamily: '"DM Mono", ui-monospace, monospace' }}>{'\u2014'}</div>
              <div className="px-2">{(() => { const lr = row._lubuRelationship; const typeLabel = lr && lr.length > 0 ? lr[0] : (co?.short || cat); const typeColor = lr && lr.length > 0 ? '#3B5998' : (co?.color || '#8E8E93'); return <span className="text-[10px] font-bold px-1.5 py-[2px] rounded-sm uppercase" style={{ background: typeColor + '14', color: typeColor }}>{typeLabel}</span>; })()}</div>
              <div className="px-2 text-[14px] font-semibold truncate" style={{ color: '#1D1D1F' }}>{row.person_name || '...'}</div>
              <div className="px-2 text-[13px] truncate" style={{ color: '#6E6E73' }}>{r?.company || row.company || '\u2014'}</div>
              <div className="px-2 text-[13px] truncate" style={{ color: '#86868B' }}>{r?.current_role || '\u2014'}</div>
              <div className="text-center text-[12px]" title="LinkedIn">{row._liSent ? <span style={{ color: '#34C759' }}>{'\u2713'}</span> : hasDrafts ? <span style={{ color: '#007AFF' }}>{'\u25CF'}</span> : <span style={{ color: '#D1D1D6' }}>{'\u25CB'}</span>}</div>
              <div className="text-center text-[12px]" title="Email">{row._emSent ? <span style={{ color: '#34C759' }}>{'\u2713'}</span> : hasDrafts ? <span style={{ color: '#007AFF' }}>{'\u25CF'}</span> : <span style={{ color: '#D1D1D6' }}>{'\u25CB'}</span>}</div>
              <div className="flex justify-center"><SrcDots sd={row._usage?.source_details} r={r} /></div>
              <div className="flex justify-center"><button onClick={(e) => { e.stopPropagation(); if (confirm(`Delete ${row.person_name || 'this contact'}?`)) deleteRow(row.id); }} className="w-6 h-6 flex items-center justify-center rounded-md opacity-0 group-hover:opacity-100 hover:bg-[#FF3B3010] transition-all" style={{ color: '#AEAEB2' }} title="Delete"><svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button></div>
            </div>
          );
        })}
      </div>

      {/* ═ FOOTER ═ */}
      <div className="flex items-center justify-between py-3 mt-1" style={{ borderTop: '1px solid #F0F0F0' }}>
        <div className="flex gap-1">{(['today', 'week', 'all'] as const).map(f => <button key={f} onClick={() => setFilter(f)} className="px-3 py-1 text-[11px] font-semibold rounded-full" style={{ background: filter === f ? '#007AFF' : 'transparent', color: filter === f ? '#fff' : '#86868B' }}>{f === 'today' ? 'Today' : f === 'week' ? 'Week' : 'All'}</button>)}</div>
        <div className="text-[11px]" style={{ color: '#86868B' }}>{stats.today} researched{stats.generating > 0 ? ` \u00B7 ${stats.generating} gen` : ''}{stats.ready > 0 ? <> {'\u00B7'} <a href="/contacts" style={{ color: '#007AFF', fontWeight: 600 }}>{stats.ready} ready</a></> : ''}</div>
      </div>

      {/* ═ MODAL ═ */}
      {modalRow && (
        <ContactModal
          row={modalRow}
          settings={settings}
          onClose={() => setModalContactId(null)}
          onProcess={processRow}
          onSaveForLater={saveForLater}
          onDismiss={(id) => { dismiss(id); setModalContactId(null); }}
          onDelete={(id) => { deleteRow(id); setModalContactId(null); }}
          onToggleTP={toggleTP}
          onSetConf={setConf}
          onAddCustomPoint={addCustomPoint}
          onRemoveCustomPoint={removeCustomPoint}
          onToggleCustomPoint={toggleCustomPoint}
          onSetCrmProp={setCrmProp}
          onRegenerate={regenerateDrafts}
          onRevise={reviseDrafts}
          onMarkLiSent={markLiSent}
          onMarkEmSent={markEmSent}
        />
      )}
    </div>
  );
}
