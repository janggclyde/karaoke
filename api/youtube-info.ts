import type { IncomingMessage, ServerResponse } from 'node:http';
import { getYouTubeVideoInfo } from '../server/youtube.js';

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
  const urlOrId = String(req.body?.urlOrId ?? '').trim();
  if (!urlOrId) {
    res.status(400).json({ error: 'YouTube URL or Video ID is required' });
    return;
  }
  try {
    const info = await getYouTubeVideoInfo(urlOrId);
    if (!info) {
      res.status(400).json({ error: 'Invalid or unreachable YouTube video' });
      return;
    }
    res.status(200).json({ ok: true, info });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
}
