import { readdir, stat } from "node:fs/promises";
import { extname, join, relative } from "node:path";
import { WORKSPACE_DIRS } from "./config.js";
import type { VideoFile } from "./types.js";

export const VIDEO_EXTS = new Set([".mp4", ".mov", ".m4v", ".webm", ".mkv"]);
export const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
export const AUDIO_EXTS = new Set([".mp3", ".wav", ".m4a", ".aac"]);
const TEXT_EXTS = new Set([".md", ".txt", ".docx"]);

/** New videos get the same four folders the earlier cases use. */
export const NEW_VIDEO_DIRS = {
  material: "01_原始素材",
  working: "02_过程文件",
  editor: "03_动画工程",
  output: "04_导出成片",
} as const;

const DIR_RULES = {
  material: /素材|原片/,
  output: /成片|导出|修改后/,
  cover: /封面/,
  editor: /工程/,
} as const;
const SKIPPED_DIR = /^[._]|录屏|截图|^node_modules$|^qc_review/;
const SCRIPT_NAME = /口播稿|文稿|脚本|讲解稿|解说词|剪辑方案|排镜表/;
const COVER_NAME = /封面|cover/i;
const NOT_A_COVER = /参考|过程|审核|核对/;

export interface VideoFolderFiles {
  scripts: VideoFile[];
  subtitles: VideoFile[];
  materials: VideoFile[];
  cuts: VideoFile[];
  covers: VideoFile[];
  editorRelPath: string | null;
  /** Has the folders of a video, as opposed to a folder that only stores loose files. */
  hasVideoFolders: boolean;
  updatedAtMs: number;
}

type Zone = "material" | "output" | "cover" | "editor" | "root" | "other";

function zoneOf(dirName: string): Zone {
  for (const zone of ["cover", "output", "material", "editor"] as const) {
    if (DIR_RULES[zone].test(dirName)) return zone;
  }
  return "other";
}

export function isWorkspaceOwnDir(name: string): boolean {
  return Object.values(WORKSPACE_DIRS).includes(name as never) || SKIPPED_DIR.test(name);
}

/** Sorts what is already in a video's folder into scripts, footage, finished videos and covers. */
export async function readVideoFolder(root: string, dir: string): Promise<VideoFolderFiles> {
  const out: VideoFolderFiles = {
    scripts: [],
    subtitles: [],
    materials: [],
    cuts: [],
    covers: [],
    editorRelPath: null,
    hasVideoFolders: false,
    updatedAtMs: 0,
  };

  const visit = async (abs: string, zone: Zone, depth: number): Promise<void> => {
    const entries = await readdir(abs, { withFileTypes: true }).catch(() => []);
    if (zone === "editor") {
      if (!out.editorRelPath && entries.some((e) => e.name === "index.html")) {
        out.editorRelPath = relative(root, abs).replaceAll("\\", "/");
        return;
      }
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = join(abs, entry.name);
      if (entry.isDirectory()) {
        if (SKIPPED_DIR.test(entry.name) || depth >= 3) continue;
        const next = zoneOf(entry.name);
        if (zone === "root" && next !== "other") out.hasVideoFolders = true;
        await visit(
          full,
          zone === "root" || (zone === "output" && next === "cover") ? next : zone,
          depth + 1,
        );
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = extname(entry.name).toLowerCase();
      const isVideo = VIDEO_EXTS.has(ext);
      const isImage = IMAGE_EXTS.has(ext);
      const bucket =
        TEXT_EXTS.has(ext) && SCRIPT_NAME.test(entry.name)
          ? out.scripts
          : ext === ".srt"
            ? out.subtitles
            : isImage && (zone === "cover" || (zone !== "other" && COVER_NAME.test(entry.name)))
              ? NOT_A_COVER.test(relative(dir, full))
                ? null
                : out.covers
              : isVideo && zone === "output"
                ? out.cuts
                : (isVideo || isImage || AUDIO_EXTS.has(ext)) &&
                    (zone === "material" || (zone === "root" && isVideo))
                  ? out.materials
                  : null;
      if (!bucket) continue;
      const info = await stat(full);
      const mtimeMs = Math.round(info.mtimeMs);
      out.updatedAtMs = Math.max(out.updatedAtMs, mtimeMs);
      bucket.push({
        name: entry.name,
        relPath: relative(root, full).replaceAll("\\", "/"),
        sizeBytes: info.size,
        mtimeMs,
      });
    }
  };
  await visit(dir, "root", 0);

  const newestFirst = (a: VideoFile, b: VideoFile) => b.mtimeMs - a.mtimeMs;
  out.cuts.sort(newestFirst);
  out.covers.sort(newestFirst);
  out.scripts.sort(newestFirst);
  out.subtitles.sort(newestFirst);
  return out;
}
