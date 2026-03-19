import { NextRequest, NextResponse } from 'next/server';
import { getContacts, createContact, updateContact, deleteContact, undeleteContact } from '@/lib/db';
import type { ContactCategory, ContactStatus } from '@/lib/types';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status') as ContactStatus | null;
    const category = searchParams.get('category') as ContactCategory | null;
    const search = searchParams.get('search');

    const contacts = getContacts({
      status: status || undefined,
      category: category || undefined,
      search: search || undefined,
    });

    return NextResponse.json(contacts);
  } catch (error) {
    console.error('Contacts GET error:', error);
    return NextResponse.json({ error: 'Failed to fetch contacts' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.first_name || !body.last_name) {
      return NextResponse.json({ error: 'First name and last name are required' }, { status: 400 });
    }
    const contact = createContact(body);
    return NextResponse.json(contact, { status: 201 });
  } catch (error) {
    console.error('Contacts POST error:', error);
    return NextResponse.json({ error: 'Failed to create contact' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    if (!body.id) {
      return NextResponse.json({ error: 'Contact ID is required' }, { status: 400 });
    }
    const { id, ...data } = body;
    const contact = updateContact(id, data);
    return NextResponse.json(contact);
  } catch (error) {
    console.error('Contacts PATCH error:', error);
    return NextResponse.json({ error: 'Failed to update contact' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const undo = searchParams.get('undo');
    if (!id) {
      return NextResponse.json({ error: 'Contact ID is required' }, { status: 400 });
    }
    if (undo === 'true') {
      undeleteContact(Number(id));
    } else {
      deleteContact(Number(id));
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Contacts DELETE error:', error);
    return NextResponse.json({ error: 'Failed to delete contact' }, { status: 500 });
  }
}
