import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { mkdir, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface MediaProbeInfo {
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  hasAudio: boolean;
  sizeBytes: number;
  mtimeMs: number;
}

export async function runToolCommand(
  bin: string,
  args: string[],
  timeoutMs = 120_000,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
  try {
    const res = await execFileAsync(bin, args, {
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
    });
    return { stdout: res.stdout, stderr: res.stderr, exitCode: 0 };
  } catch (err) {
    const e = err as { stdout?: string; stderr?: string; code?: number; message?: string };
    return {
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? e.message ?? "",
      exitCode: typeof e.code === "number" ? e.code : 1,
    };
  }
}

export async function checkBinaryAvailable(bin: string): Promise<boolean> {
  const res = await runToolCommand(bin, ["-version"], 8_000);
  return res.exitCode === 0;
}

function parseRationalFps(raw?: string): number {
  if (!raw || raw === "0/0") return 0;
  const [n, d] = raw.split("/").map(Number);
  if (!n || !d || !Number.isFinite(n) || !Number.isFinite(d)) return 0;
  return Math.round((n / d) * 100) / 100;
}

export async function probeMediaFile(filePath: string): Promise<MediaProbeInfo> {
  const fileStat = await stat(filePath);
  const res = await runToolCommand(
    "ffprobe",
    [
      "-v",
      "error",
      "-show_entries",
      "format=duration:stream=codec_type,width,height,r_frame_rate,avg_frame_rate:stream_side_data=rotation",
      "-of",
      "json",
      filePath,
    ],
    20_000,
  );
  if (res.exitCode !== 0) {
    throw new Error(`ffprobe 失败: ${res.stderr.trim() || filePath}`);
  }
  const parsed = JSON.parse(res.stdout) as {
    format?: { duration?: string };
    streams?: Array<{
      codec_type?: string;
      width?: number;
      height?: number;
      r_frame_rate?: string;
      avg_frame_rate?: string;
      side_data_list?: Array<{ rotation?: number }>;
    }>;
  };
  const streams = parsed.streams ?? [];
  const video = streams.find((s) => s.codec_type === "video");
  const hasAudio = streams.some((s) => s.codec_type === "audio");
  const durationSec = Math.max(0, Number(parsed.format?.duration ?? 0) || 0);
  const fps =
    parseRationalFps(video?.avg_frame_rate) || parseRationalFps(video?.r_frame_rate) || 30;
  // Phones store a portrait clip as a landscape frame plus a rotation.
  const rotation = video?.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  const [width, height] =
    Math.abs(rotation) % 180 === 90
      ? [video?.height ?? 0, video?.width ?? 0]
      : [video?.width ?? 0, video?.height ?? 0];
  return {
    durationSec: Math.round(durationSec * 100) / 100,
    width,
    height,
    fps,
    hasAudio,
    sizeBytes: fileStat.size,
    mtimeMs: Math.round(fileStat.mtimeMs),
  };
}

export async function probeImageDimensions(
  imagePath: string,
): Promise<{ width: number; height: number }> {
  const res = await runToolCommand(
    "ffprobe",
    [
      "-v",
      "error",
      "-select_streams",
      "v:0",
      "-show_entries",
      "stream=width,height",
      "-of",
      "json",
      imagePath,
    ],
    15_000,
  );
  if (res.exitCode !== 0) {
    throw new Error(`无法读取图片尺寸: ${res.stderr.trim() || imagePath}`);
  }
  const parsed = JSON.parse(res.stdout) as {
    streams?: Array<{ width?: number; height?: number }>;
  };
  const stream = parsed.streams?.[0];
  return {
    width: stream?.width ?? 0,
    height: stream?.height ?? 0,
  };
}

const SHEET_POINTS = [0.1, 0.35, 0.6, 0.85] as const;
const SHEET_CELL = "scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:-1:-1,setsar=1";

/** Four frames of a video in one picture. It jumps to each one, so a long recording is as quick as a short clip. */
export async function generateContactSheet(
  videoPath: string,
  video: { durationSec: number; width: number; height: number },
  outputPath: string,
): Promise<void> {
  await mkdir(dirname(outputPath), { recursive: true });
  const cells = SHEET_POINTS.map((_, i) => `[${i}:v]${SHEET_CELL}[c${i}]`);
  const grid = "[c0][c1][c2][c3]xstack=inputs=4:layout=0_0|w0_0|0_h0|w0_h0[out]";
  const draw = (seek: string[]) => {
    const inputs = SHEET_POINTS.flatMap((at) => {
      return [...seek, "-ss", (video.durationSec * at).toFixed(2), "-i", videoPath];
    });
    return runToolCommand(
      "ffmpeg",
      [
        ...["-y", "-v", "error", ...inputs, "-filter_complex", [...cells, grid].join(";")],
        ...["-map", "[out]", "-frames:v", "1", "-q:v", "3", outputPath],
      ],
      45_000,
    );
  };
  // Decoding up to an exact frame of a 4K recording takes seconds, and a phone writes a key frame
  // every second, so the nearest one will do. Footage with few key frames falls through to exact.
  if (video.width * video.height > 2560 * 1440) {
    const quick = await draw(["-noaccurate_seek", "-skip_frame", "nokey"]);
    if (quick.exitCode === 0 && existsSync(outputPath)) return;
  }
  const res = await draw([]);
  if (res.exitCode !== 0) throw new Error(`没能读出画面：${res.stderr.trim()}`);
}

export function formatTimecode(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, "0")}:${rem.toFixed(2).padStart(5, "0")}`;
}
