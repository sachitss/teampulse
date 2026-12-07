// GET /activity/shot/{id} — serves a stored screenshot to an authorised admin.
// Authorisation + the audit-log entry are done inside app.screenshot_key_for_view()
// (contract: viewing links are minted by the backend on demand, never stored).
import { type NextRequest } from 'next/server';
import { promises as fs } from 'node:fs';
import { getMe, db } from '@/lib/me';
import { shotAbsPath } from '@/lib/agent';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-fA-F-]{36}$/.test(id)) return new Response('Bad id', { status: 400 });
  const me = await getMe();
  if (!me) return new Response('Sign in', { status: 401 });

  // Returns the storage key only if this viewer may see it, and logs the view.
  const row = await db(me, (d) => d.one<{ k: string | null }>(`select app.screenshot_key_for_view($1) as k`, [id]));
  if (!row?.k) return new Response('Not allowed', { status: 403 });

  try {
    const bytes = await fs.readFile(shotAbsPath(row.k));
    return new Response(new Uint8Array(bytes), {
      status: 200,
      headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=60', 'content-length': String(bytes.length) },
    });
  } catch {
    return new Response('Image missing', { status: 404 });
  }
}
