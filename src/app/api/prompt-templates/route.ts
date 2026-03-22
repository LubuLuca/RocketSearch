import { NextRequest, NextResponse } from 'next/server';
import { getAllPromptTemplates, updatePromptTemplate, resetPromptTemplate } from '@/lib/db';

export async function GET() {
  try {
    const templates = getAllPromptTemplates();
    // Group by category
    const grouped: Record<string, any[]> = {};
    for (const t of templates) {
      if (!grouped[t.category]) grouped[t.category] = [];
      grouped[t.category].push(t);
    }
    return NextResponse.json({ templates, grouped });
  } catch (error: any) {
    console.error('[PromptTemplates] GET error:', error?.message);
    return NextResponse.json({ error: 'Failed to fetch templates' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const { key, value } = await request.json();
    if (!key || typeof value !== 'string') {
      return NextResponse.json({ error: 'key and value required' }, { status: 400 });
    }
    updatePromptTemplate(key, value);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[PromptTemplates] PATCH error:', error?.message);
    return NextResponse.json({ error: 'Failed to update template' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { key } = await request.json();
    if (!key) return NextResponse.json({ error: 'key required' }, { status: 400 });
    resetPromptTemplate(key);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[PromptTemplates] POST reset error:', error?.message);
    return NextResponse.json({ error: 'Failed to reset template' }, { status: 500 });
  }
}
