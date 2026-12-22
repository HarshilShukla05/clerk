export interface Segment {
  start: number;
  end: number;
  text: string;
}

export interface VideoMeta {
  url: string;
  id: string;
  platform: string;
  title: string;
  uploader?: string;
  uploadDate?: string;
  duration?: number;
  description?: string;
  language?: string;
}

export interface Transcript extends VideoMeta {
  source: "captions" | "auto-captions" | "whisper";
  transcriptLang?: string;
  text: string;
  segments: Segment[];
  fetchedAt: string;
}

/** One video in a profile listing (fetch node "list" job). */
export interface ListEntry {
  url: string;
  id: string;
  title?: string;
  /** Unix seconds. */
  timestamp?: number;
  /** Seconds. */
  duration?: number;
}

export interface ListResult {
  title?: string;
  uploader?: string;
  /** Inside the window, newest first. */
  entries: ListEntry[];
  undated: number;
  warnings: string[];
}

/** What a fetch node returns for a job. A "list" job returns only `list`. */
export interface NodeResult {
  meta: VideoMeta;
  list?: ListResult;
  captions?: { lang: string; auto: boolean; segments: Segment[] };
  audio?: { parts: { idx: number; offset: number; duration: number }[] };
  /** Speech-to-text already done on the node's own GPU. */
  stt?: { language?: string; segments: Segment[]; engine?: string };
}

export interface FetchJob {
  id: string;
  /** "list": list a profile's videos. Only nodes that announce the "list" feature get these. */
  kind?: "video" | "list";
  list?: { urls: string[]; since: number; limit: number };
  url: string;
  lang?: string;
  mode: "auto" | "captions" | "whisper";
  maxDurationSec: number;
  /** False: the service cannot transcribe audio, so the node must (on its own GPU). */
  cloudStt?: boolean;
  /** Jobs with the same mergeKey that run at the same time share one fetch. */
  mergeKey?: string;
}
