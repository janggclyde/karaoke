export type SongCategory =
  | 'OPM Classics'
  | 'OPM Rock'
  | 'English Classics'
  | 'Pop & Duets'
  | '80s & 90s'
  | 'Local';

export const SONG_CATEGORIES: SongCategory[] = [
  'OPM Classics',
  'OPM Rock',
  'English Classics',
  'Pop & Duets',
  '80s & 90s',
  'Local',
];

export type SongSourceType = 'youtube' | 'local';

export type LyricVoice = 'M' | 'F' | 'D';

export interface LyricLine {
  timeMs: number;
  endTimeMs: number;
  text: string;
  voice: LyricVoice;
}

export type LyricsSource = 'custom' | 'lrclib' | 'none';

export interface SongLyricsRecord {
  songId: number;
  lrcText: string | null;
  offsetMs: number;
  source: LyricsSource;
  trackDurationSec?: number | null;
}

export type SongDisplayMode = 'auto' | 'scenic' | 'video';

export interface Song {
  id: number;
  code: string; // 5-digit Platinum-style code e.g. "10001"
  title: string;
  artist: string;
  category: SongCategory;
  sourceType: SongSourceType;
  youtubeId: string | null;
  localPath: string | null;
  durationSec: number | null;
  playCount: number;
  hasCustomLyrics?: boolean;
}

export interface QueueItem {
  queueId: string;
  song: Song;
  singerName: string;
  reservedAt: number;
  priority: boolean;
}

export type ScoreTier = 'superstar' | 'great' | 'good' | 'try_again';

export interface ScoreResult {
  song: Song;
  singerName: string;
  score: number;
  remark: string;
  tier: ScoreTier;
  timestamp: number;
}

export interface HallOfFameEntry {
  id: number;
  songCode: string;
  songTitle: string;
  songArtist: string;
  singerName: string;
  score: number;
  remark: string;
  createdAt: number;
}

export interface DigitInputState {
  digits: string;
  sessionId: string | null;
  matchedSong: Song | null;
  updatedAt: number;
}

export interface TvToast {
  id: string;
  type: 'reserved' | 'invalid' | 'duplicate' | 'info' | 'heal';
  title: string;
  subtitle?: string;
  code?: string;
  createdAt: number;
}

export type SoundboardClip = 'applause' | 'cheer' | 'drumroll' | 'airhorn';

export type VoiceClip =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'reserved'
  | 'invalid'
  | 'already-reserved'
  | 'clear'
  | 'superstar'
  | 'great'
  | 'good'
  | 'try-again';

export type KaraokePhase = 'idle' | 'intro' | 'playing' | 'paused' | 'scoring';

export interface NetworkInterfaceInfo {
  name: string;
  address: string;
}

export interface KaraokeState {
  phase: KaraokePhase;
  currentItem: QueueItem | null;
  queue: QueueItem[];
  lastScore: ScoreResult | null;
  digitInput: DigitInputState;
  volume: number; // 0-100
  muted: boolean;
  qrVisibleDuringPlay: boolean;
  idleBgmEnabled: boolean;
  micScoringEnabled: boolean;
  selectedHostIp: string;
  availableIps: NetworkInterfaceInfo[];
  serverPort: number;
  remoteUrl: string;
  totalSongs: number;
  hallOfFame: HallOfFameEntry[];
  backgrounds: string[];
  customBackdropUrls: string[];
  displayMode: SongDisplayMode;
  activeLyrics: SongLyricsRecord | null;
  playbackCommandSeq: number;
  lastPlaybackCommand: 'play' | 'pause' | 'replay' | null;
  songStartedAt: number | null;
}

export interface SongSearchResult {
  songs: Song[];
  total: number;
  categoryCounts: Record<string, number>;
}

export interface ReserveResponse {
  ok: boolean;
  reason?: 'invalid' | 'duplicate' | 'empty';
  song?: Song;
  queueItem?: QueueItem;
  message: string;
}

export interface YouTubeSearchCandidate {
  youtubeId: string;
  title: string;
  channel: string;
  durationSec: number;
  thumbnail: string;
}
