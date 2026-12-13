export interface Segment {
  /** seconds */
  start: number;
  /** seconds */
  end: number;
  text: string;
}

export type TranscriptSource =
  | "captions"
  | "auto-captions"
  | "whisper:groq"
  | "whisper:openai"
  | "whisper:custom"
  | "whisper:local";

export interface VideoMeta {
  url: string;
  id: string;
  platform: string;
  title: string;
  uploader?: string;
  uploadDate?: string;
  duration?: number;
  /** Post caption / video description. For reels this often holds useful text. */
  description?: string;
  language?: string;
  viewCount?: number;
  likeCount?: number;
  thumbnail?: string;
  /** Caption tracks the platform offers. */
  captionLangs: string[];
  autoCaptionLangs: string[];
}

export interface Transcript extends VideoMeta {
  source: TranscriptSource;
  /** Language of the transcript text. */
  transcriptLang?: string;
  text: string;
  segments: Segment[];
  fetchedAt: string;
}
