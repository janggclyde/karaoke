import type { IncomingMessage, ServerResponse } from 'node:http';
import { searchYouTubeKaraoke } from '../server/youtube.js';

interface VercelReq extends IncomingMessage {
  query?: Record<string, string | string[]>;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  const rawQ = req.query?.q;
  const q = (Array.isArray(rawQ) ? rawQ[0] : rawQ ?? '').trim();
  if (!q) {
    res.status(400).json({ error: 'Query required' });
    return;
  }
  try {
    const candidates = await searchYouTubeKaraoke(q, 18);
    res.status(200).json({ candidates });
  } catch (err) {
    res.status(500).json({ error: 'YouTube search failed', details: String(err) });
  }
}
