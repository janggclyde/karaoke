import type { IncomingMessage, ServerResponse } from 'node:http';
import { fetchSyncedLyricsFromLrclib } from '../server/lyrics.js';

interface VercelReq extends IncomingMessage {
  query?: Record<string, string | string[]>;
}
interface VercelRes extends ServerResponse {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
}

export default async function handler(req: VercelReq, res: VercelRes) {
  const getParam = (key: string): string => {
    const v = req.query?.[key];
    return (Array.isArray(v) ? v[0] : v ?? '').trim();
  };

  const title = getParam('title');
  const artist = getParam('artist');
  const durationRaw = Number(getParam('duration'));
  const durationSec = Number.isFinite(durationRaw) && durationRaw > 0 ? durationRaw : null;

  if (!title) {
    res.status(400).json({ error: 'title is required' });
    return;
  }

  try {
    const found = await fetchSyncedLyricsFromLrclib(title, artist, durationSec);
    if (!found) {
      res.status(200).json({ ok: false, lrcText: null, trackDurationSec: null });
      return;
    }
    res.status(200).json({
      ok: true,
      lrcText: found.lrcText,
      trackDurationSec: found.trackDurationSec,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
}
