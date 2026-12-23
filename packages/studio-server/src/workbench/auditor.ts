import { randomUUID } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { findTypos, type Typo } from "./assist.js";
import { ensureWorkspaceInitialized, getWorkspacePaths, readCustomTermsCsv } from "./config.js";
import { scanTextCompliance } from "./compliance.js";
import { formatTimecode, probeMediaFile, runToolCommand } from "./mediaProbe.js";
import { modelStatus } from "./model.js";
import { parseSrt, type ScriptCue } from "./subtitles.js";
import { loadWorkbenchIndex, saveWorkbenchIndex } from "./store.js";
import type { AuditFinding, AuditReport } from "./types.js";

interface WhiteFlashEvent {
  startSec: number;
  endSec: number;
  frames: number;
}

function parseBlackDetects(
  stderr: string,
): Array<{ start: number; end: number; duration: number }> {
  const out: Array<{ start: number; end: number; duration: number }> = [];
  const re = /black_start:([\d.]+)\s+black_end:([\d.]+)\s+black_duration:([\d.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(stderr)) !== null) {
    out.push({ start: Number(m[1]), end: Number(m[2]), duration: Number(m[3]) });
  }
  return out;
}

function parseFreezeDetects(
  stderr: string,
  videoDuration: number,
): Array<{ start: number; end: number; duration: number }> {
  const starts: number[] = [];
  const ends: Array<{ end: number; duration: number }> = [];
  const startRe = /freeze_start:\s*([\d.]+)/g;
  const endRe =
    /freeze_duration:\s*([\d.]+)[\s\S]{0,60}?freeze_end:\s*([\d.]+)|freeze_end:\s*([\d.]+)[\s\S]{0,60}?freeze_duration:\s*([\d.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = startRe.exec(stderr)) !== null) starts.push(Number(m[1]));
  while ((m = endRe.exec(stderr)) !== null) {
    if (m[1] && m[2]) ends.push({ duration: Number(m[1]), end: Number(m[2]) });
    else if (m[3] && m[4]) ends.push({ end: Number(m[3]), duration: Number(m[4]) });
  }
  const out: Array<{ start: number; end: number; duration: number }> = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!;
    const end = ends[i]?.end ?? videoDuration;
    const duration = ends[i]?.duration ?? Math.max(0, end - start);
    if (duration >= 3) out.push({ start, end, duration });
  }
  return out;
}

/**
 * Parse showinfo frames to catch pure-white flash frames (>= 230 mean luma and <= 1.8 stdev)
 * as short as 1-3 frames (e.g. 2-frame 8.50-8.57s flash in Case 27 sample).
 */
function parseWhiteFlashes(stderr: string, fps: number): WhiteFlashEvent[] {
  const frameStep = 1 / Math.max(1, fps || 30);
  const whitePts: number[] = [];
  const lineRe = /pts_time:([\d.]+).*?mean:\[(\d+)[^\]]*\].*?stdev:\[([\d.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = lineRe.exec(stderr)) !== null) {
    const pts = Number(m[1]);
    const meanY = Number(m[2]);
    const stdevY = Number(m[3]);
    if (meanY >= 230 && stdevY <= 1.8) {
      whitePts.push(pts);
    }
  }
  if (whitePts.length === 0) return [];
  const events: WhiteFlashEvent[] = [];
  let start = whitePts[0]!;
  let prev = whitePts[0]!;
  let count = 1;
  for (let i = 1; i < whitePts.length; i++) {
    const cur = whitePts[i]!;
    if (cur - prev <= frameStep * 2.5) {
      prev = cur;
      count++;
    } else {
      events.push({
        startSec: Math.round(start * 100) / 100,
        endSec: Math.round((prev + frameStep) * 100) / 100,
        frames: count,
      });
      start = cur;
      prev = cur;
      count = 1;
    }
  }
  events.push({
    startSec: Math.round(start * 100) / 100,
    endSec: Math.round((prev + frameStep) * 100) / 100,
    frames: count,
  });
  return events;
}

/**
 * Pair silence_start and silence_end/silence_duration globally across full stderr.
 * Prevents interleaving corruption when ebur128 emits loudness lines in the same FFmpeg graph.
 */
export function parsePairedSilences(
  stderr: string,
  videoDuration: number,
): Array<{ start: number; end: number; duration: number }> {
  const starts: number[] = [];
  const ends: Array<{ end: number; duration: number }> = [];
  const startRe = /silence_start:\s*([-\d.]+)/g;
  const endRe = /silence_end:\s*([-\d.]+)\s*\|\s*silence_duration:\s*([-\d.]+)/g;
  let m: RegExpExecArray | null;
  while ((m = startRe.exec(stderr)) !== null) starts.push(Math.max(0, Number(m[1])));
  while ((m = endRe.exec(stderr)) !== null) {
    ends.push({ end: Math.max(0, Number(m[1])), duration: Math.max(0, Number(m[2])) });
  }
  const out: Array<{ start: number; end: number; duration: number }> = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!;
    const endRec = ends[i];
    const end = endRec ? endRec.end : videoDuration;
    const duration = endRec ? endRec.duration : Math.max(0, end - start);
    if (duration >= 1.2) {
      out.push({
        start: Math.round(start * 100) / 100,
        end: Math.round(end * 100) / 100,
        duration: Math.round(duration * 100) / 100,
      });
    }
  }
  return out;
}

