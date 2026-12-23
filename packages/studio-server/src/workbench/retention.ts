import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { extname, join, relative } from "node:path";
import AdmZip from "adm-zip";
import { ensureWorkspaceInitialized, getWorkspacePaths } from "./config.js";
import { probeMediaFile, runToolCommand } from "./mediaProbe.js";
import { loadWorkbenchIndex, saveWorkbenchIndex } from "./store.js";
import { parseSrt } from "./subtitles.js";
import type {
  DouyinVideoRow,
  RetentionCohortStats,
  RetentionMoment,
  RetentionSummary,
} from "./types.js";

/** Standard 16 columns exported by Douyin Creator Platform (抖音创作者中心 -> 作品列表导出.xlsx). */
export const DOUYIN_16_COLUMNS = [
  "作品名称",
  "发布时间",
  "作品类型",
  "作品时长",
  "播放量",
  "完播率",
  "平均播放时长",
  "2s跳出率",
  "5s完播率",
  "点赞量",
  "评论量",
  "分享量",
  "收藏量",
  "净增粉丝数",
  "主页访问量",
  "作品状态",
] as const;

function decodeXmlEntities(str: string): string {
  return str
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

function escapeXml(str: string): string {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function colLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function indexToColLetters(idx: number): string {
  let n = idx + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Zero-external-dependency XLSX table parser using bundled adm-zip. */
export function parseXlsxRows(buffer: Buffer): string[][] {
  const zip = new AdmZip(buffer);
  const sharedEntry = zip.getEntry("xl/sharedStrings.xml");
  const sharedStrings: string[] = [];
  if (sharedEntry) {
    const xml = sharedEntry.getData().toString("utf8");
    const siRe = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRe.exec(xml)) !== null) {
      const inner = siMatch[1] ?? "";
      const texts: string[] = [];
      const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRe.exec(inner)) !== null) {
        texts.push(decodeXmlEntities(tMatch[1] ?? ""));
      }
      sharedStrings.push(texts.join(""));
    }
  }

  const sheetEntry =
    zip.getEntry("xl/worksheets/sheet1.xml") ??
    zip.getEntries().find((e) => /^xl\/worksheets\/sheet\d+\.xml$/.test(e.entryName));
  if (!sheetEntry) return [];

  const sheetXml = sheetEntry.getData().toString("utf8");
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null) {
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/g;
    let cMatch: RegExpExecArray | null;
    let fallbackCol = 0;
    while ((cMatch = cellRe.exec(rowMatch[1] ?? "")) !== null) {
      const attrs = cMatch[1] ?? "";
      const body = cMatch[2] ?? "";
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/);
      const colIdx = refMatch ? colLettersToIndex(refMatch[1]!) : fallbackCol;
      fallbackCol = colIdx + 1;
      const typeMatch = attrs.match(/\bt="([^"]+)"/);
      const cellType = typeMatch ? typeMatch[1] : "";

      let value = "";
      if (cellType === "inlineStr") {
        const tParts: string[] = [];
        const tRe = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tm: RegExpExecArray | null;
        while ((tm = tRe.exec(body)) !== null) tParts.push(decodeXmlEntities(tm[1] ?? ""));
        value = tParts.join("");
      } else {
        const vMatch = body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/);
        const rawV = vMatch ? decodeXmlEntities(vMatch[1] ?? "") : "";
        if (cellType === "s") {
          value = sharedStrings[Number(rawV)] ?? rawV;
        } else {
          value = rawV;
        }
      }
      cells[colIdx] = value.trim();
    }
    if (cells.some((c) => c && c.trim().length > 0)) {
      rows.push(cells.map((c) => c ?? ""));
    }
  }
  return rows;
}

