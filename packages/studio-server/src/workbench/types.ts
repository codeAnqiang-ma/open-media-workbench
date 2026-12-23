export type PublishPlatformId =
  | "douyin"
  | "xiaohongshu"
  | "wechat_channels"
  | "bilibili"
  | "youtube";

export interface WorkbenchConfig {
  version: string;
  platforms: PublishPlatformId[];
  /** Folders outside the workspace whose media also shows up in the library. */
  extraAssetDirs: string[];
}

export type AssetKind = "video" | "image" | "audio";

export interface AssetRecord {
  id: string;
  kind: AssetKind;
  fileName: string;
  /** Path relative to the workspace; absolute when the file lives outside it. */
  relPath: string;
  /** "素材库" or the video whose folder holds the file. */
  source: string;
  sizeBytes: number;
  mtimeMs: number;
  durationSec: number;
  width: number;
  height: number;
  contactSheetRelPath: string;
}

export interface AssetNote {
  summary: string;
  tags: string[];
}

export type AssetView = AssetRecord & AssetNote;

export type FindingLevel = "red" | "yellow";

export interface ComplianceFinding {
  level: FindingLevel;
  category: string;
  matched: string;
  rule: string;
  suggestion: string;
  lineIndex?: number;
  timecode?: string;
}

export interface AuditFinding {
  id: string;
  level: FindingLevel;
  domain: "video" | "audio" | "subtitle";
  category: string;
  /** Null when the finding is about the whole video. */
  startSec: number | null;
  endSec: number | null;
  message: string;
  suggestion: string;
}

export interface AuditMetrics {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  integratedLufs: number | null;
  truePeakDbfs: number | null;
  subtitleCueCount: number;
}

export interface AuditReport {
  id: string;
  createdAt: string;
  videoRelPath: string;
  videoMtimeMs: number;
  srtRelPath: string | null;
  redCount: number;
  yellowCount: number;
  metrics: AuditMetrics;
  /** Whether the model read the subtitles for wrong characters; "off" when none is set up. */
  typoCheck?: "done" | "failed" | "off";
  findings: AuditFinding[];
}

export interface DouyinVideoRow {
  id: string;
  title: string;
  publishTime: string;
  contentType: "video" | "image";
  durationSec: number;
  views: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  completionRatePct: number;
  avgWatchSec: number;
  bounce2sPct: number;
  completion5sPct: number;
  newFollowers: number;
  coldStartWarning: boolean;
}

export interface RetentionCohortStats {
  count: number;
  medianViews: number;
  avgViews: number;
  medianCompletionPct: number;
  medianBounce2sPct: number;
  medianCompletion5sPct: number;
  avgWatchSec: number;
}

export interface RetentionSummary {
  updatedAt: string;
  totalRows: number;
  videoStats: RetentionCohortStats;
  imageStats: RetentionCohortStats;
  rows: Array<
    DouyinVideoRow & {
      bounce2sDelta: number | null;
      bounce2sStatus: "good" | "warn" | "neutral";
      completion5sDelta: number | null;
      completion5sStatus: "good" | "warn" | "neutral";
      completionDelta: number | null;
      completionStatus: "good" | "warn" | "neutral";
    }
  >;
}

export interface RetentionMoment {
  sec: number;
  subtitle: string | null;
  frames: Array<{ sec: number; relPath: string }>;
}

export interface PublishPlatformSpec {
  id: PublishPlatformId;
  name: string;
  titleLimit: number;
  /** Cover ratios the platform's upload page asks for. */
  covers: CoverRatio[];
  preferPortrait: boolean;
  creatorUrl: string;
}

export type CoverRatio = "3:4" | "4:3" | "16:9" | "9:16" | "1:1" | "other";

/** `filled` means the upload form is complete and waits for the creator's own check. */
export type PublishStatus = "todo" | "filled" | "published";

export interface PublishEntry {
  title: string;
  description: string;
  tags: string[];
  /** Relative to the video folder; empty means the workbench picks one. */
  video: string;
  status: PublishStatus;
  url: string;
}

/** 视频信息.json, the only file the workbench writes into a video folder. */
export interface VideoInfoFile {
  title: string;
  type: string;
  publish: Partial<Record<PublishPlatformId, PublishEntry>>;
}

export type VideoStepId = "script" | "material" | "edit" | "check" | "cover" | "publish" | "review";
export type VideoStepState = "done" | "doing" | "attention" | "todo" | "skipped";

export interface VideoStep {
  id: VideoStepId;
  state: VideoStepState;
  detail: string;
}

export interface VideoFile {
  name: string;
  /** Relative to the workspace. */
  relPath: string;
  sizeBytes: number;
  mtimeMs: number;
}

export interface VideoCut extends VideoFile {
  width: number;
  height: number;
  durationSec: number;
}

export interface VideoCover extends VideoFile {
  width: number;
  height: number;
  ratio: CoverRatio;
}

export interface VideoPublishView extends PublishEntry {
  platform: PublishPlatformId;
  resolvedVideo: string | null;
  issues: string[];
}

export interface VideoProject {
  /** Folder name inside the workspace. */
  id: string;
  title: string;
  type: string;
  updatedAtMs: number;
  thumbRelPath: string | null;
  scripts: VideoFile[];
  subtitles: VideoFile[];
  materialCount: number;
  cuts: VideoCut[];
  covers: VideoCover[];
  /** Folder of the HyperFrames project, relative to the workspace. */
  editorRelPath: string | null;
  audit: AuditReport | null;
  auditStale: boolean;
  data: DouyinVideoRow | null;
  publish: VideoPublishView[];
  steps: VideoStep[];
  nextStep: VideoStepId | null;
}

export interface WorkbenchStatus {
  workspaceRoot: string;
  workspaceName: string;
  ffmpeg: boolean;
  config: WorkbenchConfig;
  model: ModelStatus;
}

export interface ModelStatus {
  configured: boolean;
  baseUrl: string;
  model: string;
}

/** One motion effect the user can put into a video. Paths are relative to the workspace. */
export interface EffectView {
  id: string;
  name: string;
  /** What happens on screen. */
  action: string;
  categories: string[];
  useWhen: string;
  avoidWhen: string;
  notes: string[];
  duration: string;
  /** The folder under 特效库 it belongs to. */
  source: string;
  origin: string;
  keywords: string[];
  dirRelPath: string;
  docRelPath: string;
  entryRelPath: string | null;
  thumbRelPath: string | null;
  sheetRelPath: string | null;
}
