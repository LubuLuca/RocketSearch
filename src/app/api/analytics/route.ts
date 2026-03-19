import { NextRequest, NextResponse } from 'next/server';
import { getCostAnalytics } from '@/lib/db';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const range = (searchParams.get('range') || 'all') as 'today' | '7d' | '30d' | 'all';
  return NextResponse.json(getCostAnalytics(range));
}