/** Zero-external-dependency minimal valid XLSX builder (used for demo & roundtrip tests). */
export function buildSimpleXlsxBuffer(
  headers: readonly string[],
  dataRows: readonly (readonly (string | number)[])[],
): Buffer {
  const allRows: Array<readonly (string | number)[]> = [headers, ...dataRows];
  const xmlRows = allRows
    .map((row, rIdx) => {
      const cells = row
        .map((val, cIdx) => {
          const ref = `${indexToColLetters(cIdx)}${rIdx + 1}`;
          if (typeof val === "number" && Number.isFinite(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(String(val))}</t></is></c>`;
        })
        .join("");
      return `<row r="${rIdx + 1}">${cells}</row>`;
    })
    .join("");

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${xmlRows}</sheetData></worksheet>`;

  const zip = new AdmZip();
  zip.addFile(
    "[Content_Types].xml",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
      "utf8",
    ),
  );
  zip.addFile(
    "_rels/.rels",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
      "utf8",
    ),
  );
  zip.addFile(
    "xl/workbook.xml",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="作品数据" sheetId="1" r:id="rId1"/></sheets>
</workbook>`,
      "utf8",
    ),
  );
  zip.addFile(
    "xl/_rels/workbook.xml.rels",
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
      "utf8",
    ),
  );
  zip.addFile("xl/worksheets/sheet1.xml", Buffer.from(sheetXml, "utf8"));
  return zip.toBuffer();
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  const s = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (inQuotes) {
      if (ch === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && s[i + 1] === "\n") i++;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);
  return rows;
}

function parseNumber(raw: string): number {
  const clean = (raw || "").replace(/[,，%\s秒s]/gi, "").trim();
  if (!clean) return 0;
  if (clean.endsWith("万")) return (Number(clean.slice(0, -1)) || 0) * 10_000;
  const n = Number(clean);
  return Number.isFinite(n) ? n : 0;
}

function parsePercent(raw: string): number {
  const trimmed = (raw || "").trim();
  if (!trimmed) return 0;
  const hasPct = trimmed.includes("%");
  const n = parseNumber(trimmed);
  if (!hasPct && n > 0 && n <= 1) return Math.round(n * 10000) / 100;
  return Math.round(n * 100) / 100;
}

function parseDurationSec(raw: string): number {
  const trimmed = (raw || "").trim();
  if (!trimmed) return 0;
  const mmss = trimmed.match(/^(\d+):(\d+(?:\.\d+)?)$/);
  if (mmss) return Math.round((Number(mmss[1]) * 60 + Number(mmss[2])) * 100) / 100;
  return parseNumber(trimmed);
}

function findColumn(headers: string[], aliases: string[]): number {
  return headers.findIndex((h) => aliases.some((a) => h.replace(/\s+/g, "").includes(a)));
}

export function normalizeDouyinTable(rows: string[][]): DouyinVideoRow[] {
  if (rows.length < 2) return [];
  const headerIdx = rows.findIndex((r) => r.some((c) => c.includes("作品") || c.includes("播放")));
  if (headerIdx < 0) return [];
  const headers = rows[headerIdx]!.map((h) => h.trim());

  const cTitle = findColumn(headers, ["作品名称", "作品标题", "标题", "描述"]);
  const cTime = findColumn(headers, ["发布时间", "时间"]);
  const cType = findColumn(headers, ["作品类型", "体裁", "类型"]);
  const cDur = findColumn(headers, ["作品时长", "视频时长", "时长"]);
  const cViews = findColumn(headers, ["播放量", "浏览量"]);
  const cComp = findColumn(headers, ["完播率"]);
  const cAvgWatch = findColumn(headers, ["平均播放时长", "人均播放时长"]);
  const cBounce2s = findColumn(headers, ["2s跳出率", "2秒跳出率", "跳出率"]);
  const cComp5s = findColumn(headers, ["5s完播率", "5秒完播率"]);
  const cLikes = findColumn(headers, ["点赞"]);
  const cComments = findColumn(headers, ["评论"]);
  const cShares = findColumn(headers, ["分享", "转发"]);
  const cFavs = findColumn(headers, ["收藏"]);
  const cFans = findColumn(headers, ["净增粉丝", "涨粉", "新增粉丝"]);

  const out: DouyinVideoRow[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i]!;
    const title = (cTitle >= 0 ? r[cTitle] : r[0])?.trim() || "";
    const publishTime = (cTime >= 0 ? r[cTime] : r[1])?.trim() || "";
    if (!title && !publishTime) continue;

    const typeRaw = (cType >= 0 ? r[cType] : "") || "";
    const contentType: "video" | "image" = /图文|图集|图片/.test(typeRaw) ? "image" : "video";
    const views = Math.round(parseNumber(cViews >= 0 ? (r[cViews] ?? "") : ""));
    const dedupKey = `${publishTime}::${title}`;

    out.push({
      id: dedupKey,
      title: title || `作品-${i}`,
      publishTime: publishTime || `unknown-${i}`,
      contentType,
      durationSec: parseDurationSec(cDur >= 0 ? (r[cDur] ?? "") : ""),
      views,
      likes: Math.round(parseNumber(cLikes >= 0 ? (r[cLikes] ?? "") : "")),
      comments: Math.round(parseNumber(cComments >= 0 ? (r[cComments] ?? "") : "")),
      shares: Math.round(parseNumber(cShares >= 0 ? (r[cShares] ?? "") : "")),
      favorites: Math.round(parseNumber(cFavs >= 0 ? (r[cFavs] ?? "") : "")),
      completionRatePct: parsePercent(cComp >= 0 ? (r[cComp] ?? "") : ""),
      avgWatchSec: parseDurationSec(cAvgWatch >= 0 ? (r[cAvgWatch] ?? "") : ""),
      bounce2sPct: parsePercent(cBounce2s >= 0 ? (r[cBounce2s] ?? "") : ""),
      completion5sPct: parsePercent(cComp5s >= 0 ? (r[cComp5s] ?? "") : ""),
      newFollowers: Math.round(parseNumber(cFans >= 0 ? (r[cFans] ?? "") : "")),
      coldStartWarning: views < 500,
    });
  }
  return out;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const val = sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
  return Math.round(val * 100) / 100;
}

function average(values: number[]): number {
  if (values.length === 0) return 0;
  return Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100;
}

function computeCohort(rows: DouyinVideoRow[]): RetentionCohortStats {
  return {
    count: rows.length,
    medianViews: Math.round(median(rows.map((r) => r.views))),
    avgViews: Math.round(average(rows.map((r) => r.views))),
    medianCompletionPct: median(rows.map((r) => r.completionRatePct)),
    medianBounce2sPct: median(rows.map((r) => r.bounce2sPct)),
    medianCompletion5sPct: median(rows.map((r) => r.completion5sPct)),
    avgWatchSec: average(rows.map((r) => r.avgWatchSec)),
  };
}

export function summarizeRetentionRows(rows: DouyinVideoRow[]): RetentionSummary {
  const videoRows = rows.filter((r) => r.contentType === "video");
  const imageRows = rows.filter((r) => r.contentType === "image");
  const videoStats = computeCohort(videoRows);
  const imageStats = computeCohort(imageRows);

  const enriched = rows
    .slice()
    .sort((a, b) => b.publishTime.localeCompare(a.publishTime))
    .map((r) => {
      const cohort = r.contentType === "video" ? videoStats : imageStats;
      if (cohort.count === 0) {
        return {
          ...r,
          bounce2sDelta: null,
          bounce2sStatus: "neutral" as const,
          completion5sDelta: null,
          completion5sStatus: "neutral" as const,
          completionDelta: null,
          completionStatus: "neutral" as const,
        };
      }
      const bounce2sDelta = Math.round((r.bounce2sPct - cohort.medianBounce2sPct) * 100) / 100;
      const completion5sDelta =
        Math.round((r.completion5sPct - cohort.medianCompletion5sPct) * 100) / 100;
      const completionDelta =
        Math.round((r.completionRatePct - cohort.medianCompletionPct) * 100) / 100;

      // Direction-safe evaluation: for 2s bounce, lower (<= 0) is better; for completion, higher (>= 0) is better.
      return {
        ...r,
        bounce2sDelta,
        bounce2sStatus: bounce2sDelta <= 0 ? ("good" as const) : ("warn" as const),
        completion5sDelta,
        completion5sStatus: completion5sDelta >= 0 ? ("good" as const) : ("warn" as const),
        completionDelta,
        completionStatus: completionDelta >= 0 ? ("good" as const) : ("warn" as const),
      };
    });

  return {
    updatedAt: new Date().toISOString(),
    totalRows: rows.length,
    videoStats,
    imageStats,
    rows: enriched,
  };
}

export async function importDouyinBuffer(
  workspaceRoot: string,
  fileName: string,
  buffer: Buffer,
): Promise<{ imported: number; deduplicated: number; summary: RetentionSummary }> {
  const ext = extname(fileName).toLowerCase();
  const table = ext === ".xlsx" ? parseXlsxRows(buffer) : parseCsvRows(buffer.toString("utf8"));
  return importDouyinParsedRows(workspaceRoot, normalizeDouyinTable(table));
}

async function importDouyinParsedRows(
  workspaceRoot: string,
  incoming: DouyinVideoRow[],
): Promise<{ imported: number; deduplicated: number; summary: RetentionSummary }> {
  const index = await loadWorkbenchIndex(workspaceRoot);
  // Deduplicate by exact-to-second publishTime (plus fallback title if publishTime is blank)
  const byKey = new Map<string, DouyinVideoRow>();
  for (const existing of index.retentionRows) {
    byKey.set(existing.publishTime || existing.id, existing);
  }
  let imported = 0;
  let deduplicated = 0;
  for (const row of incoming) {
    const key = row.publishTime || row.id;
    if (byKey.has(key)) deduplicated++;
    else imported++;
    byKey.set(key, row);
  }
  index.retentionRows = Array.from(byKey.values());
  await saveWorkbenchIndex(workspaceRoot, index);
  return { imported, deduplicated, summary: summarizeRetentionRows(index.retentionRows) };
}

const FRAME_OFFSETS = [-2, -1, 0, 1] as const;

/** The picture and the line around one second, so a drop in the curve can be looked at directly. */
export async function readRetentionMoment(
  workspaceRoot: string,
  input: { videoPath: string; srtPath?: string; sec: number },
): Promise<RetentionMoment> {
  await ensureWorkspaceInitialized(workspaceRoot);
  const paths = getWorkspacePaths(workspaceRoot);
  const probe = await probeMediaFile(input.videoPath);
  const sec = Math.min(Math.max(0, input.sec), Math.max(0, probe.durationSec - 0.1));
  const times = Array.from(
    new Set(FRAME_OFFSETS.map((d) => Math.min(probe.durationSec - 0.05, Math.max(0, sec + d)))),
  );
  const frames = await Promise.all(
    times.map(async (at) => {
      const key = createHash("sha1")
        .update(`${input.videoPath}|${probe.mtimeMs}|${at.toFixed(2)}`)
        .digest("hex")
        .slice(0, 16);
      const out = join(paths.momentsDir, `${key}.jpg`);
      if (!existsSync(out)) {
        const res = await runToolCommand("ffmpeg", [
          ...["-y", "-v", "error", "-ss", at.toFixed(2), "-i", input.videoPath],
          ...["-frames:v", "1", "-vf", "scale=-2:640", "-q:v", "3", out],
        ]);
        if (res.exitCode !== 0) throw new Error("没能读出这一秒的画面");
      }
      return {
        sec: Math.round(at * 10) / 10,
        relPath: relative(paths.root, out).replaceAll("\\", "/"),
      };
    }),
  );
  const cues =
    input.srtPath && existsSync(input.srtPath)
      ? parseSrt(await readFile(input.srtPath, "utf8"))
      : [];
  return {
    sec,
    subtitle: cues.find((c) => sec >= c.startSec - 0.2 && sec <= c.endSec + 0.2)?.text ?? null,
    frames,
  };
}
