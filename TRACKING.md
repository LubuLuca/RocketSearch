# LUBU Outreach Intelligence Platform — Build Tracker

## Progress

| Step | Description | Status | Notes |
|------|-------------|--------|-------|
| 1 | Project Setup (Next.js, deps, shadcn, fonts, env) | ✅ Done | pnpm, Tailwind v4, shadcn v4, DM Sans + JetBrains Mono |
| 2 | Database Layer (SQLite + helpers) | ✅ Done | better-sqlite3, WAL mode, seeded defaults |
| 3 | Anthropic API + MCP Integration Layer | ✅ Done | HubSpot, Gmail MCP + web search |
| 4 | API Routes | ✅ Done | research, draft, gmail-draft, contacts, settings |
| 5 | Settings Page (`/settings`) | ✅ Done | Auto-save on blur, 3 card sections |
| 6 | Outreach Page (`/outreach`) — Main Workspace | ✅ Done | Full state machine workflow |
| 7 | Contacts Page (`/contacts`) | ✅ Done | Table + filters + detail dialog |
| 8 | Global Layout and Navigation | ✅ Done | Sidebar + TopBar + redirect |
| 9 | Polish and Error Handling | ✅ Done | Skeletons, toasts, copy feedback, empty states, Cmd+K |
| 10 | Default Data Seeding | ✅ Done | Built into db.ts init |

## Build Verified

- `pnpm build` passes clean
- Dev server starts, all pages return HTTP 200
- SQLite DB auto-creates on first run with seeded settings
- All API routes registered and functional

## To Activate

1. Set `ANTHROPIC_API_KEY` in `.env.local`
2. Run `pnpm dev` from the `lubu-outreach/` directory
3. Open http://localhost:3000

## Future Add-ons (Post-Core)

- [ ] Batch CSV import for bulk research queuing
- [ ] HubSpot sync button (push contacts via MCP)
- [ ] Follow-up draft generation (overdue contacts)
- [ ] Analytics dashboard (outreach stats, response rates)
- [ ] Export contacts to CSV
- [ ] LinkedIn PDF upload for richer profile data

## Technical Notes

- All MCP operations go through Anthropic API (Claude as intermediary)
- LinkedIn messages MUST be < 300 chars (enforced in UI + prompt)
- No em dashes in generated text (enforced in prompts)
- Settings auto-save on blur (debounced 500ms)
- SQLite is local — app works offline for contacts DB
- mcp_servers param uses `any` type cast (SDK types lag behind API features)
- shadcn/ui v4 uses @base-ui/react (no asChild pattern)
