import { NextRequest, NextResponse } from 'next/server';
import { createResearchEntry, getResearchHistory, updateResearchEntry, getResearchStats } from '@/lib/db';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const filter = (searchParams.get('filter') || 'today') as 'today' | 'week' | 'all';
  const stats = searchParams.get('stats');

  if (stats === 'true') {
    return NextResponse.json(getResearchStats());
  }

  return NextResponse.json(getResearchHistory(filter));
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const id = createResearchEntry(body);
    return NextResponse.json({ id }, { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, ...data } = body;
    if (!id) return NextResponse.json({ error: 'ID required' }, { status: 400 });
    updateResearchEntry(id, data);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed' }, { status: 500 });
  }
}
