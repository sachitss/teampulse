// PUT /agent/v1/screenshots/{id}/upload?token=... — contract §7.2 (self-hosted variant)
// The agent PUTs the raw JPEG here. Authorised by the short-lived HMAC upload token
// from step 7.1 (no Bearer, same as a signed object-storage PUT). Writes the file
// under FILES_DIR on the NAS; status is flipped to 'stored' by the confirm step.
import { type NextRequest, NextResponse } from 'next/server';
import { asSystem } from '@/lib/db';
import { agentError, verifyUpload, writeShot } from '@/lib/agent';

const UUID = /^[0-9a-fA-F-]{36}$/;
const MAX_BYTES = 5_000_000;

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const token = new URL(req.url).searchParams.get('token') ?? '';
  if (!UUID.test(id) || !verifyUpload(id, token)) return agentError(401, 'unauthorized', 'Invalid or expired upload token.', false);

  const buf = Buffer.from(await req.arrayBuffer());
  if (buf.length === 0) return agentError(400, 'invalid_payload', 'Empty body.', false);
  if (buf.length > MAX_BYTES) return agentError(413, 'payload_too_large', 'Screenshot too large.', false);
  // Minimal JPEG sniff (FF D8 FF) so we never store something that is not an image.
  if (!(buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)) return agentError(400, 'invalid_payload', 'Not a JPEG.', false);

  try {
    const row = await asSystem((db) => db.one<{ storage_key: string }>(
      `select storage_key from screenshots where id = $1 and status = 'pending_upload'`, [id]));
    if (!row?.storage_key) return agentError(409, 'duplicate', 'Nothing awaiting upload for this id.', false);
    await writeShot(row.storage_key, buf);
    return NextResponse.json({ ok: true, bytes: buf.length }, { status: 200 });
  } catch (e) {
    console.error('screenshot upload failed', e);
    return agentError(500, 'server_error', 'Could not store the image.', true);
  }
}
