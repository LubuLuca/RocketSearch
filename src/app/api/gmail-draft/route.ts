import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { createGmailDraftDirect } from '@/lib/gmail';
import { getSettings } from '@/lib/db';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { to, subject, body: emailBody } = body;

    if (!to || !subject || !emailBody) {
      return NextResponse.json({ error: 'To, subject, and body are required' }, { status: 400 });
    }

    const session = await getServerSession();
    const accessToken = (session as any)?.accessToken;

    if (!accessToken) {
      return NextResponse.json({ error: 'Gmail not connected. Please sign in via Settings.' }, { status: 401 });
    }

    // Build body with signature — always produce HTML so signature renders properly
    const settings = getSettings();
    const signature = ((settings as any).email_signature || '').trim();

    // Convert plain-text email body to HTML
    // Preserve paragraphs (double newlines) and line breaks (single newlines)
    const htmlBody = emailBody
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .split(/\n\n+/)
      .map((para: string) => {
        const lines = para.split('\n').map((l: string) => l.trimEnd()).join('<br>');
        return `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1a1a1a;line-height:1.5">${lines}</div>`;
      })
      .join('<div><br></div>');

    let fullBody: string;
    if (!signature) {
      fullBody = htmlBody;
    } else {
      // Signature may be HTML or plain text — wrap plain text in a styled div
      const sigIsHtml = /<[a-z][\s\S]*>/i.test(signature);
      const sigHtml = sigIsHtml
        ? signature
        : `<div style="font-family:Arial,sans-serif;font-size:13px;color:#666">${signature.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</div>`;
      fullBody = `${htmlBody}<div><br></div><div><br></div>${sigHtml}`;
    }

    const result = await createGmailDraftDirect(accessToken, to, subject, fullBody);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Gmail draft error:', error);
    return NextResponse.json({ error: 'Failed to create Gmail draft.' }, { status: 500 });
  }
}
