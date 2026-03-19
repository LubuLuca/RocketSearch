"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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

  useEffect(() => {
    fetch("/api/settings").then((r) => r.json()).then((d) => { setSettings(d); setLoading(false); }).catch(() => { toast.error("Failed to load settings"); setLoading(false); });
  }, []);

  useEffect(() => {
    fetch("/api/connections").then((r) => r.json()).then((data) => { setConnections(data); }).catch(() => {});
  }, [session]);

  useEffect(() => {
    fetch(`/api/analytics?range=${analyticsRange}`).then(r => r.json()).then(setAnalytics).catch(() => {});
  }, [analyticsRange]);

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

  const OUTREACH_CATEGORIES = [
    { key: "investor_health", label: "Investor (Health)" },
    { key: "investor_consumer", label: "Investor (Consumer)" },
    { key: "sales_pt", label: "Sales (PT Clinic)" },
    { key: "partnership", label: "Partnership" },
    { key: "research", label: "Research" },
    { key: "advisor", label: "Advisor" },
    { key: "other", label: "Other" },
  ];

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
            {/* Summary cards */}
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

            {/* Provider breakdown — always show all 4 */}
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

            {/* Footer */}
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

      {/* Outreach Templates by Category */}
      {OUTREACH_CATEGORIES.map(({ key, label }) => (
        <div key={key} className="apple-card">
          <h2 className="text-[17px] font-semibold text-[#1D1D1F] mb-4">{label}</h2>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium text-[#86868B]">Company Blurb</Label>
              <Textarea rows={5} value={settings[`blurb_${key}`] || ''} onChange={(e) => handleChange(`blurb_${key}` as any, e.target.value)} onBlur={(e) => handleBlur(`blurb_${key}` as any, e.target.value)} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[14px] bg-white resize-none" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[12px] font-medium text-[#86868B]">Writing Instructions</Label>
              <Textarea rows={3} value={settings[`template_instructions_${key}`] || ''} onChange={(e) => handleChange(`template_instructions_${key}` as any, e.target.value)} onBlur={(e) => handleBlur(`template_instructions_${key}` as any, e.target.value)} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[14px] bg-white resize-none" />
            </div>
          </div>
        </div>
      ))}

      {/* Document Links */}
      <div className="apple-card">
        <div className="mb-6">
          <h2 className="text-[17px] font-semibold text-[#1D1D1F]">Document Links</h2>
          <p className="text-[13px] text-[#86868B] mt-1">URLs optionally included in outreach emails</p>
        </div>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="deck_url" className="text-[13px] font-medium text-[#1D1D1F]">Pitch Deck URL</Label>
            <Input id="deck_url" type="url" placeholder="https://..." value={settings.deck_url} onChange={(e) => handleChange("deck_url", e.target.value)} onBlur={(e) => handleBlur("deck_url", e.target.value)} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[15px] bg-white" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="one_pager_url" className="text-[13px] font-medium text-[#1D1D1F]">One-Pager URL</Label>
            <Input id="one_pager_url" type="url" placeholder="https://..." value={settings.one_pager_url} onChange={(e) => handleChange("one_pager_url", e.target.value)} onBlur={(e) => handleBlur("one_pager_url", e.target.value)} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[15px] bg-white" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="email_signature" className="text-[13px] font-medium text-[#1D1D1F]">Email Signature</Label>
            <p className="text-[11px] text-[#86868B]">Appended to Gmail drafts created from the outreach tool</p>
            <Textarea id="email_signature" placeholder="--&#10;Luca Buratto&#10;CEO, LUBU Technologies&#10;lubu.ai" value={(settings as any).email_signature || ''} onChange={(e) => handleChange("email_signature", e.target.value)} onBlur={(e) => handleBlur("email_signature", e.target.value)} rows={4} className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[13px] bg-white font-mono" />
          </div>
        </div>
      </div>
    </div>
  );
}
