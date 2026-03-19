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

    // Build body with signature
    const settings = getSettings();
    const signature = ((settings as any).email_signature || '').trim();
    const sigIsHtml = /<[a-z][\s\S]*>/i.test(signature);
    let fullBody: string;
    if (!signature) {
      fullBody = emailBody;
    } else if (sigIsHtml) {
      // Convert plain text body to HTML paragraphs, then append HTML signature
      const htmlBody = emailBody.split('\n').map((line: string) => line.trim() ? `<p>${line}</p>` : '<br>').join('\n');
      fullBody = `${htmlBody}\n<br>\n${signature}`;
    } else {
      fullBody = `${emailBody}\n\n${signature}`;
    }

    const result = await createGmailDraftDirect(accessToken, to, subject, fullBody);
    return NextResponse.json(result);
  } catch (error) {
    console.error('Gmail draft error:', error);
    return NextResponse.json({ error: 'Failed to create Gmail draft.' }, { status: 500 });
  }
}
