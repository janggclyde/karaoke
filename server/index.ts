import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import QRCode from 'qrcode';
import { generate as generateSelfSigned } from 'selfsigned';
import { Server as SocketIOServer } from 'socket.io';
import type {
  AudioInputDeviceInfo,
  MicMode,
  SongCategory,
  SoundboardClip,
  VocalTelemetry,
  WebRtcLinkStatus,
  WebRtcSignalMessage,
} from '../shared/types.js';
import {
  deleteSong,
  getAllSongsCached,
  getDb,
  getRandomMarqueeSongs,
  getSongByCode,
  getSongByYouTubeId,
  insertSong,
  searchSongs,
  updateSong,
} from './db.js';
import {
  BACKGROUNDS_DIR,
  SONGS_DIR,
  scanLocalSongs,
  startFolderWatchers,
  streamSafeFile,
} from './localScanner.js';
import { KaraokeEngine } from './state.js';
import {
  classifySongCategory,
  cleanKaraokeMeta,
  fetchYouTubePlaylistVideos,
  getYouTubeVideoInfo,
  searchYouTubeKaraoke,
} from './youtube.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT ?? 3456);
const HTTPS_PORT = Number(process.env.HTTPS_PORT ?? PORT + 1);
const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

// Initialize SQLite and scan local songs folder on startup
getDb();
const localScanInit = scanLocalSongs();
console.log(
  `[startup] Local songs scan: ${localScanInit.totalLocal} files (+${localScanInit.added}, -${localScanInit.removed})`
);

const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: { origin: '*' },
});

const engine = new KaraokeEngine(io, PORT, HTTPS_PORT);

startFolderWatchers(
  () => engine.refreshCatalogStats(),
  () => engine.refreshBackgrounds()
);

// === Static Public Assets (Voiceover WAVs & PWA Manifest / Icons / Service Worker) ===
app.use('/audio', express.static(path.join(ROOT_DIR, 'public', 'audio')));
app.use('/icons', express.static(path.join(ROOT_DIR, 'public', 'icons')));
app.get('/manifest.webmanifest', (_req, res) => {
  res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
  res.sendFile(path.join(ROOT_DIR, 'public', 'manifest.webmanifest'));
});
app.get('/sw.js', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Service-Worker-Allowed', '/');
  res.sendFile(path.join(ROOT_DIR, 'public', 'sw.js'));
});
app.get('/favicon.svg', (_req, res) => {
  res.sendFile(path.join(ROOT_DIR, 'public', 'favicon.svg'));
});

// === Local Video & Background Streaming ===
app.get('/media/{*filepath}', (req, res) => {
  const raw = Array.isArray(req.params.filepath)
    ? req.params.filepath.join('/')
    : String(req.params.filepath ?? '');
  streamSafeFile(SONGS_DIR, raw, req, res);
});

app.get('/backgrounds-media/{*filepath}', (req, res) => {
  const raw = Array.isArray(req.params.filepath)
    ? req.params.filepath.join('/')
    : String(req.params.filepath ?? '');
  streamSafeFile(BACKGROUNDS_DIR, raw, req, res);
});

// === API Endpoints ===
app.get('/api/state', (_req, res) => {
  res.json(engine.getState());
});

