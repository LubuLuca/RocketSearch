import { Client } from "@hubspot/api-client";

const EQ = "EQ" as any;
const CONTAINS_TOKEN = "CONTAINS_TOKEN" as any;

const PROPS = [
  "firstname", "lastname", "email", "jobtitle", "company",
  "phone", "city", "state", "country", "hs_lead_status",
  "notes_last_updated", "notes_last_contacted", "num_notes",
];

function getClient() {
  const token = process.env.HUBSPOT_ACCESS_TOKEN;
  if (!token || token === 'pat-xxxxx' || token.length < 15) return null;
  return new Client({ accessToken: token });
}

export async function testHubSpotConnection(): Promise<boolean> {
  const client = getClient();
  if (!client) return false;
  try { await client.crm.contacts.basicApi.getPage(1); return true; } catch { return false; }
}

function formatResult(contact: any, confidence: 'exact' | 'partial') {
  const p = contact.properties;
  const name = `${p.firstname || ""} ${p.lastname || ""}`.trim();
  const lines = [
    name, p.email ? `Email: ${p.email}` : null,
    p.jobtitle ? `Title: ${p.jobtitle}` : null, p.company ? `Company: ${p.company}` : null,
    p.hs_lead_status ? `Status: ${p.hs_lead_status}` : null,
    p.notes_last_contacted ? `Last contacted: ${p.notes_last_contacted}` : null,
    p.num_notes ? `Notes: ${p.num_notes}` : null,
  ].filter(Boolean);

  return {
    found: true,
    data: lines.join("\n"),
    details: `${name} (${p.jobtitle || 'no title'} at ${p.company || 'unknown'})${p.email ? ` · ${p.email}` : ''}`,
    contactId: contact.id,
    email: p.email || undefined,
    confidence,
  };
}

export async function searchHubSpotContact(name: string, email?: string): Promise<{
  found: boolean;
  data: string;
  details: string;
  contactId?: string;
  email?: string;
  confidence: 'exact' | 'partial' | 'none';
}> {
  const client = getClient();
  if (!client) return { found: false, data: "HubSpot not configured", details: "Not configured", confidence: 'none' };

  try {
    // Strategy 1: Search by email (highest confidence)
    if (email) {
      const res = await client.crm.contacts.searchApi.doSearch({
        filterGroups: [{ filters: [{ propertyName: "email", operator: EQ, value: email }] }],
        properties: PROPS, limit: 1,
      });
      if (res?.results?.length) {
        console.log("[HubSpot] Exact email match found");
        return formatResult(res.results[0], 'exact');
      }
    }

    // Strategy 2: Search by full name (both first AND last must match)
    const nameParts = name.trim().split(/\s+/);
    if (nameParts.length >= 2) {
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(" ");

      const res = await client.crm.contacts.searchApi.doSearch({
        filterGroups: [{
          filters: [
            { propertyName: "firstname", operator: CONTAINS_TOKEN, value: firstName },
            { propertyName: "lastname", operator: CONTAINS_TOKEN, value: lastName },
          ]
        }],
        properties: PROPS, limit: 5,
      });

      if (res?.results?.length) {
        const searchFirst = firstName.toLowerCase().trim();
        const searchLast = lastName.toLowerCase().trim();

        for (const contact of res.results) {
          const hsFirst = (contact.properties.firstname || "").toLowerCase().trim();
          const hsLast = (contact.properties.lastname || "").toLowerCase().trim();

          // Exact match on both names
          if (hsFirst === searchFirst && hsLast === searchLast) {
            console.log("[HubSpot] Exact name match:", contact.properties.firstname, contact.properties.lastname);
            return formatResult(contact, 'exact');
          }

          // Close match: first matches, last is contained or contains
          if (hsFirst === searchFirst && (hsLast.includes(searchLast) || searchLast.includes(hsLast))) {
            console.log("[HubSpot] Partial name match:", contact.properties.firstname, contact.properties.lastname);
            return formatResult(contact, 'partial');
          }
        }

        // No good match despite results existing
        console.log("[HubSpot] Found results but none matched closely:",
          res.results.map(r => `${r.properties.firstname} ${r.properties.lastname}`).join(", "));
        return { found: false, data: "No matching contact (similar names exist but don't match)", details: "No exact match", confidence: 'none' };
      }
    }

    return { found: false, data: "No contact found", details: "No record found", confidence: 'none' };
  } catch (error: any) {
    console.error("[HubSpot] Error:", error?.message);
    return { found: false, data: `Error: ${error?.message}`, details: "Search failed", confidence: 'none' };
  }
}
