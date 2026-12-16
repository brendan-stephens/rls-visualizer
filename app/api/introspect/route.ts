import { NextRequest, NextResponse } from 'next/server'
import { introspectDatabase } from '@/lib/db'

export async function POST(req: NextRequest) {
  try {
    const { connectionString, schemas } = await req.json() as { connectionString: string; schemas?: string[] }
    if (!connectionString || typeof connectionString !== 'string')
      return NextResponse.json({ error: 'Invalid connection string' }, { status: 400 })
    if (!connectionString.startsWith('postgres://') && !connectionString.startsWith('postgresql://'))
      return NextResponse.json({ error: 'Must start with postgres:// or postgresql://' }, { status: 400 })
    const result = await introspectDatabase(connectionString, schemas)
    return NextResponse.json(result)
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 400 })
  }
}
