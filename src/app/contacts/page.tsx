"use client";

import { useEffect, useState, useCallback } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import type { Contact, ContactCategory, ContactStatus } from "@/lib/types";

const STATUS_COLORS: Record<ContactStatus, string> = {
  not_contacted: "bg-[#8E8E93]/10 text-[#8E8E93]",
  reached_out: "bg-[#007AFF]/10 text-[#007AFF]",
  responded: "bg-[#34C759]/10 text-[#248A3D]",
  meeting_scheduled: "bg-[#30D158]/10 text-[#248A3D]",
  no_response: "bg-[#FF9500]/10 text-[#C93400]",
};

const STATUS_LABELS: Record<ContactStatus, string> = {
  not_contacted: "Not Contacted",
  reached_out: "Reached Out",
  responded: "Responded",
  meeting_scheduled: "Meeting Scheduled",
  no_response: "No Response",
};

const CATEGORY_COLORS: Record<string, string> = {
  investor_health: "bg-[#AF52DE]/15 text-[#AF52DE]",
  investor_consumer: "bg-[#7C3AED]/15 text-[#7C3AED]",
  sales_pt: "bg-[#007AFF]/15 text-[#007AFF]",
  partnership: "bg-[#5AC8FA]/15 text-[#0071A4]",
  research: "bg-[#5856D6]/15 text-[#5856D6]",
  advisor: "bg-[#FF9500]/15 text-[#C93400]",
  other: "bg-[#8E8E93]/15 text-[#8E8E93]",
  investor: "bg-[#AF52DE]/15 text-[#AF52DE]",
  sales: "bg-[#007AFF]/15 text-[#007AFF]",
  investment: "bg-[#AF52DE]/15 text-[#AF52DE]",
};

const CATEGORY_LABELS: Record<string, string> = {
  investor_health: "Investor (Health)",
  investor_consumer: "Investor (Consumer)",
  sales_pt: "Sales (PT)",
  partnership: "Partnership",
  research: "Research",
  advisor: "Advisor",
  other: "Other",
  investor: "Investor",
  sales: "Sales",
  investment: "Investor",
};