function parseEbur128Summary(stderr: string): {
  integratedLufs: number | null;
  truePeakDbfs: number | null;
  loudnessRangeLu: number | null;
} {
  const summaryIdx = stderr.lastIndexOf("Summary:");
  const tail = summaryIdx >= 0 ? stderr.slice(summaryIdx) : stderr;
  const iMatch = tail.match(/I:\s*([-\d.]+)\s*LUFS/);
  const lraMatch = tail.match(/LRA:\s*([-\d.]+)\s*LU/);
  const peakMatch = tail.match(/Peak:\s*([-\d.]+)\s*dBFS/);
  return {
    integratedLufs: iMatch ? Number(iMatch[1]) : null,
    loudnessRangeLu: lraMatch ? Number(lraMatch[1]) : null,
    truePeakDbfs: peakMatch ? Number(peakMatch[1]) : null,
  };
}

export interface RunAuditOptions {
  videoPath: string;
  srtPath?: string;
}

const SCAN_TIMEOUT_MS = 15 * 60_000;

/** The rest of the check never depends on the model, so losing it only skips the wrong characters. */
async function scanTypos(
  cues: ScriptCue[],
): Promise<{ state: "done" | "failed" | "off"; typos: Typo[] }> {
  if (cues.length === 0 || !(await modelStatus()).configured) return { state: "off", typos: [] };
  try {
    return { state: "done", typos: await findTypos(cues) };
  } catch {
    return { state: "failed", typos: [] };
  }
}

/**
 * Checks a finished video for faults a program can measure: black and white frames, a still
 * picture, silence, clipping, loudness, subtitle length and risky words. The file is only read.
 */
