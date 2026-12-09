// POST /maintenance/prune-screenshots — delete screenshots past the retention window.
// Protected by the MAINTENANCE_SECRET env (header x-maintenance-secret or ?secret=).
// Meant to be called once a day by the NAS Task Scheduler. Deletes the image files from
// FILES_DIR and removes the rows, and prunes expired agent access tokens.
import { type NextRequest, NextResponse } from 'next/server';
import { unlink } from 'node:fs/promises';
import { asSystem } from '@/lib/db';
import { shotAbsPath } from '@/lib/agent';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const secret = process.env.MAINTENANCE_SECRET;
  if (!secret) return NextResponse.json({ error: 'MAINTENANCE_SECRET is not set' }, { status: 503 });
  const given = req.headers.get('x-maintenance-secret') ?? new URL(req.url).searchParams.get('secret');
  if (!given || given !== secret) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

  try {
    const out = await asSystem(async (db) => {
      const days = (await db.one<{ d: number }>(`select screenshot_retention_days as d from org_settings`))?.d ?? 30;

      // Delete the image files first (best-effort — a missing file is fine).
      const old = await db.query<{ storage_key: string | null }>(
        `select storage_key from screenshots
          where captured_at < now() - make_interval(days => $1) and storage_key is not null`, [days]);
      let filesDeleted = 0;
      for (const s of old) {
        if (!s.storage_key) continue;
        try { await unlink(shotAbsPath(s.storage_key)); filesDeleted++; }
        catch { /* already gone */ }
      }

      // Then remove the rows (covers any whose file was already deleted).
      const del = await db.query<{ id: string }>(
        `delete from screenshots where captured_at < now() - make_interval(days => $1) returning id`, [days]);

      // Housekeeping: drop expired short-lived agent access tokens.
      await db.query(`select app.agent_prune_access_tokens()`).catch(() => {});

      return { retention_days: days, files_deleted: filesDeleted, rows_deleted: del.length };
    });
    return NextResponse.json({ ok: true, at: new Date().toISOString(), ...out });
  } catch (e) {
    console.error('prune-screenshots failed', e);
    return NextResponse.json({ error: 'prune failed' }, { status: 500 });
  }
}
