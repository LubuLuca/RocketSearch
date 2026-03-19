import { google } from "googleapis";

function getAuth(accessToken: string) {
  const auth = new google.auth.OAuth2();
  auth.setCredentials({ access_token: accessToken });
  return auth;
}

export async function searchGmail(accessToken: string, personName: string, email?: string): Promise<{
  found: boolean;
  data: string;
  details: string;
  threads: number;
  hasUnansweredOutreach: boolean;
}> {
  if (!accessToken) {
    return { found: false, data: "Gmail not connected", details: "Not connected", threads: 0, hasUnansweredOutreach: false };
  }

  try {
    const auth = getAuth(accessToken);
    const gmail = google.gmail({ version: "v1", auth });

    let allThreads: any[] = [];

    // Strategy 1: search by email (most precise)
    if (email) {
      const res = await gmail.users.threads.list({ userId: "me", q: `from:${email} OR to:${email}`, maxResults: 10 });
      allThreads = res.data.threads || [];
    }

    // Strategy 2: search by exact name in quotes
    if (allThreads.length === 0) {
      const res = await gmail.users.threads.list({ userId: "me", q: `"${personName}"`, maxResults: 10 });
      allThreads = res.data.threads || [];
    }

    // Strategy 3: search by first + last name separately
    if (allThreads.length === 0) {
      const parts = personName.trim().split(/\s+/);
      if (parts.length >= 2) {
        const res = await gmail.users.threads.list({ userId: "me", q: `${parts[0]} ${parts[parts.length - 1]}`, maxResults: 5 });
        allThreads = res.data.threads || [];
      }
    }

    if (allThreads.length === 0) {
      return { found: false, data: "No emails found", details: "No email threads found", threads: 0, hasUnansweredOutreach: false };
    }

    const threadDetails: string[] = [];
    let hasUnansweredOutreach = false;

    for (const thread of allThreads.slice(0, 5)) {
      try {
        const detail = await gmail.users.threads.get({
          userId: "me", id: thread.id!, format: "metadata",
          metadataHeaders: ["Subject", "From", "To", "Date"],
        });

        const messages = detail.data.messages || [];
        if (messages.length === 0) continue;

        const getH = (msg: any, name: string) =>
          (msg?.payload?.headers || []).find((h: any) => h.name?.toLowerCase() === name.toLowerCase())?.value || "";

        const subject = getH(messages[0], "Subject");
        const lastDate = getH(messages[messages.length - 1], "Date");

        // Determine direction
        const fromLuca = messages.filter((m: any) => {
          const from = getH(m, "From").toLowerCase();
          return from.includes("lubu") || from.includes("luca");
        }).length;
        const fromOther = messages.length - fromLuca;
        const isUnanswered = fromLuca > 0 && fromOther === 0;

        if (isUnanswered) hasUnansweredOutreach = true;

        let dateStr: string;
        try { dateStr = new Date(lastDate).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch { dateStr = lastDate; }

        const status = isUnanswered
          ? `${messages.length} msg from Luca, no reply`
          : fromLuca > 0 && fromOther > 0
            ? `${messages.length} msgs, mutual exchange`
            : `${messages.length} msgs`;

        threadDetails.push(`${dateStr}: "${subject}" (${status})`);
      } catch { continue; }
    }

    const data = `Found ${allThreads.length} thread(s).\n${threadDetails.map(t => `- ${t}`).join("\n")}`;
    const details = `${allThreads.length} thread(s). ${threadDetails.slice(0, 2).join(". ")}${hasUnansweredOutreach ? " [Prior outreach, no reply]" : ""}`;

    return { found: true, data, details, threads: allThreads.length, hasUnansweredOutreach };
  } catch (error: any) {
    console.error("[Gmail] Search error:", error?.message);
    return { found: false, data: `Gmail error: ${error?.message}`, details: "Search failed", threads: 0, hasUnansweredOutreach: false };
  }
}

export async function createGmailDraftDirect(accessToken: string, to: string, subject: string, body: string): Promise<{
  success: boolean;
  draftId?: string;
  error?: string;
}> {
  if (!accessToken) return { success: false, error: "Gmail not connected" };

  try {
    const auth = getAuth(accessToken);
    const gmail = google.gmail({ version: "v1", auth });

    const utf8Subject = `=?utf-8?B?${Buffer.from(subject).toString("base64")}?=`;
    // Detect HTML in body (from signature or formatting)
    const isHtml = /<[a-z][\s\S]*>/i.test(body);
    const contentType = isHtml ? 'text/html; charset=utf-8' : 'text/plain; charset=utf-8';
    const raw = Buffer.from([`To: ${to}`, `Subject: ${utf8Subject}`, `Content-Type: ${contentType}`, "MIME-Version: 1.0", "", body].join("\n"))
      .toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

    const draft = await gmail.users.drafts.create({ userId: "me", requestBody: { message: { raw } } });
    return { success: true, draftId: draft.data.id || undefined };
  } catch (error: any) {
    console.error("Gmail draft error:", error?.message);
    return { success: false, error: error?.message || "Unknown error" };
  }
}
