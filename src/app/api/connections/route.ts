import { NextResponse } from 'next/server';

export async function GET() {
  const anthropicKey = process.env.ANTHROPIC_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;
  const hubspotToken = process.env.HUBSPOT_ACCESS_TOKEN;

  const PLACEHOLDERS = ['sk-ant-xxxxx', 'pat-xxxxx', 'xxxxx', '<luca_will_fill_this>'];
  const isPlaceholder = (v?: string) => !v || PLACEHOLDERS.includes(v) || v.length < 15;
  const anthropicConnected = !isPlaceholder(anthropicKey);
  const geminiConnected = !isPlaceholder(geminiKey);
  const hubspotConnected = !isPlaceholder(hubspotToken);

  console.log('[Connections] ANTHROPIC_API_KEY length:', anthropicKey?.length ?? 'undefined');
  console.log('[Connections] GEMINI_API_KEY length:', geminiKey?.length ?? 'undefined');
  console.log('[Connections] HUBSPOT_ACCESS_TOKEN length:', hubspotToken?.length ?? 'undefined');

  let gmailConnected = false;
  let gmailEmail: string | null = null;
  try {
    const { getServerSession } = await import('next-auth');
    const { authOptions } = await import('@/app/api/auth/[...nextauth]/route');
    const session = await getServerSession(authOptions);
    gmailConnected = !!(session as any)?.accessToken;
    gmailEmail = session?.user?.email || null;
  } catch {}

  const brightdataKey = process.env.BRIGHTDATA_API_KEY;
  const brightdataConfigured = !!brightdataKey && brightdataKey.length > 10;
  const apifyKey = process.env.APIFY_API_KEY;
  const apifyConfigured = !!apifyKey && apifyKey.length > 10;

  const result = {
    anthropic: { connected: anthropicConnected },
    gemini: { connected: geminiConnected },
    hubspot: { connected: hubspotConnected },
    gmail: { connected: gmailConnected, email: gmailEmail },
    apify: { connected: apifyConfigured },
    brightdata: { connected: brightdataConfigured },
  };

  console.log('[Connections] Result:', JSON.stringify(result));
  return NextResponse.json(result);
}