function relativeTime(dateStr: string | null): string {
  if (!dateStr) return "-";
  const diff = Date.now() - new Date(dateStr).getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  if (days === 0) return "today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

export default function ContactsPage() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [selectedContact, setSelectedContact] = useState<Contact | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const fetchContacts = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      if (statusFilter !== "all") params.set("status", statusFilter);

      const res = await fetch(`/api/contacts?${params}`);
      if (!res.ok) throw new Error();
      let data: Contact[] = await res.json();

      if (overdueOnly) {
        const now = new Date();
        data = data.filter(
          (c) => c.follow_up_due && new Date(c.follow_up_due) < now && c.status !== "responded" && c.status !== "meeting_scheduled"
        );
      }
      setContacts(data);
    } catch {
      toast.error("Failed to load contacts");
    } finally {
      setLoading(false);
    }
  }, [search, categoryFilter, statusFilter, overdueOnly]);

  useEffect(() => { fetchContacts(); }, [fetchContacts]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        document.getElementById("contact-search")?.focus();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  const handleStatusChange = async (id: number, status: ContactStatus) => {
    try {
      await fetch("/api/contacts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status }),
      });
      setContacts((prev) => prev.map((c) => (c.id === id ? { ...c, status } : c)));
      if (selectedContact?.id === id) setSelectedContact((prev) => prev ? { ...prev, status } : prev);
    } catch {
      toast.error("Failed to update status");
    }
  };

  const handleToggleSent = async (id: number, channel: "linkedin" | "email") => {
    const contact = contacts.find((c) => c.id === id);
    if (!contact) return;
    const now = new Date().toISOString();
    const field = channel === "linkedin" ? "linkedin_sent" : "email_sent";
    const dateField = channel === "linkedin" ? "linkedin_sent_at" : "email_sent_at";
    const newVal = !contact[field];
    const updateData: Record<string, unknown> = { id, [field]: newVal, [dateField]: newVal ? now : null };
    if (newVal) {
      updateData.status = "reached_out";
      if (channel === "email") {
        const followUp = new Date();
        followUp.setDate(followUp.getDate() + 7);
        updateData.follow_up_due = followUp.toISOString();
      }
    }
    try {
      await fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(updateData) });
      fetchContacts();
    } catch { toast.error("Failed to update"); }
  };

  const handleDelete = async (id: number) => {
    try {
      await fetch(`/api/contacts?id=${id}`, { method: "DELETE" });
      setContacts((prev) => prev.filter((c) => c.id !== id));
      toast.success("Contact deleted");
    } catch { toast.error("Failed to delete contact"); }
  };

  const handleNotesChange = async (id: number, notes: string) => {
    try {
      await fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, notes }) });
    } catch { toast.error("Failed to save notes"); }
  };

  const copyToClipboard = async (text: string, field: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
      toast.success("Copied");
    } catch { toast.error("Failed to copy"); }
  };

  // Copy and auto-mark as sent
  const copyAndMark = async (contactId: number, text: string, channel: "linkedin" | "email", field: string) => {
    await copyToClipboard(text, field);
    const now = new Date().toISOString();
    const data: Record<string, unknown> = { id: contactId, status: "reached_out" };
    if (channel === "linkedin") { data.linkedin_sent = true; data.linkedin_sent_at = now; }
    else { data.email_sent = true; data.email_sent_at = now; const f = new Date(); f.setDate(f.getDate() + 7); data.follow_up_due = f.toISOString(); }
    try {
      await fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
      toast.success(`${channel === "linkedin" ? "LinkedIn" : "Email"} marked as sent`, { action: { label: "Undo", onClick: async () => {
        await fetch("/api/contacts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: contactId, [channel === "linkedin" ? "linkedin_sent" : "email_sent"]: false, [channel === "linkedin" ? "linkedin_sent_at" : "email_sent_at"]: null }) });
        fetchContacts();
      }}});
      fetchContacts();
    } catch {}
  };

  const lastContact = (c: Contact): string | null => {
    const dates = [c.linkedin_sent_at, c.email_sent_at].filter(Boolean) as string[];
    if (dates.length === 0) return null;
    return dates.sort((a, b) => new Date(b).getTime() - new Date(a).getTime())[0];
  };

  if (loading) {
    return (
      <div className="px-8 py-8 space-y-4">
        <h1 className="text-[22px] font-semibold text-[#1D1D1F]">Contacts</h1>
        <div className="space-y-2">
          {[1, 2, 3, 4, 5].map((i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg skeleton-shimmer" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="px-8 py-8 space-y-6">
      <div>
        <h1 className="text-[22px] font-semibold text-[#1D1D1F]">Contacts</h1>
        <p className="text-[13px] text-[#86868B] mt-0.5">{contacts.length} total contacts</p>
      </div>

      {/* Filters */}
      <div className="flex gap-3 items-center flex-wrap">
        <div className="relative flex-1 min-w-[200px]">
          <Input
            id="contact-search"
            placeholder="Search contacts... (Cmd+K)"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="border-[#D2D2D7] rounded-lg px-3.5 py-2.5 text-[15px] bg-white"
          />
        </div>
        <Select value={categoryFilter} onValueChange={(v) => setCategoryFilter(v ?? "all")}>
          <SelectTrigger className="w-[150px] border-[#D2D2D7] rounded-lg px-3 py-2 text-[13px] bg-white">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
              <SelectItem key={k} value={k}>{v}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v ?? "all")}>
          <SelectTrigger className="w-[170px] border-[#D2D2D7] rounded-lg px-3 py-2 text-[13px] bg-white">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Statuses</SelectItem>
            {Object.entries(STATUS_LABELS).map(([k, v]) => (
              <SelectItem key={k} value={k}>{v}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Switch checked={overdueOnly} onCheckedChange={setOverdueOnly} />
          <Label className="text-[12px] text-[#86868B] whitespace-nowrap">Overdue only</Label>
        </div>
      </div>

      {/* Table */}
      {contacts.length === 0 ? (
        <div className="apple-card text-center py-16">
          <p className="text-[15px] text-[#86868B] mb-4">
            {search || categoryFilter !== "all" || statusFilter !== "all"
              ? "No contacts match your filters."
              : "No contacts yet. Start by researching someone on the Outreach page."}
          </p>
          {!search && categoryFilter === "all" && statusFilter === "all" && (
            <button
              onClick={() => (window.location.href = "/outreach")}
              className="px-5 py-2.5 bg-[#007AFF] hover:bg-[#0066D6] text-white text-[14px] font-medium rounded-lg transition-colors"
            >
              Go to Outreach
            </button>
          )}
        </div>
      ) : (
        <div className="bg-white rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.08)] overflow-hidden">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-[#FAFAFA]">
                <th className="text-left p-3.5 font-medium text-[#86868B] text-[12px] w-[80px]">Category</th>
                <th className="text-left p-3.5 font-medium text-[#86868B] text-[12px] w-[180px]">Name</th>
                <th className="text-left p-3.5 font-medium text-[#86868B] text-[12px] w-[140px]">Company</th>
                <th className="text-left p-3.5 font-medium text-[#86868B] text-[12px] w-[140px]">Role</th>
                <th className="text-left p-3.5 font-medium text-[#86868B] text-[12px] w-[100px]">Last Contact</th>
                <th className="text-center p-3.5 font-medium text-[#86868B] text-[12px] w-[50px]">LI</th>
                <th className="text-center p-3.5 font-medium text-[#86868B] text-[12px] w-[50px]">Email</th>
                <th className="text-center p-3.5 font-medium text-[#86868B] text-[12px] w-[50px]">Msgs</th>
                <th className="text-right p-3.5 font-medium text-[#86868B] text-[12px] w-[40px]"></th>
              </tr>
            </thead>
            <tbody>
              {contacts.map((contact, idx) => {
                return (
                  <tr
                    key={contact.id}
                    className={`cursor-pointer transition-colors duration-100 hover:bg-[#F0F0F5] ${idx % 2 === 1 ? "bg-[#FAFAFA]" : "bg-white"}`}
                    onClick={() => setSelectedContact(contact)}
                  >
                    <td className="p-3.5">
                      <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-medium ${CATEGORY_COLORS[contact.category]}`}>
                        {CATEGORY_LABELS[contact.category]}
                      </span>
                    </td>
                    <td className="p-3.5 font-medium text-[#1D1D1F]">
                      {contact.first_name} {contact.last_name}
                    </td>
                    <td className="p-3.5 text-[#86868B]">{contact.company || "\u2014"}</td>
                    <td className="p-3.5 text-[#86868B]">{contact.position || "\u2014"}</td>
                    <td className="p-3.5 text-[#86868B] text-[12px]">{relativeTime(lastContact(contact))}</td>
                    <td className="p-3.5 text-center">
                      {contact.linkedin_sent ? (
                        <span className="text-[#34C759] text-[13px]">&#10003;</span>
                      ) : (
                        <span className="text-[#D2D2D7] text-[13px]">&#9675;</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center">
                      {contact.email_sent ? (
                        <span className="text-[#34C759] text-[13px]">&#10003;</span>
                      ) : (
                        <span className="text-[#D2D2D7] text-[13px]">&#9675;</span>
                      )}
                    </td>
                    <td className="p-3.5 text-center text-[13px]">
                      {(contact as any).draft_status === 'ready' ? (
                        <span title="Messages ready" className="text-[#34C759]">&#10003;</span>
                      ) : (contact as any).draft_status === 'generating' ? (
                        <span title="Generating..." className="text-[#FF9500] animate-pulse">&#9679;</span>
                      ) : (contact as any).draft_status === 'failed' ? (
                        <span title="Failed" className="text-[#FF3B30]">&#10007;</span>
                      ) : (
                        <span className="text-[#C7C7CC]">\u2014</span>
                      )}
                    </td>
                    <td className="p-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <DropdownMenu>
                        <DropdownMenuTrigger className="inline-flex items-center justify-center h-7 w-7 rounded-lg hover:bg-[#F0F0F5] transition-colors duration-100">
                          <svg className="w-4 h-4 text-[#86868B]" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v.01M12 12v.01M12 19v.01" />
                          </svg>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {contact.linkedin_message && (
                            <DropdownMenuItem onClick={() => copyToClipboard(contact.linkedin_message!, `li-${contact.id}`)}>
                              {copiedField === `li-${contact.id}` ? "Copied" : "Copy LinkedIn Msg"}
                            </DropdownMenuItem>
                          )}
                          {contact.email_body && (
                            <DropdownMenuItem onClick={() => copyToClipboard(`Subject: ${contact.email_subject}\n\n${contact.email_body}`, `em-${contact.id}`)}>
                              {copiedField === `em-${contact.id}` ? "Copied" : "Copy Email"}
                            </DropdownMenuItem>
                          )}
                          {contact.linkedin_url && (
                            <DropdownMenuItem onClick={() => window.open(contact.linkedin_url!, "_blank", "noopener,noreferrer")}>
                              Open LinkedIn
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem className="text-[#FF3B30]" onClick={() => handleDelete(contact.id)}>
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Contact Detail Dialog */}
      <Dialog open={!!selectedContact} onOpenChange={(open) => !open && setSelectedContact(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto bg-white rounded-2xl p-0" style={{ maxWidth: 'min(90vw, 820px)', border: '1px solid #E5E5EA' }}>
          {selectedContact && (
            <div className="p-7">
              {/* Header */}
              <DialogHeader className="mb-0">
                <div className="flex items-start justify-between">
                  <div>
                    <DialogTitle className="text-[22px] font-bold" style={{ color: '#1D1D1F' }}>
                      {selectedContact.first_name} {selectedContact.last_name}
                    </DialogTitle>
                    <p className="text-[14px] mt-0.5" style={{ color: '#6E6E73' }}>
                      {selectedContact.position}{selectedContact.company ? ` · ${selectedContact.company}` : ""}
                      {selectedContact.location ? ` · ${selectedContact.location}` : ""}
                    </p>
                  </div>
                  <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-sm shrink-0 ${CATEGORY_COLORS[selectedContact.category] || 'bg-[#8E8E93]/15 text-[#8E8E93]'}`}>
                    {CATEGORY_LABELS[selectedContact.category] || selectedContact.category}
                  </span>
                </div>
                {/* Contact links */}
                <div className="flex items-center gap-4 mt-2 text-[13px]">
                  {selectedContact.email && <a href={`mailto:${selectedContact.email}`} style={{ color: '#007AFF' }}>{selectedContact.email}</a>}
                  {selectedContact.linkedin_url && <a href={selectedContact.linkedin_url} target="_blank" rel="noopener noreferrer" style={{ color: '#007AFF' }}>{selectedContact.linkedin_url.includes('linkedin.com') ? 'LinkedIn ↗' : 'Profile ↗'}</a>}
                </div>
              </DialogHeader>

              <div className="h-px bg-[#F0F0F0] my-5" />

              {/* Research Summary */}
              {selectedContact.research_summary && (
                <div className="mb-5">
                  <h4 className="text-[10px] font-bold uppercase tracking-[0.06em] mb-2" style={{ color: '#86868B' }}>Research Summary</h4>
                  <p className="text-[14px] leading-[1.65]" style={{ color: '#1D1D1F' }} dangerouslySetInnerHTML={{ __html: (selectedContact.research_summary || '').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em style="color:#6E6E73">$1</em>') }} />
                </div>
              )}

              {/* Talking Points (read-only) */}
              {selectedContact.talking_points && (() => {
                try {
                  const tps = JSON.parse(selectedContact.talking_points);
                  if (Array.isArray(tps) && tps.length > 0) {
                    return (
                      <div className="mb-5">
                        <h4 className="text-[10px] font-bold uppercase tracking-[0.06em] mb-2" style={{ color: '#86868B' }}>Talking Points</h4>
                        <div className="space-y-1">
                          {tps.map((tp: any, i: number) => {
                            // Support both old format (string) and new format (object with used flag)
                            const isObj = typeof tp === 'object' && tp !== null;
                            const text = isObj ? `${tp.title}: ${tp.text}` : String(tp);
                            const used = isObj ? tp.used !== false : true;
                            const isAngle = isObj && tp.type === 'angle';
                            return (
                              <div key={i} className="text-[13px] flex items-start gap-2" style={{ color: used ? '#1D1D1F' : '#AEAEB2', textDecoration: used ? 'none' : 'line-through' }}>
                                <span className="inline-block w-[6px] h-[6px] rounded-full mt-[6px] shrink-0" style={{ background: !used ? '#D1D1D6' : isAngle ? '#34C759' : '#007AFF' }} />
                                <span>{text}{isObj && tp.source ? <span className="text-[10px] ml-1" style={{ color: '#AEAEB2' }}>({tp.source})</span> : null}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  }
                } catch { return null; }
                return null;
              })()}

              <div className="h-px bg-[#F0F0F0] my-5" />

              {/* Messages */}
              <div>
                <h4 className="text-[10px] font-bold uppercase tracking-[0.06em] mb-3" style={{ color: '#86868B' }}>Messages</h4>

                {(selectedContact as any).draft_status === 'generating' && (
                  <div className="py-6 text-center text-[13px] animate-pulse" style={{ color: '#FF9500' }}>Generating messages...</div>
                )}

                {(selectedContact as any).draft_status === 'failed' && (
                  <div className="px-4 py-3 rounded-md text-[13px] mb-4" style={{ background: '#FEF2F2', color: '#FF3B30' }}>
                    Draft generation failed. <button className="ml-1 font-medium underline" style={{ color: '#007AFF' }}>Retry</button>
                  </div>
                )}

                {(selectedContact.linkedin_message || selectedContact.email_body) && (
                  <div className="grid md:grid-cols-2 gap-5">
                    {/* LinkedIn */}
                    {selectedContact.linkedin_message && (
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#86868B' }}>LinkedIn</span>
                          <span className="text-[10px]" style={{ fontFamily: 'ui-monospace, monospace', color: selectedContact.linkedin_message.length > 300 ? '#FF3B30' : '#34C759' }}>{selectedContact.linkedin_message.length}/300</span>
                        </div>
                        <div className="rounded-md p-3.5 text-[13px] leading-[1.55] whitespace-pre-wrap mb-2" style={{ background: '#F8F8FA' }}>
                          {selectedContact.linkedin_message}
                        </div>
                        <div className="flex gap-1.5">
                          <button onClick={() => copyAndMark(selectedContact.id, selectedContact.linkedin_message!, "linkedin", "detail-li")} className="text-[11px] font-medium px-2.5 py-1 rounded-md" style={{ background: copiedField === "detail-li" ? 'rgba(52,199,89,0.12)' : 'rgba(0,122,255,0.08)', color: copiedField === "detail-li" ? '#34C759' : '#007AFF' }}>
                            {copiedField === "detail-li" ? "Copied ✓" : "Copy & Mark Sent"}
                          </button>
                          {selectedContact.linkedin_url && (
                            <a href={selectedContact.linkedin_url} target="_blank" rel="noopener noreferrer" className="text-[11px] font-medium px-2.5 py-1 rounded-md" style={{ border: '1px solid #E5E5EA', color: '#6E6E73' }}>Open ↗</a>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Email */}
                    {selectedContact.email_body && (
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: '#86868B' }}>Email</span>
                        </div>
                        <div className="rounded-md px-3.5 py-2 mb-1.5 text-[13px] font-semibold" style={{ background: '#F0F0F5' }}>
                          {selectedContact.email_subject}
                        </div>
                        <div className="rounded-md p-3.5 text-[13px] leading-[1.55] whitespace-pre-wrap mb-2" style={{ background: '#F8F8FA' }}>
                          {selectedContact.email_body}
                        </div>
                        <button onClick={() => copyAndMark(selectedContact.id, `Subject: ${selectedContact.email_subject}\n\n${selectedContact.email_body}`, "email", "detail-em")} className="text-[11px] font-medium px-2.5 py-1 rounded-md" style={{ background: copiedField === "detail-em" ? 'rgba(52,199,89,0.12)' : 'rgba(0,122,255,0.08)', color: copiedField === "detail-em" ? '#34C759' : '#007AFF' }}>
                          {copiedField === "detail-em" ? "Copied ✓" : "Copy & Mark Sent"}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {!selectedContact.linkedin_message && !selectedContact.email_body && (selectedContact as any).draft_status !== 'generating' && (selectedContact as any).draft_status !== 'failed' && (
                  <p className="text-[13px] py-3" style={{ color: '#AEAEB2' }}>No messages generated yet.</p>
                )}
              </div>

              <div className="h-px bg-[#F0F0F0] my-5" />

              {/* Notes */}
              <div>
                <h4 className="text-[10px] font-bold uppercase tracking-[0.06em] mb-2" style={{ color: '#86868B' }}>Notes</h4>
                <Textarea
                  defaultValue={selectedContact.notes || ""}
                  onBlur={(e) => handleNotesChange(selectedContact.id, e.target.value)}
                  placeholder="Add notes..."
                  rows={3}
                  className="border rounded-md px-3 py-2.5 text-[13px] bg-white resize-none w-full outline-none focus:border-[#007AFF]"
                  style={{ borderColor: '#E5E5EA' }}
                />
              </div>

              {/* Delete */}
              <div className="mt-5 pt-4" style={{ borderTop: '1px solid #F0F0F0' }}>
                <button onClick={() => { handleDelete(selectedContact.id); setSelectedContact(null); }} className="text-[12px]" style={{ color: '#FF3B30' }}>Delete contact</button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
