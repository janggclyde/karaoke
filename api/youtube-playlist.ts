import type { IncomingMessage, ServerResponse } from 'node:http';
import type { SongCategory } from '../shared/types.js';
import {
  classifySongCategory,
  cleanKaraokeMeta,
  fetchYouTubePlaylistVideos,
} from '../server/youtube.js';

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
  const playlistUrl = String(req.body?.playlistUrl ?? '').trim();
  const defaultCategory = (String(req.body?.defaultCategory ?? 'English Classics') ||
    'English Classics') as SongCategory;
  if (!playlistUrl) {
    res.status(400).json({ error: 'Playlist URL or ID is required' });
    return;
  }
  try {
    const videos = await fetchYouTubePlaylistVideos(playlistUrl);
    const items = videos.map((v) => {
      const meta = cleanKaraokeMeta(v.rawTitle, v.channel);
      return {
        youtubeId: v.youtubeId,
        title: meta.title,
        artist: meta.artist,
        category: classifySongCategory(meta.title, meta.artist, v.channel, defaultCategory),
        durationSec: v.durationSec,
      };
    });
    res.status(200).json({ ok: true, items });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
}