export async function runReadOnlyVideoAudit(
  workspaceRoot: string,
  options: RunAuditOptions,
): Promise<AuditReport> {
  await ensureWorkspaceInitialized(workspaceRoot);
  const paths = getWorkspacePaths(workspaceRoot);
  const absVideo = resolve(options.videoPath);
  if (!existsSync(absVideo)) throw new Error("没有找到这个视频文件");
  const absSrt = options.srtPath ? resolve(options.srtPath) : null;

  const [probe, info, customTerms] = await Promise.all([
    probeMediaFile(absVideo),
    stat(absVideo),
    readCustomTermsCsv(workspaceRoot),
  ]);
  const cues = absSrt && existsSync(absSrt) ? parseSrt(await readFile(absSrt, "utf8")) : [];
  const empty = { stdout: "", stderr: "", exitCode: 0 };
  const [videoScan, audioScan, typoScan] = await Promise.all([
    runToolCommand(
      "ffmpeg",
      [
        ...["-hide_banner", "-nostats", "-v", "info", "-i", absVideo, "-an"],
        ...["-vf", "scale=320:-2,blackdetect=d=0.1:pix_th=0.08,freezedetect=n=-55dB:d=3,showinfo"],
        ...["-f", "null", "-"],
      ],
      SCAN_TIMEOUT_MS,
    ),
    probe.hasAudio
      ? runToolCommand(
          "ffmpeg",
          [
            ...["-hide_banner", "-nostats", "-v", "info", "-i", absVideo, "-vn"],
            ...["-af", "silencedetect=noise=-42dB:d=1.2,ebur128=peak=true"],
            ...["-f", "null", "-"],
          ],
          SCAN_TIMEOUT_MS,
        )
      : Promise.resolve(empty),
    scanTypos(cues),
  ]);
  if (videoScan.exitCode !== 0) throw new Error("视频没能读完，可能是文件损坏或者还在导出");

  const findings: AuditFinding[] = [];
  const push = (f: Omit<AuditFinding, "id">) =>
    findings.push({ ...f, id: `f-${findings.length + 1}` });

  for (const b of parseBlackDetects(videoScan.stderr)) {
    push({
      level: "red",
      domain: "video",
      category: "黑屏",
      startSec: b.start,
      endSec: b.end,
      message: `画面全黑 ${b.duration.toFixed(2)} 秒`,
      suggestion: b.start < 1 ? "把开头的黑色画面剪掉" : "检查这里是否漏放了画面",
    });
  }
  for (const w of parseWhiteFlashes(videoScan.stderr, probe.fps)) {
    push({
      level: "red",
      domain: "video",
      category: "白屏",
      startSec: w.startSec,
      endSec: w.endSec,
      message: `连续 ${w.frames} 帧画面全白`,
      suggestion: "检查两段画面的接缝，去掉多余的白色画面",
    });
  }
  for (const fr of parseFreezeDetects(videoScan.stderr, probe.durationSec)) {
    push({
      level: "yellow",
      domain: "video",
      category: "画面静止",
      startSec: fr.start,
      endSec: fr.end,
      message: `画面 ${fr.duration.toFixed(1)} 秒没有变化`,
      suggestion: "确认是有意停留，还是需要补一个画面",
    });
  }
  for (const s of probe.hasAudio ? parsePairedSilences(audioScan.stderr, probe.durationSec) : []) {
    push({
      level: "yellow",
      domain: "audio",
      category: "没有声音",
      startSec: s.start,
      endSec: s.end,
      message: `连续 ${s.duration.toFixed(1)} 秒没有声音`,
      suggestion: "确认是有意留白，还是漏了配音或音乐",
    });
  }

  const loudness = probe.hasAudio
    ? parseEbur128Summary(audioScan.stderr)
    : { integratedLufs: null, truePeakDbfs: null };
  const wholeVideo = { startSec: null, endSec: null };
  if (!probe.hasAudio) {
    push({
      level: "yellow",
      domain: "audio",
      category: "没有声音",
      ...wholeVideo,
      message: "整条视频没有声音",
      suggestion: "确认导出时是否漏了声音",
    });
  }
  if (loudness.truePeakDbfs !== null && loudness.truePeakDbfs > -0.1) {
    push({
      level: "red",
      domain: "audio",
      category: "声音过大",
      ...wholeVideo,
      message: "最响的地方超过上限，播放时可能会破音",
      suggestion: "把整体音量调低一些再导出",
    });
  }
  if (loudness.integratedLufs !== null && loudness.integratedLufs < -21) {
    push({
      level: "yellow",
      domain: "audio",
      category: "声音偏小",
      ...wholeVideo,
      message: `整体响度 ${loudness.integratedLufs.toFixed(1)} LUFS，比多数短视频小`,
      suggestion: "把整体音量调到 -16 LUFS 左右",
    });
  }

  for (const cue of cues) {
    const at = { startSec: cue.startSec, endSec: cue.endSec };
    const length = cue.text.replace(/\s+/g, "").length;
    if (length > 22) {
      push({
        level: "yellow",
        domain: "subtitle",
        category: "字幕过长",
        ...at,
        message: `这一条有 ${length} 个字：${cue.text}`,
        suggestion: "拆成两条字幕",
      });
    }
    for (const hit of scanTextCompliance(cue.text, { sourceType: "srt", customTerms }).findings) {
      push({
        level: hit.level,
        domain: "subtitle",
        category: hit.category,
        ...at,
        message: `“${hit.matched}”出现在这一句：${cue.text}`,
        suggestion: hit.suggestion,
      });
    }
  }
  for (const { cue, wrong, right } of typoScan.typos) {
    const known = findings.some(
      (f) => f.category === "错别字" && f.startSec === cue.startSec && f.suggestion.includes(right),
    );
    if (known) continue;
    push({
      level: "yellow",
      domain: "subtitle",
      category: "错别字",
      startSec: cue.startSec,
      endSec: cue.endSec,
      message: `“${wrong}”出现在这一句：${cue.text}`,
      suggestion: `可能应该写成“${right}”`,
    });
  }

  findings.sort((a, b) => (a.startSec ?? -1) - (b.startSec ?? -1));
  const id = `check-${randomUUID().slice(0, 8)}`;
  const report: AuditReport = {
    id,
    createdAt: new Date().toISOString(),
    videoRelPath: relative(paths.root, absVideo).replaceAll("\\", "/"),
    videoMtimeMs: Math.round(info.mtimeMs),
    srtRelPath: absSrt ? relative(paths.root, absSrt).replaceAll("\\", "/") : null,
    redCount: findings.filter((f) => f.level === "red").length,
    yellowCount: findings.filter((f) => f.level === "yellow").length,
    metrics: {
      durationSec: probe.durationSec,
      width: probe.width,
      height: probe.height,
      fps: probe.fps,
      integratedLufs: loudness.integratedLufs,
      truePeakDbfs: loudness.truePeakDbfs,
      subtitleCueCount: cues.length,
    },
    typoCheck: typoScan.state,
    findings,
  };

  const lines = findings.map((f) => {
    const at =
      f.startSec === null || f.endSec === null
        ? "整条视频"
        : `${formatTimecode(f.startSec)} - ${formatTimecode(f.endSec)}`;
    return `- ${f.level === "red" ? "需要修改" : "建议确认"}，${at}，${f.category}：${f.message}。${f.suggestion}。`;
  });
  await writeFile(
    join(paths.auditsDir, `${id}.md`),
    [
      `# 检查结果：${basename(absVideo)}`,
      "",
      ...(lines.length > 0 ? lines : ["没有发现问题。"]),
      "",
    ].join("\n"),
    "utf8",
  );

  const index = await loadWorkbenchIndex(workspaceRoot);
  index.audits = [report, ...index.audits.filter((a) => a.videoRelPath !== report.videoRelPath)];
  await saveWorkbenchIndex(workspaceRoot, index);
  return report;
}
