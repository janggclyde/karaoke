import type { IncomingMessage, ServerResponse } from 'node:http';
import { findReplacementYouTubeId } from '../server/youtube.js';

interface VercelReq extends IncomingMessage {
  body?: Record<string, unknown>;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }
  const title = String(req.body?.title ?? '').trim();
  const artist = String(req.body?.artist ?? '').trim();
  const failedIds = Array.isArray(req.body?.failedIds)
    ? req.body.failedIds.map((x) => String(x))
    : [];

  if (!title) {
    res.status(400).json({ error: 'Title required' });
    return;
  }
  try {
    const replacementId = await findReplacementYouTubeId(title, artist, new Set(failedIds));
    res.status(200).json({ ok: Boolean(replacementId), replacementId });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
}
