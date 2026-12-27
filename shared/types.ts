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
}

export interface QueueItem {
  queueId: string;
  song: Song;
  singerName: string;
  reservedAt: number;
  priority: boolean;
  reservedBySessionId?: string | null;
}

export type MicMode = 'off' | 'tv_mic' | 'bt_speaker_mic' | 'phone_score' | 'phone_amp';

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
  isBluetooth: boolean;
}

export type ScoreTier = 'superstar' | 'great' | 'good' | 'try_again';

export interface VocalTelemetry {
  queueId: string;
  micConnected: boolean;
  muted?: boolean;
  sessionId?: string;
  source?: 'tv' | 'phone';
  level: number; // 0-100 instantaneous vocal input meter
  pitchHz: number | null; // Fundamental vocal frequency (75..1100 Hz) when voiced
  note: string | null; // Musical note e.g. "A4", "C#4"
  clarity: number; // 0-1 McLeod Pitch Method clarity
  inTune: boolean; // True when singing a clear, stable musical pitch
  voicedSec: number; // Cumulative seconds of detected tonal singing
  elapsedSec: number; // Cumulative seconds of active (unpaused) song playback
  pitchAccuracy: number; // 0-100 pitch intonation, clarity & key consistency
  sustainAndFlow: number; // 0-100 sustained phrase control & smoothness
  voiceProjection: number; // 0-100 vocal SNR above noise floor & song participation
  detectedKey: string | null; // Estimated singer scale e.g. "C Major", "A Minor"
  updatedAt: number;
}

export type WebRtcLinkStatus = 'idle' | 'connecting' | 'live' | 'reconnecting';

export interface WebRtcLinkState {
  queueId: string;
  status: WebRtcLinkStatus;
  rttMs: number | null;
  updatedAt: number;
}

export interface ScoreBreakdown {
  micUsed: boolean;
  pitchAccuracy: number;
  sustainAndFlow: number;
  voiceProjection: number;
  voicedSec: number;
  elapsedSec: number;
  detectedKey: string | null;
}

export interface ScoreResult {
  song: Song;
  singerName: string;
  score: number;
  remark: string;
  tier: ScoreTier;
  timestamp: number;
  breakdown?: ScoreBreakdown;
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
  micMode: MicMode;
  micVolume: number; // 0-150 live phone wireless mic volume on TV (Mode B)
  micEcho: boolean; // Classic videoke vocal echo effect on TV (Mode B)
  phoneMicMuted: boolean; // Bi-directionally synced mute between Host and Singer Phone
  micClaimOpen: boolean; // True when current song mic can be claimed/taken over by any phone
  micResyncSeq: number; // Incremented by Host to force phone mic + WebRTC re-handshake
  webrtcLink: WebRtcLinkState | null; // Live TV WebRTC wireless speaker connection & latency
  armedMicSessions: string[]; // Session IDs of phones with microphone permission armed
  micLive: VocalTelemetry | null;
  tvMicDevices?: AudioInputDeviceInfo[]; // Connected PC / Bluetooth mic inputs discovered on /tv
  selectedTvMicId?: string; // Active PC / Bluetooth mic deviceId ('' = auto)
  tvMicGain?: number; // 50-300% input pre-amp boost for PC / Bluetooth speaker-mics
  btLatencyMs?: number; // 0-400ms Bluetooth speaker/mic wireless sync offset
  tvMicTesting?: boolean; // True when live mic check is active during idle standby
  selectedHostIp: string;
  availableIps: NetworkInterfaceInfo[];
  serverPort: number;
  httpsPort?: number;
  remoteUrl: string;
  totalSongs: number;
  hallOfFame: HallOfFameEntry[];
  backgrounds: string[];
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

export interface WebRtcSignalMessage {
  queueId: string;
  fromSessionId: string;
  target: 'tv' | 'phone';
  toSessionId?: string;
  signal: {
    type: 'ready' | 'offer' | 'answer' | 'candidate' | 'hangup';
    sdp?: RTCSessionDescriptionInit;
    candidate?: RTCIceCandidateInit;
  };
}