app.get('/api/qr', async (req, res) => {
  try {
    const targetUrl =
      typeof req.query.url === 'string' && req.query.url.trim()
        ? req.query.url.trim()
        : engine.getState().remoteUrl;
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 1,
      width: 280,
      color: { dark: '#000000', light: '#FFFFFF' },
    });
    res.setHeader('Content-Type', 'image/svg+xml');
    res.send(svg);
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

// Full compact catalog for blazing-fast client-side 5,000-song filtering on mobile
app.get('/api/songs/catalog', (_req, res) => {
  const { songs, categoryCounts } = getAllSongsCached();
  res.json({ songs, categoryCounts, total: songs.length });
});

app.get('/api/songs/marquee', (_req, res) => {
  res.json({ songs: getRandomMarqueeSongs(30) });
});

app.get('/api/songs', (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const category = typeof req.query.category === 'string' ? req.query.category : 'All';
  const letter = typeof req.query.letter === 'string' ? req.query.letter : '';
  const offset = Number(req.query.offset ?? 0);
  const limit = Number(req.query.limit ?? 100);
  res.json(searchSongs({ q, category, letter, offset, limit }));
});

app.get('/api/songs/code/:code', (req, res) => {
  const song = getSongByCode(req.params.code);
  if (!song) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  res.json({ song });
});

// Reserve via HTTP (also available via socket)
app.post('/api/reserve', (req, res) => {
  const { code, singerName, sessionId, priority } = req.body ?? {};
  const result = engine.reserveSong({
    code: String(code ?? ''),
    singerName: typeof singerName === 'string' ? singerName : '',
    sessionId: typeof sessionId === 'string' ? sessionId : undefined,
    priority: Boolean(priority),
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// === Host Song Manager APIs ===
app.get('/api/host/youtube/search', async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!q) {
    res.status(400).json({ error: 'Query required' });
    return;
  }
  try {
    const candidates = await searchYouTubeKaraoke(q, 18);
    res.json({ candidates });
  } catch (err) {
    res.status(500).json({ error: 'YouTube search failed', details: String(err) });
  }
});

app.post('/api/host/songs/youtube', async (req, res) => {
  try {
    const { urlOrId, title, artist, category, code, durationSec } = req.body ?? {};
    if (!urlOrId) {
      res.status(400).json({ error: 'YouTube URL or Video ID is required' });
      return;
    }

    const info = await getYouTubeVideoInfo(String(urlOrId));
    if (!info) {
      res.status(400).json({ error: 'Invalid or unreachable YouTube video' });
      return;
    }

    const existing = getSongByYouTubeId(info.youtubeId);
    if (existing) {
      res.status(409).json({
        error: `This YouTube video is already in the songbook as ${existing.code} (${existing.title})`,
        song: existing,
      });
      return;
    }

    const finalTitle = typeof title === 'string' && title.trim() ? title.trim() : info.title;
    const finalArtist = typeof artist === 'string' && artist.trim() ? artist.trim() : info.artist;
    const finalCategory: SongCategory =
      category && typeof category === 'string' ? (category as SongCategory) : info.category;

    const song = insertSong({
      code: typeof code === 'string' && code.trim() ? code.trim() : undefined,
      title: finalTitle,
      artist: finalArtist,
      category: finalCategory,
      sourceType: 'youtube',
      youtubeId: info.youtubeId,
      durationSec: typeof durationSec === 'number' ? durationSec : info.durationSec,
    });

    engine.refreshCatalogStats();
    res.json({ ok: true, song });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.post('/api/host/songs/youtube-playlist', async (req, res) => {
  try {
    const { playlistUrl, defaultCategory } = req.body ?? {};
    if (!playlistUrl) {
      res.status(400).json({ error: 'Playlist URL or ID is required' });
      return;
    }
    const videos = await fetchYouTubePlaylistVideos(String(playlistUrl));
    if (videos.length === 0) {
      res.status(400).json({ error: 'No playable videos found in playlist' });
      return;
    }

    let added = 0;
    let skipped = 0;
    const fallbackCat: SongCategory = (defaultCategory as SongCategory) || 'English Classics';

    for (const v of videos) {
      if (getSongByYouTubeId(v.youtubeId)) {
        skipped++;
        continue;
      }
      const meta = cleanKaraokeMeta(v.rawTitle, v.channel);
      const cat = classifySongCategory(meta.title, meta.artist, v.channel, fallbackCat);
      insertSong({
        title: meta.title,
        artist: meta.artist,
        category: cat,
        sourceType: 'youtube',
        youtubeId: v.youtubeId,
        durationSec: v.durationSec,
      });
      added++;
    }

    engine.refreshCatalogStats();
    res.json({ ok: true, added, skipped, totalFound: videos.length });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

app.patch('/api/host/songs/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const updated = updateSong(id, req.body ?? {});
    if (!updated) {
      res.status(404).json({ error: 'Song not found' });
      return;
    }
    engine.refreshCatalogStats();
    res.json({ ok: true, song: updated });
  } catch (err) {
    res.status(400).json({ error: String(err) });
  }
});

app.delete('/api/host/songs/:id', (req, res) => {
  const id = Number(req.params.id);
  const ok = deleteSong(id);
  if (!ok) {
    res.status(404).json({ error: 'Song not found' });
    return;
  }
  engine.refreshCatalogStats();
  res.json({ ok: true });
});

app.post('/api/host/local/rescan', (_req, res) => {
  const result = scanLocalSongs();
  engine.refreshCatalogStats();
  engine.refreshBackgrounds();
  res.json({ ok: true, ...result });
});

// === Socket.IO Realtime Events ===
io.on('connection', (socket) => {
  socket.emit('state:update', engine.getState());

  // Phone / TV digit typing -> live TV OSD + Classic English Female Voiceover
  socket.on('keypad:press', (payload: { key: string; sessionId?: string }) => {
    const sid = payload?.sessionId || socket.id;
    engine.handleDigitPress(sid, String(payload?.key ?? ''));
  });

  // Reserve song from phone or host
  socket.on(
    'queue:reserve',
    (
      payload: { code: string; singerName?: string; sessionId?: string; priority?: boolean },
      ack?: (res: unknown) => void
    ) => {
      const result = engine.reserveSong({
        code: String(payload?.code ?? ''),
        singerName: payload?.singerName,
        sessionId: payload?.sessionId || socket.id,
        priority: Boolean(payload?.priority),
      });
      if (typeof ack === 'function') ack(result);
    }
  );

  // Phone mic readiness, two-way mute, claim/handover, & WebRTC link telemetry
  socket.on('mic:arm-status', (payload: { sessionId?: string; armed?: boolean }) => {
    if (payload?.sessionId) {
      engine.setSessionMicArmed(payload.sessionId, Boolean(payload.armed));
    }
  });

  socket.on('mic:set-muted', (payload: { sessionId?: string; muted?: boolean }) => {
    engine.setPhoneMicMuted(Boolean(payload?.muted), payload?.sessionId);
  });

  socket.on(
    'mic:claim',
    (
      payload: { queueId?: string; sessionId?: string; singerName?: string },
      ack?: (res: unknown) => void
    ) => {
      const res = engine.claimSongMic({
        queueId: String(payload?.queueId ?? ''),
        sessionId: String(payload?.sessionId ?? ''),
        singerName: typeof payload?.singerName === 'string' ? payload.singerName : '',
      });
      if (typeof ack === 'function') ack(res);
    }
  );

  socket.on(
    'tv:webrtc-status',
    (payload: { queueId?: string; status?: WebRtcLinkStatus; rttMs?: number | null }) => {
      if (payload?.queueId && payload?.status) {
        engine.updateWebRtcStatus({
          queueId: payload.queueId,
          status: payload.status,
          rttMs: typeof payload.rttMs === 'number' ? payload.rttMs : null,
        });
      }
    }
  );

  // TV player & real-time vocal microphone telemetry events
  socket.on(
    'tv:mic-devices',
    (payload: { devices?: AudioInputDeviceInfo[]; selectedDeviceId?: string }) => {
      if (Array.isArray(payload?.devices)) {
        engine.updateTvMicDevices(payload.devices);
      }
    }
  );

  socket.on('tv:mic-telemetry', (payload: VocalTelemetry) => {
    if (payload?.queueId) {
      engine.updateMicTelemetry(payload);
    }
  });

  socket.on(
    'tv:song-ended',
    (payload?: { micTelemetry?: VocalTelemetry | null; micEnergy?: number | null }) => {
      engine.finishCurrentSong({
        micTelemetry: payload?.micTelemetry ?? null,
        micEnergy: payload?.micEnergy ?? null,
      });
    }
  );

  socket.on(
    'tv:youtube-error',
    (payload: { songId: number; youtubeId: string; errorCode: number }) => {
      if (payload?.songId && payload?.youtubeId) {
        void engine.handleYouTubePlaybackError(
          payload.songId,
          payload.youtubeId,
          payload.errorCode ?? 150
        );
      }
    }
  );

  // Host-only controls
  socket.on('host:toggle-pause', () => engine.togglePause());
  socket.on(
    'host:skip',
    (payload?: {
      showScore?: boolean;
      micTelemetry?: VocalTelemetry | null;
      micEnergy?: number | null;
    }) =>
      engine.skipSong(Boolean(payload?.showScore), {
        micTelemetry: payload?.micTelemetry ?? null,
        micEnergy: payload?.micEnergy ?? null,
      })
  );
  socket.on('host:replay', () => engine.replaySong());
  socket.on('host:remove-queue', (payload: { queueId: string }) => {
    if (payload?.queueId) engine.removeFromQueue(payload.queueId);
  });
  socket.on('host:first-reserve', (payload: { queueId: string }) => {
    if (payload?.queueId) engine.promoteFirstReserve(payload.queueId);
  });
  socket.on('host:move-queue', (payload: { queueId: string; direction: 'up' | 'down' }) => {
    if (payload?.queueId && payload?.direction) {
      engine.moveQueueItem(payload.queueId, payload.direction);
    }
  });
  socket.on('host:clear-queue', () => engine.clearQueue());
  socket.on('host:set-volume', (payload: { volume: number }) => {
    if (typeof payload?.volume === 'number') engine.setVolume(payload.volume);
  });
  socket.on('host:toggle-mute', () => engine.toggleMute());
  socket.on('host:toggle-qr', () => engine.toggleQrDuringPlay());
  socket.on('host:toggle-idle-bgm', () => engine.toggleIdleBgm());
  socket.on('host:toggle-mic-scoring', () => engine.toggleMicScoring());
  socket.on('host:set-mic-mode', (payload: { mode: MicMode }) => {
    if (payload?.mode) engine.setMicMode(payload.mode);
  });
  socket.on('host:select-tv-mic', (payload: { deviceId?: string }) => {
    engine.selectTvMicDevice(typeof payload?.deviceId === 'string' ? payload.deviceId : '');
  });
  socket.on('host:set-tv-mic-gain', (payload: { gain?: number }) => {
    if (typeof payload?.gain === 'number') engine.setTvMicGain(payload.gain);
  });
  socket.on('host:set-bt-latency', (payload: { latencyMs?: number }) => {
    if (typeof payload?.latencyMs === 'number') engine.setBtLatencyMs(payload.latencyMs);
  });
  socket.on('host:toggle-tv-mic-test', (payload?: { enabled?: boolean }) => {
    engine.setTvMicTesting(payload?.enabled);
  });
  socket.on('host:set-mic-volume', (payload: { volume: number }) => {
    if (typeof payload?.volume === 'number') engine.setMicVolume(payload.volume);
  });
  socket.on('host:toggle-mic-echo', () => engine.toggleMicEcho());
  socket.on('host:toggle-phone-mute', () => engine.togglePhoneMicMute());
  socket.on('host:resync-mic', () => engine.resyncMic());
  socket.on('host:open-mic-claim', () => engine.openMicClaim());
  socket.on('webrtc:signal', (payload: WebRtcSignalMessage) => {
    if (payload?.queueId && payload?.signal) {
      socket.broadcast.emit('webrtc:signal', payload);
    }
  });
  socket.on('host:set-ip', (payload: { address: string }) => {
    if (payload?.address) engine.setSelectedHostIp(payload.address);
  });
  socket.on('host:sfx', (payload: { clip: SoundboardClip }) => {
    if (payload?.clip) engine.triggerSoundboard(payload.clip);
  });
  socket.on('host:reset-hof', () => engine.resetHallOfFame());
});

// === Serve Built Frontend (Production / start-karaoke.bat) ===
const distDir = path.join(ROOT_DIR, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

async function startCompanionHttpsServer(): Promise<void> {
  try {
    const certPath = path.join(ROOT_DIR, 'data', 'local-https-cert.json');
    let keyPem = '';
    let certPem = '';
    if (fs.existsSync(certPath)) {
      try {
        const cached = JSON.parse(fs.readFileSync(certPath, 'utf8')) as {
          key?: string;
          cert?: string;
        };
        if (cached.key && cached.cert) {
          keyPem = cached.key;
          certPem = cached.cert;
        }
      } catch {
        // regenerate if corrupted
      }
    }

    if (!keyPem || !certPem) {
      const ips = engine.getState().availableIps.map((i) => i.address);
      const pems = await generateSelfSigned(
        [{ name: 'commonName', value: 'PlatinumFamVideoke' }],
        {
          keyType: 'ec',
          curve: 'P-256',
          algorithm: 'sha256',
          extensions: [
            { name: 'basicConstraints', cA: false },
            { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
            { name: 'extKeyUsage', serverAuth: true },
            {
              name: 'subjectAltName',
              altNames: [
                { type: 2, value: 'localhost' },
                { type: 7, ip: '127.0.0.1' },
                ...ips.map((ip) => ({ type: 7 as const, ip })),
              ],
            },
          ],
        }
      );
      keyPem = pems.private;
      certPem = pems.cert;
      fs.mkdirSync(path.dirname(certPath), { recursive: true });
      fs.writeFileSync(certPath, JSON.stringify({ key: keyPem, cert: certPem }));
    }

    const httpsServer = https.createServer({ key: keyPem, cert: certPem }, app);
    io.attach(httpsServer);
    httpsServer.on('error', () => {
      // Optional companion HTTPS port — do not crash main HTTP server if busy
    });
    httpsServer.listen(HTTPS_PORT, '0.0.0.0', () => {
      const st = engine.getState();
      console.log(`   Phone Mic HTTPS: https://${st.selectedHostIp}:${HTTPS_PORT}/remote`);
    });
  } catch {
    // non-fatal if companion HTTPS fails
  }
}

httpServer.listen(PORT, '0.0.0.0', () => {
  const st = engine.getState();
  console.log('\n=======================================================');
  console.log('   PLATINUM FAM VIDEOKE — CLASSIC FILIPINO KARAOKE');
  console.log('=======================================================');
  console.log(`   TV Screen     : http://localhost:${PORT}/tv`);
  console.log(`   Host Dashboard: http://localhost:${PORT}/host`);
  console.log(`   Phone QR URL  : ${st.remoteUrl}`);
  console.log(`   Songbook Size : ${st.totalSongs.toLocaleString()} songs`);
  console.log('=======================================================\n');
  void startCompanionHttpsServer();
});
