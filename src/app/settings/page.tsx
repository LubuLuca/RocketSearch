"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { signIn, signOut, useSession } from "next-auth/react";
import type { Settings } from "@/lib/types";

interface ModelOption {
  id: string;
  name: string;
  input: string;
  output: string;
  desc: string;
  badge?: string;
}

interface ModelGroup {
  provider: string;
  providerNote?: string;
  models: ModelOption[];
}

interface PromptTemplate {
  key: string;
  label: string;
  category: string;
  value: string;
  default_value: string;
  description: string;
  updated_at: string;
}

const RESEARCH_MODELS: ModelGroup[] = [
  {
    provider: "Google Gemini",
    providerNote: "Recommended for research — cheapest",
    models: [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", input: "$0.15", output: "$0.60", desc: "Smarter than 2.0, still very cheap.", badge: "RECOMMENDED" },
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", input: "$1.25", output: "$10.00", desc: "Most capable Gemini. Overkill for research." },
    ],
  },
  {
    provider: "Anthropic Claude",
    providerNote: "More expensive, use if Gemini unavailable",
    models: [
      { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5", input: "$1.00", output: "$5.00", desc: "Fast Claude model. 10x more expensive than Gemini Flash." },
      { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", input: "$3.00", output: "$15.00", desc: "Expensive for research. Use only if needed." },
    ],
  },
];

const WRITING_MODELS: ModelGroup[] = [
  {
    provider: "Anthropic Claude",
    providerNote: "Recommended for writing",
    models: [
      { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", input: "$3.00", output: "$15.00", desc: "Best balance of quality and cost for writing.", badge: "RECOMMENDED" },
      { id: "claude-opus-4-6", name: "Claude Opus 4.6", input: "$5.00", output: "$25.00", desc: "Best quality writing. Use for high-value targets." },
      { id: "claude-sonnet-4-5-20250514", name: "Claude Sonnet 4.5", input: "$3.00", output: "$15.00", desc: "Previous generation. May be unavailable." },
      { id: "claude-haiku-4-5-20251001", name: "Claude Haiku 4.5", input: "$1.00", output: "$5.00", desc: "Cheapest Claude. Acceptable writing quality." },
    ],
  },
  {
    provider: "Google Gemini",
    models: [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", input: "$0.15", output: "$0.60", desc: "Very cheap but lower writing quality than Claude." },
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", input: "$1.25", output: "$10.00", desc: "Good writing quality at lower cost than Claude." },
    ],
  },
];

// Variables available for each template type
const TEMPLATE_VARIABLES: Record<string, string[]> = {
  research_discovery: ['name', 'company', 'linkedin_section', 'company_line', 'company_suffix', 'disambig_hint', 'company_search_line'],
  research_synthesis_a: ['data_context'],
  research_synthesis_b: ['name', 'role', 'company', 'evidence_lines'],
  draft_linkedin: ['sender_context', 'tone_style', 'company_context', 'category_blurb', 'writing_instructions', 'name', 'role', 'company', 'email_line', 'about', 'why_relevant_section', 'talking_points_section', 'warm_intro_section', 'ask_default', 'linkedin_char_limit'],
  draft_email: ['sender_context', 'tone_style', 'company_context', 'category_blurb', 'writing_instructions', 'name', 'role', 'company', 'email_line', 'about', 'why_relevant_section', 'talking_points_section', 'warm_intro_section', 'deck_section', 'pager_section', 'deck_url', 'pager_url', 'ask_default', 'email_max_lines'],
};

// Sidebar navigation structure
const SIDEBAR_SECTIONS = [
  {
    group: 'GLOBAL',
    items: [
      { key: 'tone_style', label: 'Tone' },
      { key: 'sender_context', label: 'Sender' },
      { key: 'company_context', label: 'Company' },
      { key: '_defaults', label: 'Defaults' },
    ],
  },
  {
    group: 'RESEARCH',
    items: [
      { key: 'research_discovery', label: 'Discovery' },
      { key: 'research_synthesis_a', label: 'Synthesis' },
      { key: 'research_synthesis_b', label: 'Points' },
    ],
  },
  {
    group: 'OUTREACH',
    items: [
      { key: 'draft_linkedin', label: 'LinkedIn' },
      { key: 'draft_email', label: 'Email' },
    ],
  },
  {
    group: 'CATEGORIES',
    items: [
      { key: '_cat_investor_health', label: 'Inv-Health' },
      { key: '_cat_investor_consumer', label: 'Inv-Cons' },
      { key: '_cat_sales_pt', label: 'Sales PT' },
      { key: '_cat_partnership', label: 'Partner' },
      { key: '_cat_research', label: 'Research' },
      { key: '_cat_advisor', label: 'Advisor' },
      { key: '_cat_other', label: 'Other' },
    ],
  },
  {
    group: 'DOCS',
    items: [
      { key: '_docs', label: 'Links' },
      { key: '_signature', label: 'Signature' },
    ],
  },
];

function ModelSelector({ groups, selected, onSelect }: { groups: ModelGroup[]; selected: string; onSelect: (id: string) => void }) {
  return (
    <div className="space-y-5">
      {groups.map((group) => (
        <div key={group.provider}>
          <div className="flex items-center gap-2 mb-2">
            <h4 className="text-[12px] font-semibold text-[#86868B] uppercase tracking-wide">{group.provider}</h4>
            {group.providerNote && <span className="text-[10px] text-[#86868B]">— {group.providerNote}</span>}
          </div>
          <div className="space-y-2">
            {group.models.map((m) => {
              const isSelected = selected === m.id;
              return (
                <button
                  key={m.id}
                  onClick={() => onSelect(m.id)}
                  className={`w-full text-left p-3.5 rounded-xl border-2 transition-all duration-150 ${
                    isSelected ? "border-[#007AFF] bg-[#007AFF]/[0.03]" : "border-[#E5E5EA] bg-white hover:border-[#D2D2D7]"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-semibold text-[#1D1D1F]">{m.name}</span>
                      {m.badge && (
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                          m.badge === "RECOMMENDED" ? "bg-[#007AFF]/10 text-[#007AFF]" : "bg-[#34C759]/10 text-[#248A3D]"
                        }`}>{m.badge}</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-[#86868B]" style={{ fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace' }}>
                        {m.input} in / {m.output} out
                      </span>
                      {isSelected && (
                        <svg className="w-5 h-5 text-[#007AFF] shrink-0" fill="currentColor" viewBox="0 0 20 20">
                          <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                        </svg>
                      )}
                    </div>
                  </div>
                  <p className="text-[12px] text-[#86868B] mt-1">{m.desc}</p>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function VariableChip({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="text-[11px] px-2 py-[2px] rounded cursor-pointer transition-colors"
      style={{ background: '#F0F4FF', color: '#007AFF' }}
      onMouseEnter={e => (e.currentTarget.style.background = '#E0EAFF')}
      onMouseLeave={e => (e.currentTarget.style.background = '#F0F4FF')}
      title={`Insert {{${name}}}`}
    >
      {`{{${name}}}`}
    </button>
  );
}

function PromptEditor({
  template,
  variables,
  onSave,
  onReset,
}: {
  template: PromptTemplate;
  variables?: string[];
  onSave: (key: string, value: string) => Promise<void>;
  onReset: (key: string) => Promise<void>;
}) {
  const [value, setValue] = useState(template.value);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setValue(template.value);
    setDirty(false);
    setSaved(false);
  }, [template.key, template.value]);

  const handleChange = (v: string) => {
    setValue(v);
    setDirty(v !== template.value);
    setSaved(false);
  };

  const handleSave = async () => {
    setSaving(true);
    await onSave(template.key, value);
    setSaving(false);
    setDirty(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleReset = async () => {
    await onReset(template.key);
    setValue(template.default_value);
    setDirty(false);
  };

  const insertVariable = (varName: string) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const insert = `{{${varName}}}`;
    const newVal = value.substring(0, start) + insert + value.substring(end);
    handleChange(newVal);
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(start + insert.length, start + insert.length);
    }, 0);
  };

  // Auto-resize
  const lineCount = value.split('\n').length;
  const rows = Math.max(3, Math.min(20, lineCount + 1));

  return (
    <div>
      <h3 className="text-[16px] font-semibold" style={{ color: '#1D1D1F' }}>{template.label}</h3>
      <p className="text-[13px] mt-0.5 mb-3" style={{ color: '#86868B' }}>{template.description}</p>
      <textarea
        ref={textareaRef}
        value={value}
        onChange={e => handleChange(e.target.value)}
        rows={rows}
        className="w-full rounded-lg px-3 py-2.5 text-[13px] outline-none resize-y"
        style={{
          fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
          border: '1px solid #E5E5E5',
          borderRadius: 8,
          padding: 12,
          minHeight: 80,
          maxHeight: 400,
          color: '#1D1D1F',
          background: '#fff',
        }}
      />
      {variables && variables.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-2">
          <span className="text-[10px] font-medium self-center mr-1" style={{ color: '#AEAEB2' }}>Variables:</span>
          {variables.map(v => (
            <VariableChip key={v} name={v} onClick={() => insertVariable(v)} />
          ))}
        </div>
      )}
      <div className="flex items-center justify-end gap-2 mt-3">
        {saved && <span className="text-[12px] font-medium" style={{ color: '#34C759' }}>Saved</span>}
        {value !== template.default_value && (
          <button
            onClick={handleReset}
            className="text-[13px] font-medium px-3 py-1.5"
            style={{ color: '#86868B', background: 'none', border: 'none' }}
          >
            Reset to default
          </button>
        )}
        {dirty && (
          <button
            onClick={handleSave}
            disabled={saving}
            className="text-[13px] font-semibold px-4 py-1.5 rounded-lg text-white"
            style={{ background: '#007AFF' }}
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loading, setLoading] = useState(true);
  const debounceRef = useRef<NodeJS.Timeout | null>(null);
  const { data: session } = useSession();
  const [connections, setConnections] = useState<{
    hubspot: { connected: boolean };
    gmail: { connected: boolean; email: string | null };
    anthropic: { connected: boolean };
    gemini: { connected: boolean };
    apify: { connected: boolean };
    brightdata: { connected: boolean };
  } | null>(null);
  const [analytics, setAnalytics] = useState<any>(null);
  const [analyticsRange, setAnalyticsRange] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [activeKey, setActiveKey] = useState('tone_style');

  useEffect(() => {
    fetch("/api/settings").then((r) => r.json()).then((d) => { setSettings(d); setLoading(false); }).catch(() => { toast.error("Failed to load settings"); setLoading(false); });
  }, []);

  useEffect(() => {
    fetch("/api/connections").then((r) => r.json()).then((data) => { setConnections(data); }).catch(() => {});
  }, [session]);

  useEffect(() => {
    fetch(`/api/analytics?range=${analyticsRange}`).then(r => r.json()).then(setAnalytics).catch(() => {});
  }, [analyticsRange]);

  useEffect(() => {
    fetch("/api/prompt-templates").then(r => r.json()).then(data => {
      setTemplates(data.templates || []);
    }).catch(() => {});
  }, []);

  const saveSettings = useCallback(async (updated: Partial<Settings>) => {
    try {
      await fetch("/api/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updated) });
      toast.success("Settings saved", { duration: 1500 });
    } catch { toast.error("Failed to save settings"); }
  }, []);

  const handleChange = useCallback((field: keyof Settings, value: string) => {
    setSettings((prev) => (prev ? { ...prev, [field]: value } : prev));
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { saveSettings({ [field]: value }); }, 500);
  }, [saveSettings]);

  const handleBlur = useCallback((field: keyof Settings, value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    saveSettings({ [field]: value });
  }, [saveSettings]);

  const saveTemplate = async (key: string, value: string) => {
    await fetch("/api/prompt-templates", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, value }) });
    setTemplates(prev => prev.map(t => t.key === key ? { ...t, value } : t));
    toast.success("Template saved", { duration: 1500 });
  };

  const resetTemplate = async (key: string) => {
    await fetch("/api/prompt-templates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
    const t = templates.find(t => t.key === key);
    if (t) {
      setTemplates(prev => prev.map(tp => tp.key === key ? { ...tp, value: tp.default_value } : tp));
    }
    toast.success("Reset to default", { duration: 1500 });
  };

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-8 py-8 space-y-8">
        <h1 className="text-[22px] font-semibold text-[#1D1D1F]">Settings</h1>
        {[1, 2, 3].map((i) => (
          <div key={i} className="apple-card space-y-4">
            <Skeleton className="h-6 w-48 rounded-lg skeleton-shimmer" />
            <Skeleton className="h-32 w-full rounded-lg skeleton-shimmer" />
          </div>
        ))}
      </div>
    );
  }
  if (!settings) return null;

  const getTemplate = (key: string) => templates.find(t => t.key === key);

  // Render content for the active sidebar item
  const renderContent = () => {
    // Special views
    if (activeKey === '_defaults') {
      const charLimit = getTemplate('linkedin_char_limit');
      const maxLines = getTemplate('email_max_lines');
      const askDef = getTemplate('ask_default');
      return (
        <div>
          <h3 className="text-[16px] font-semibold" style={{ color: '#1D1D1F' }}>Defaults</h3>
          <p className="text-[13px] mt-0.5 mb-4" style={{ color: '#86868B' }}>Numeric limits and default values</p>
          <div className="space-y-4">
            {[
              { t: charLimit, label: 'LinkedIn character limit' },
              { t: maxLines, label: 'Email max lines' },
              { t: askDef, label: 'Default ask' },
            ].map(({ t, label }) => t && (
              <DefaultField key={t.key} label={label} template={t} onSave={saveTemplate} onReset={resetTemplate} />
            ))}
          </div>
        </div>
      );
    }

    if (activeKey.startsWith('_cat_')) {
      const cat = activeKey.replace('_cat_', '');
      const catLabel = cat.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
      const blurbT = getTemplate(`blurb_${cat}`);
      const instrT = getTemplate(`instructions_${cat}`);
      return (
        <div>
          <h3 className="text-[16px] font-semibold" style={{ color: '#1D1D1F' }}>{catLabel}</h3>
          <p className="text-[13px] mt-0.5 mb-4" style={{ color: '#86868B' }}>Blurb and writing instructions for {catLabel} outreach</p>
          {blurbT && (
            <div className="mb-6">
              <PromptEditor template={blurbT} onSave={saveTemplate} onReset={resetTemplate} />
            </div>
          )}
          {instrT && (
            <div>
              <PromptEditor template={instrT} onSave={saveTemplate} onReset={resetTemplate} />
            </div>
          )}
        </div>
      );
    }

    if (activeKey === '_docs') {
      return (
        <div>
          <h3 className="text-[16px] font-semibold" style={{ color: '#1D1D1F' }}>Document Links</h3>
          <p className="text-[13px] mt-0.5 mb-4" style={{ color: '#86868B' }}>URLs optionally included in outreach emails</p>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="deck_url" className="text-[13px] font-medium text-[#1D1D1F]">Pitch Deck URL</Label>
              <Input id="deck_url" type="url" placeholder="https://..." value={settings.deck_url} onChange={(e) => handleChange("deck_url", e.target.value)} onBlur={(e) => handleBlur("deck_url", e.target.value)} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[15px] bg-white" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="one_pager_url" className="text-[13px] font-medium text-[#1D1D1F]">One-Pager URL</Label>
              <Input id="one_pager_url" type="url" placeholder="https://..." value={settings.one_pager_url} onChange={(e) => handleChange("one_pager_url", e.target.value)} onBlur={(e) => handleBlur("one_pager_url", e.target.value)} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[15px] bg-white" />
            </div>
          </div>
        </div>
      );
    }

    if (activeKey === '_signature') {
      return (
        <SignatureEditor
          value={(settings as any).email_signature || ''}
          onSave={(html) => {
            setSettings((prev) => (prev ? { ...prev, email_signature: html } : prev));
            saveSettings({ email_signature: html } as any);
          }}
        />
      );
    }

    // Regular template editor
    const t = getTemplate(activeKey);
    if (!t) return <div className="text-[13px]" style={{ color: '#AEAEB2' }}>Template not found</div>;
    return <PromptEditor template={t} variables={TEMPLATE_VARIABLES[activeKey]} onSave={saveTemplate} onReset={resetTemplate} />;
  };

  const ConnectionRow = ({ label, connected, detail, action }: { label: string; connected: boolean; detail: string; action?: React.ReactNode }) => (
    <div className="flex items-center justify-between p-4 rounded-xl bg-[#FAFAFA]">
      <div className="flex items-center gap-3">
        <div className={`w-2.5 h-2.5 rounded-full ${connected ? "bg-[#34C759]" : "bg-[#FF3B30]"}`} />
        <div>
          <span className="text-[14px] font-medium text-[#1D1D1F]">{label}</span>
          <p className="text-[12px] text-[#86868B]">{detail}</p>
        </div>
      </div>
      {action || (
        <span className={`text-[12px] font-medium px-2.5 py-0.5 rounded-full ${connected ? "bg-[#34C759]/10 text-[#248A3D]" : "bg-[#FF3B30]/10 text-[#FF3B30]"}`}>
          {connected ? "Active" : "Not configured"}
        </span>
      )}
    </div>
  );

  return (
    <div className="max-w-4xl mx-auto px-8 py-8 space-y-8">
      <div>
        <h1 className="text-[22px] font-semibold text-[#1D1D1F]">Settings</h1>
        <p className="text-[13px] text-[#86868B] mt-0.5">Configure connections, AI models, and outreach templates</p>
      </div>

      {/* Connections */}
      <div className="apple-card">
        <div className="mb-5">
          <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Connections</h2>
          <p className="text-[13px] text-[#86868B] mt-1">API keys and integrations</p>
        </div>
        <div className="space-y-3">
          <ConnectionRow label="Anthropic" connected={connections?.anthropic?.connected ?? false} detail={connections?.anthropic?.connected ? "Connected" : "ANTHROPIC_API_KEY is missing or still a placeholder. Edit .env.local with your real key from console.anthropic.com"} />
          <ConnectionRow label="Gemini" connected={connections?.gemini?.connected ?? false} detail={connections?.gemini?.connected ? "Connected" : "Add GEMINI_API_KEY to .env.local (free at aistudio.google.com)"} />
          <ConnectionRow label="HubSpot" connected={connections?.hubspot?.connected ?? false} detail={connections?.hubspot?.connected ? "Connected" : "Add HUBSPOT_ACCESS_TOKEN to .env.local"} />
          <ConnectionRow
            label="Gmail"
            connected={!!session?.user}
            detail={session?.user?.email ? `Connected as ${session.user.email}` : "Sign in to search emails and create drafts"}
            action={session?.user ? (
              <button onClick={() => signOut()} className="text-[12px] font-medium text-[#FF3B30] hover:underline">Disconnect</button>
            ) : (
              <button onClick={() => signIn("google")} className="text-[12px] font-medium px-3 py-1.5 bg-[#007AFF] text-white rounded-lg hover:bg-[#0066D6] transition-colors">Connect Gmail</button>
            )}
          />
          <ConnectionRow
            label="Apify (LinkedIn — primary)"
            connected={connections?.apify?.connected ?? false}
            detail={connections?.apify?.connected ? "Configured — primary LinkedIn provider" : "Add APIFY_API_KEY to .env.local"}
          />
          <ConnectionRow
            label="Bright Data (LinkedIn — fallback)"
            connected={connections?.brightdata?.connected ?? false}
            detail={connections?.brightdata?.connected ? "Configured — fallback provider" : "Add BRIGHTDATA_API_KEY to .env.local"}
          />
        </div>
      </div>

      {/* Usage & Cost Analytics */}
      <div className="apple-card">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Usage & Costs</h2>
            <p className="text-[13px] text-[#86868B] mt-1">Provider spend and contact economics</p>
          </div>
          <div className="flex gap-1">
            {(['today', '7d', '30d', 'all'] as const).map(r => (
              <button key={r} onClick={() => setAnalyticsRange(r)} className="px-2.5 py-1 text-[11px] font-semibold rounded-full" style={{ background: analyticsRange === r ? '#007AFF' : '#F5F5F7', color: analyticsRange === r ? '#fff' : '#86868B' }}>{r === 'today' ? 'Today' : r === '7d' ? '7D' : r === '30d' ? '30D' : 'All'}</button>
            ))}
          </div>
        </div>
        {analytics ? (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: 'Total Spend', value: `$${analytics.total_cost?.toFixed(3)}` },
                { label: 'Contacts', value: analytics.contact_count },
                { label: 'Avg / Contact', value: `$${analytics.avg_per_contact?.toFixed(3)}` },
                { label: 'Avg / Outreach', value: `$${analytics.avg_per_outreach?.toFixed(3)}` },
              ].map(s => (
                <div key={s.label} className="rounded-lg p-3" style={{ background: '#F8F9FB' }}>
                  <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#86868B' }}>{s.label}</div>
                  <div className="text-[20px] font-bold mt-1" style={{ color: '#1D1D1F' }}>{s.value}</div>
                </div>
              ))}
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider mb-3" style={{ color: '#86868B' }}>Provider Breakdown</div>
              <div className="space-y-2">
                {(['gemini', 'anthropic', 'apify', 'brightdata'] as const).map(key => {
                  const p = analytics.providers?.[key] || { cost: 0, calls: 0, label: key };
                  const colors: Record<string, string> = { gemini: '#34C759', anthropic: '#AF52DE', apify: '#007AFF', brightdata: '#FF9500' };
                  return (
                    <div key={key} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full" style={{ background: colors[key] }} />
                        <span className="text-[13px]" style={{ color: '#1D1D1F' }}>{p.label}</span>
                        <span className="text-[11px]" style={{ color: '#AEAEB2' }}>{p.calls} {p.calls === 1 ? 'call' : 'calls'}</span>
                      </div>
                      <span className="text-[13px] font-medium tabular-nums" style={{ color: p.cost > 0 ? '#1D1D1F' : '#AEAEB2' }}>${p.cost?.toFixed(3)}</span>
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="flex items-center justify-between text-[12px] pt-3" style={{ borderTop: '1px solid #F0F0F0', color: '#86868B' }}>
              <span>{analytics.contact_count} researched</span>
              <span>{analytics.processed_count} outreach generated</span>
            </div>
          </div>
        ) : (
          <div className="text-[13px]" style={{ color: '#AEAEB2' }}>Loading analytics...</div>
        )}
      </div>

      {/* Research Model */}
      <div className="apple-card">
        <div className="mb-5">
          <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Research Model</h2>
          <p className="text-[13px] text-[#86868B] mt-1">Used for web search and data gathering. Choose a fast, cheap model.</p>
        </div>
        <ModelSelector
          groups={RESEARCH_MODELS}
          selected={settings.research_model}
          onSelect={(id) => { setSettings((p) => p ? { ...p, research_model: id } : p); saveSettings({ research_model: id } as any); }}
        />
      </div>

      {/* Writing Model */}
      <div className="apple-card">
        <div className="mb-5">
          <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Writing Model</h2>
          <p className="text-[13px] text-[#86868B] mt-1">Used for synthesizing research and writing personalized outreach. Quality matters here.</p>
        </div>
        <ModelSelector
          groups={WRITING_MODELS}
          selected={settings.writing_model}
          onSelect={(id) => { setSettings((p) => p ? { ...p, writing_model: id } : p); saveSettings({ writing_model: id } as any); }}
        />
      </div>

      {/* ═ PROMPT TEMPLATES ═ */}
      <div className="apple-card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{ padding: '20px 24px', borderBottom: '1px solid #F0F0F0' }}>
          <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Prompt Templates</h2>
          <p className="text-[13px] text-[#86868B] mt-1">Edit the AI prompts and parameters used across the pipeline</p>
        </div>
        <div className="flex" style={{ minHeight: 400 }}>
          {/* Sidebar */}
          <div className="shrink-0" style={{ width: 200, background: '#FAFAFA', borderRight: '1px solid #F0F0F0' }}>
            {SIDEBAR_SECTIONS.map((section) => (
              <div key={section.group}>
                <div className="text-[10px] font-bold uppercase tracking-[0.08em] px-4 pt-4 pb-1" style={{ color: '#AEAEB2' }}>
                  {section.group}
                </div>
                {section.items.map((item) => {
                  const isActive = activeKey === item.key;
                  return (
                    <button
                      key={item.key}
                      onClick={() => setActiveKey(item.key)}
                      className="w-full text-left text-[13px] px-4 py-2 transition-colors"
                      style={{
                        color: isActive ? '#1D1D1F' : '#6E6E73',
                        fontWeight: isActive ? 600 : 400,
                        background: isActive ? '#F0F0F5' : 'transparent',
                        borderLeft: isActive ? '3px solid #007AFF' : '3px solid transparent',
                      }}
                      onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = '#F0F0F5'; }}
                      onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Content */}
          <div className="flex-1" style={{ padding: 24 }}>
            {renderContent()}
          </div>
        </div>
      </div>
    </div>
  );
}

function SignatureEditor({
  value,
  onSave,
}: {
  value: string;
  onSave: (html: string) => void;
}) {
  const editorRef = useRef<HTMLDivElement>(null);
  const [showHtml, setShowHtml] = useState(false);
  const [htmlSource, setHtmlSource] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);
  const loadedRef = useRef(false);

  // Load value into editor when it arrives from the API
  useEffect(() => {
    if (value && !loadedRef.current) {
      loadedRef.current = true;
      setHtmlSource(value);
      if (editorRef.current) {
        editorRef.current.innerHTML = value;
      }
    }
  }, [value]);

  const execCmd = (cmd: string, val?: string) => {
    document.execCommand(cmd, false, val);
    editorRef.current?.focus();
  };

  const handleInput = () => {
    const html = editorRef.current?.innerHTML || '';
    setHtmlSource(html);
    setDirty(true);
    setSaved(false);
  };

  const handlePaste = () => {
    setTimeout(() => {
      handleInput();
    }, 0);
  };

  const doSave = () => {
    const html = showHtml ? htmlSource : (editorRef.current?.innerHTML || '');
    onSave(html);
    setDirty(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  const handleHtmlSourceChange = (newHtml: string) => {
    setHtmlSource(newHtml);
    setDirty(true);
    setSaved(false);
  };

  const switchToVisual = () => {
    if (editorRef.current) {
      editorRef.current.innerHTML = htmlSource;
    }
    setShowHtml(false);
  };

  const ToolbarBtn = ({ cmd, icon, title, active }: { cmd: string; icon: React.ReactNode; title: string; active?: boolean }) => (
    <button
      onMouseDown={e => { e.preventDefault(); execCmd(cmd); }}
      title={title}
      className="w-7 h-7 flex items-center justify-center rounded transition-colors"
      style={{ color: active ? '#007AFF' : '#6E6E73', background: active ? '#007AFF12' : 'transparent' }}
      onMouseEnter={e => (e.currentTarget.style.background = '#F0F0F5')}
      onMouseLeave={e => (e.currentTarget.style.background = active ? '#007AFF12' : 'transparent')}
    >
      {icon}
    </button>
  );

  return (
    <div>
      <h3 className="text-[16px] font-semibold" style={{ color: '#1D1D1F' }}>Email Signature</h3>
      <p className="text-[13px] mt-0.5 mb-3" style={{ color: '#86868B' }}>
        Paste your signature from Gmail directly — formatting, images, and links are preserved
      </p>

      {/* Toolbar */}
      <div className="flex items-center gap-0.5 px-2 py-1.5 rounded-t-lg" style={{ border: '1px solid #E5E5E5', borderBottom: 'none', background: '#FAFAFA' }}>
        <ToolbarBtn cmd="bold" title="Bold" icon={<span className="text-[13px] font-bold">B</span>} />
        <ToolbarBtn cmd="italic" title="Italic" icon={<span className="text-[13px] italic">I</span>} />
        <ToolbarBtn cmd="underline" title="Underline" icon={<span className="text-[13px] underline">U</span>} />
        <div style={{ width: 1, height: 16, background: '#E5E5E5', margin: '0 4px' }} />
        <ToolbarBtn cmd="insertUnorderedList" title="Bullet list" icon={
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" /></svg>
        } />
        <button
          onMouseDown={e => {
            e.preventDefault();
            const url = prompt('Link URL:');
            if (url) execCmd('createLink', url);
          }}
          title="Insert link"
          className="w-7 h-7 flex items-center justify-center rounded transition-colors"
          style={{ color: '#6E6E73' }}
          onMouseEnter={e => (e.currentTarget.style.background = '#F0F0F5')}
          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" /></svg>
        </button>
        <button
          onMouseDown={e => { e.preventDefault(); execCmd('removeFormat'); }}
          title="Clear formatting"
          className="w-7 h-7 flex items-center justify-center rounded transition-colors"
          style={{ color: '#6E6E73' }}
          onMouseEnter={e => (e.currentTarget.style.background = '#F0F0F5')}
          onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
        >
          <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
        </button>

        <div className="flex-1" />

        <button
          onClick={() => showHtml ? switchToVisual() : setShowHtml(true)}
          className="text-[11px] font-medium px-2 py-0.5 rounded"
          style={{ color: showHtml ? '#fff' : '#86868B', background: showHtml ? '#007AFF' : 'transparent' }}
        >
          {showHtml ? 'Visual' : 'HTML'}
        </button>
      </div>

      {/* Editor */}
      {showHtml ? (
        <textarea
          value={htmlSource}
          onChange={e => handleHtmlSourceChange(e.target.value)}
          className="w-full rounded-b-lg px-3 py-3 text-[12px] outline-none resize-y"
          style={{
            fontFamily: 'ui-monospace, "SF Mono", Menlo, monospace',
            border: '1px solid #E5E5E5',
            minHeight: 150,
            color: '#1D1D1F',
            background: '#FEFEFE',
          }}
          rows={10}
        />
      ) : (
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          onInput={handleInput}
          onPaste={handlePaste}
          className="sig-editor w-full rounded-b-lg px-3 py-3 text-[14px] outline-none"
          style={{
            border: '1px solid #E5E5E5',
            minHeight: 150,
            color: '#1D1D1F',
            background: '#fff',
            lineHeight: 1.5,
            overflowY: 'auto',
          }}
        />
      )}

      <div className="flex items-center justify-between mt-3">
        <p className="text-[11px]" style={{ color: '#AEAEB2' }}>
          Tip: copy your signature from Gmail Settings and paste it here.
        </p>
        <div className="flex items-center gap-2">
          {saved && <span className="text-[12px] font-medium" style={{ color: '#34C759' }}>Saved</span>}
          {dirty && (
            <button onClick={doSave} className="text-[13px] font-semibold px-4 py-1.5 rounded-lg text-white" style={{ background: '#007AFF' }}>Save</button>
          )}
        </div>
      </div>
    </div>
  );
}

function DefaultField({
  label,
  template,
  onSave,
  onReset,
}: {
  label: string;
  template: PromptTemplate;
  onSave: (key: string, value: string) => Promise<void>;
  onReset: (key: string) => Promise<void>;
}) {
  const [value, setValue] = useState(template.value);
  const [dirty, setDirty] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setValue(template.value);
    setDirty(false);
  }, [template.key, template.value]);

  const handleSave = async () => {
    await onSave(template.key, value);
    setDirty(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="flex items-center justify-between gap-4">
      <label className="text-[13px] shrink-0" style={{ color: '#1D1D1F', width: 180 }}>{label}</label>
      <div className="flex items-center gap-2">
        <input
          value={value}
          onChange={e => { setValue(e.target.value); setDirty(e.target.value !== template.value); setSaved(false); }}
          onKeyDown={e => { if (e.key === 'Enter') handleSave(); }}
          className="h-[36px] rounded-lg px-3 text-[13px] text-right outline-none"
          style={{ width: 200, border: '1px solid #E5E5E5', color: '#1D1D1F', background: '#fff' }}
        />
        {dirty && <button onClick={handleSave} className="text-[12px] font-semibold" style={{ color: '#007AFF' }}>Save</button>}
        {saved && <span className="text-[12px]" style={{ color: '#34C759' }}>Saved</span>}
        {value !== template.default_value && !dirty && (
          <button onClick={() => onReset(template.key).then(() => { setValue(template.default_value); })} className="text-[11px]" style={{ color: '#86868B' }}>Reset</button>
        )}
      </div>
    </div>
  );
}
