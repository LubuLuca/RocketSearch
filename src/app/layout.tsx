import type { Metadata } from "next";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import AuthProvider from "@/components/providers/SessionProvider";
import TopNav from "@/components/layout/TopNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "LUBU Outreach Intelligence",
  description: "AI-powered outreach management for LUBU Technologies",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
      </head>
      <body
        style={{ fontFamily: '"SF Pro Display", "SF Pro Text", -apple-system, BlinkMacSystemFont, "DM Sans", "Segoe UI", system-ui, sans-serif' }}
        className="antialiased"
      >
        <AuthProvider>
          <TooltipProvider>
            <TopNav />
            <main className="pt-[52px] min-h-screen" style={{ background: 'var(--bg-tertiary)' }}>
              {children}
            </main>
            <Toaster position="bottom-center" toastOptions={{ style: { background: 'var(--text-primary)', color: 'white', borderRadius: '12px', padding: '12px 20px', fontSize: '14px', fontWeight: '500', boxShadow: 'var(--shadow-lg)' }}} />
          </TooltipProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
