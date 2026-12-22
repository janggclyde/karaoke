declare module 'yt-search' {
  export interface YtSearchVideo {
    videoId: string;
    title: string;
    url: string;
    seconds: number;
    timestamp: string;
    thumbnail?: string;
    author?: {
      name?: string;
      url?: string;
    };
  }

  export interface YtPlaylistVideo {
    videoId: string;
    title: string;
    author?: {
      name?: string;
      url?: string;
    };
    duration?: {
      seconds?: number;
      timestamp?: string;
    };
  }

  export interface YtSearchResult {
    videos: YtSearchVideo[];
    lists?: Array<{ listId: string; title: string; videoCount?: number }>;
    channels?: Array<{ name: string; url: string }>;
  }

  export interface YtPlaylistResult {
    title?: string;
    videos: YtPlaylistVideo[];
  }

  function yts(query: string): Promise<YtSearchResult>;
  function yts(opts: { videoId: string }): Promise<YtSearchVideo>;
  function yts(opts: { listId: string }): Promise<YtPlaylistResult>;
  export default yts;
}
