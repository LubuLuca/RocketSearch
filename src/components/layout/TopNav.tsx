"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_LINKS = [
  { href: "/outreach", label: "Outreach" },
  { href: "/contacts", label: "Archive" },
  { href: "/settings", label: "Settings" },
];

export default function TopNav() {
  const pathname = usePathname();
  const [overdueCount, setOverdueCount] = useState(0);

  useEffect(() => {
    fetch("/api/contacts")
      .then((res) => res.json())
      .then((contacts: any[]) => {
        const now = new Date();
        setOverdueCount(
          contacts.filter(
            (c) => c.follow_up_due && new Date(c.follow_up_due) < now && c.status !== "responded" && c.status !== "meeting_scheduled"
          ).length
        );
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <nav
      className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between px-6"
      style={{
        height: 52,
        background: 'rgba(255,255,255,0.8)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        borderBottom: '1px solid var(--border-subtle)',
      }}
    >
      {/* Left: Logo + Nav Links */}
      <div className="flex items-center gap-8">
        <Link href="/outreach" className="text-[18px] font-extrabold tracking-[0.05em]" style={{ color: 'var(--text-primary)' }}>
          LUBU
        </Link>

        <div className="flex items-center gap-1">
          {NAV_LINKS.map(({ href, label }) => {
            const active = pathname === href || pathname.startsWith(href + "/");
            return (
              <Link
                key={href}
                href={href}
                className="text-[14px] font-medium rounded-lg transition-all duration-200"
                style={{
                  padding: '6px 14px',
                  color: active ? 'var(--accent-blue)' : 'var(--text-secondary)',
                  background: active ? 'rgba(0,122,255,0.08)' : 'transparent',
                }}
              >
                {label}
              </Link>
            );
          })}
        </div>
      </div>

      {/* Right: Overdue badge only */}
      {overdueCount > 0 && (
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px] font-bold" style={{ background: 'var(--accent-red)' }}>
            {overdueCount}
          </div>
          <span className="text-[12px] font-medium" style={{ color: 'var(--accent-red)' }}>overdue</span>
        </div>
      )}
    </nav>
  );
}
