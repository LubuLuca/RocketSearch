"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  {
    href: "/outreach",
    label: "Outreach",
    icon: (
      <svg className="w-[20px] h-[20px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
      </svg>
    ),
  },
  {
    href: "/contacts",
    label: "Contacts",
    icon: (
      <svg className="w-[20px] h-[20px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
      </svg>
    ),
  },
  {
    href: "/settings",
    label: "Settings",
    icon: (
      <svg className="w-[20px] h-[20px]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
  },
];

export default function Sidebar() {
  const pathname = usePathname();
  const [expanded, setExpanded] = useState(false);
  const [overdueCount, setOverdueCount] = useState(0);

  useEffect(() => {
    fetch("/api/contacts?status=reached_out")
      .then((res) => res.json())
      .then((contacts: any[]) => {
        const now = new Date();
        const overdue = contacts.filter(
          (c) => c.follow_up_due && new Date(c.follow_up_due) < now
        );
        setOverdueCount(overdue.length);
      })
      .catch(() => {});
  }, [pathname]);

  return (
    <div
      className="fixed left-0 top-0 h-full z-50 flex flex-col bg-[#F5F5F7] border-r border-[#E5E5EA] transition-all duration-200 ease-in-out"
      style={{ width: expanded ? 200 : 60 }}
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
    >
      {/* Logo */}
      <div className="h-14 flex items-center px-4">
        <Link href="/outreach" className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-[#007AFF] flex items-center justify-center text-white font-semibold text-sm shrink-0">
            L
          </div>
          {expanded && (
            <span className="text-[15px] font-semibold text-[#1D1D1F] tracking-tight">LUBU</span>
          )}
        </Link>
      </div>

      {/* Nav items */}
      <nav className="flex-1 pt-2 space-y-0.5 px-2">
        {NAV_ITEMS.map(({ href, label, icon }) => {
          const isActive = pathname === href || pathname.startsWith(href + "/");
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg transition-all duration-150 ${
                isActive
                  ? "bg-[#007AFF]/10 text-[#007AFF]"
                  : "text-[#86868B] hover:text-[#1D1D1F] hover:bg-black/[0.04]"
              }`}
            >
              {icon}
              {expanded && <span className="text-[13px] font-medium">{label}</span>}
            </Link>
          );
        })}
      </nav>

      {/* Overdue badge */}
      {overdueCount > 0 && (
        <div className="px-3 pb-4">
          <div className={`flex items-center gap-2 ${expanded ? "" : "justify-center"}`}>
            <div className="w-5 h-5 rounded-full bg-[#FF3B30] flex items-center justify-center text-white text-[10px] font-semibold">
              {overdueCount}
            </div>
            {expanded && (
              <span className="text-[12px] text-[#FF3B30] font-medium">overdue</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
