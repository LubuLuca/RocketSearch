import { NextResponse } from "next/server";
import { scrapeLinkedInProfile } from "@/lib/linkedin-provider";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const url = searchParams.get("url") || "https://www.linkedin.com/in/aballarini/";

  console.log("[Test LinkedIn] URL:", url);
  const startTime = Date.now();
  const result = await scrapeLinkedInProfile(url);
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  return NextResponse.json({ ...result, elapsed_seconds: elapsed, test_url: url });
}
