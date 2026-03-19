"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

const PAGE_TITLES: Record<string, string> = {
  "/outreach": "Outreach",
  "/contacts": "Contacts",
  "/settings": "Settings",
};

export default function TopBar() {
  const pathname = usePathname();
  const [stats, setStats] = useState({ total: 0, overdue: 0, reachedOut: 0 });

  useEffect(() => {
    fetch("/api/contacts")
      .then((res) => res.json())
      .then((contacts: any[]) => {
        const now = new Date();
        const overdue = contacts.filter(
          (c) => c.follow_up_due && new Date(c.follow_up_due) < now && c.status !== "responded" && c.status !== "meeting_scheduled"
        );
        const reachedOut = contacts.filter((c) => c.status === "reached_out");
        setStats({ total: contacts.length, overdue: overdue.length, reachedOut: reachedOut.length });
      })
      .catch(() => {});
  }, [pathname]);

  const title = PAGE_TITLES[pathname] || "LUBU Outreach";

  return (
    <div className="h-14 bg-white border-b border-[#E5E5EA] flex items-center justify-between px-8">
      <h2 className="text-[15px] font-semibold text-[#1D1D1F]">{title}</h2>
      <div className="flex items-center gap-5 text-[12px] text-[#86868B] font-medium">
        <span>{stats.total} contacts</span>
        {stats.overdue > 0 && (
          <span className="text-[#FF3B30]">{stats.overdue} overdue</span>
        )}
        <span>{stats.reachedOut} reached out</span>
      </div>
    </div>
  );
}
