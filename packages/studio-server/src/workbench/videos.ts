import { mkdir, readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { scanTextCompliance } from "./compliance.js";
import { ensureWorkspaceInitialized, getWorkspacePaths } from "./config.js";
import { probeImageDimensions, probeMediaFile } from "./mediaProbe.js";
import { PLATFORM_SPECS } from "./platforms.js";
import { loadWorkbenchIndex, writeJsonAtomic } from "./store.js";
import type {
  AuditReport,
  CoverRatio,
  DouyinVideoRow,
  PublishEntry,
  PublishPlatformId,
  PublishStatus,
  VideoCover,
  VideoCut,
  VideoFile,
  VideoInfoFile,
  VideoProject,
  VideoPublishView,
  VideoStep,
  VideoStepId,
  WorkbenchConfig,
} from "./types.js";
import { isWorkspaceOwnDir, NEW_VIDEO_DIRS, readVideoFolder } from "./videoFolder.js";

export const VIDEO_INFO_FILE = "视频信息.json";

const STATUSES: readonly PublishStatus[] = ["todo", "filled", "published"];

export function emptyPublishEntry(): PublishEntry {
  return { title: "", description: "", tags: [], video: "", status: "todo", url: "" };
}

function normalizeEntry(raw: Partial<PublishEntry> | undefined): PublishEntry {
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    title: text(raw?.title),
    description: text(raw?.description),
    tags: Array.isArray(raw?.tags)
      ? raw.tags.map((t) => String(t).replace(/^#/, "").trim()).filter(Boolean)
      : [],
    video: text(raw?.video),
    status: STATUSES.includes(raw?.status as PublishStatus)
      ? (raw!.status as PublishStatus)
      : "todo",
    url: text(raw?.url),
  };
}

/** The folder of one video, or an error when the name does not point at one inside the workspace. */
export function resolveVideoDir(workspaceRoot: string, id: string): string {
  const { root } = getWorkspacePaths(workspaceRoot);
  if (!id || id.startsWith(".") || /[\\/]/.test(id) || isWorkspaceOwnDir(id)) {
    throw new Error("没有找到这条视频");
  }
  const dir = join(root, id);
  if (!existsSync(dir)) throw new Error("没有找到这条视频");
  return dir;
}

export async function readVideoInfo(dir: string, id: string): Promise<VideoInfoFile> {
  const file = join(dir, VIDEO_INFO_FILE);
  let raw: Partial<VideoInfoFile> = {};
  if (existsSync(file)) {
    try {
      raw = JSON.parse(await readFile(file, "utf8")) as Partial<VideoInfoFile>;
    } catch {
      throw new Error(`“${id}”里的${VIDEO_INFO_FILE}格式有误，让 WorkBuddy 检查一下这个文件`);
    }
  }
  const publish: VideoInfoFile["publish"] = {};
  for (const { id: platform } of PLATFORM_SPECS) {
    const entry = raw.publish?.[platform];
    if (entry && typeof entry === "object") publish[platform] = normalizeEntry(entry);
  }
  return {
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title.trim() : id,
    type: typeof raw.type === "string" ? raw.type : "",
    publish,
  };
}

export async function updateVideoInfo(
  workspaceRoot: string,
  id: string,
  patch: {
    title?: string;
    type?: string;
    platform?: PublishPlatformId;
    entry?: Partial<PublishEntry>;
  },
): Promise<VideoInfoFile> {
  const dir = resolveVideoDir(workspaceRoot, id);
  const info = await readVideoInfo(dir, id);
  if (patch.title?.trim()) info.title = patch.title.trim();
  if (patch.type !== undefined) info.type = patch.type;
  if (patch.platform && patch.entry && PLATFORM_SPECS.some((p) => p.id === patch.platform)) {
    info.publish[patch.platform] = normalizeEntry({
      ...(info.publish[patch.platform] ?? emptyPublishEntry()),
      ...patch.entry,
    });
  }
  await writeJsonAtomic(join(dir, VIDEO_INFO_FILE), info);
  return info;
}

export async function createVideo(
  workspaceRoot: string,
  input: { title: string; type?: string },
): Promise<string> {
  const { root } = getWorkspacePaths(workspaceRoot);
  await ensureWorkspaceInitialized(workspaceRoot);
  const title = input.title.trim();
  const id = title
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[._ ]+/, "")
    .trim();
  if (!id) throw new Error("先给这条视频起个名字");
  if (isWorkspaceOwnDir(id)) throw new Error("这个名字已经被工作台使用，换一个名字");
  const dir = join(root, id);
  if (existsSync(dir)) throw new Error("已经有一条同名的视频");
  await mkdir(dir);
  for (const sub of Object.values(NEW_VIDEO_DIRS)) await mkdir(join(dir, sub));
  await writeJsonAtomic(join(dir, VIDEO_INFO_FILE), {
    title,
    type: input.type ?? "",
    publish: {},
  } satisfies VideoInfoFile);
  return id;
}

const probeCache = new Map<string, { width: number; height: number; durationSec: number } | null>();

async function probeCached(root: string, file: VideoFile, kind: "video" | "image") {
  const key = `${join(root, file.relPath)}|${file.sizeBytes}|${file.mtimeMs}`;
  const hit = probeCache.get(key);
  if (hit !== undefined) return hit;
  const abs = join(root, file.relPath);
  const probed = await (
    kind === "video"
      ? probeMediaFile(abs)
      : probeImageDimensions(abs).then((d) => ({ ...d, durationSec: 0 }))
  ).catch(() => null);
  const value = probed && probed.width > 0 ? probed : null;
  probeCache.set(key, value);
  return value;
}

const COVER_RATIOS: ReadonlyArray<[CoverRatio, number]> = [
  ["9:16", 9 / 16],
  ["3:4", 3 / 4],
  ["1:1", 1],
  ["4:3", 4 / 3],
  ["16:9", 16 / 9],
];

export function coverRatio(width: number, height: number): CoverRatio {
  const value = width / Math.max(1, height);
  return COVER_RATIOS.find(([, r]) => Math.abs(value / r - 1) < 0.02)?.[0] ?? "other";
}

async function probeAll<T extends VideoCut | VideoCover>(
  root: string,
  files: VideoFile[],
  kind: "video" | "image",
): Promise<T[]> {
  const probed = await Promise.all(
    files.map(async (f) => {
      const p = await probeCached(root, f, kind);
      if (!p) return null;
      return kind === "video"
        ? { ...f, width: p.width, height: p.height, durationSec: p.durationSec }
        : { ...f, width: p.width, height: p.height, ratio: coverRatio(p.width, p.height) };
    }),
  );
  return probed.filter((x) => x !== null) as unknown as T[];
}

function matchesTitle(row: DouyinVideoRow, titles: string[]): boolean {
  const clean = (s: string) =>
    s
      .replace(/#\S+/g, "")
      .replace(/[\s\p{P}\p{S}]/gu, "")
      .toLowerCase();
  const rowTitle = clean(row.title);
  return titles.some((t) => {
    const own = clean(t);
    return (
      own.length >= 4 && rowTitle.length >= 4 && (rowTitle.includes(own) || own.includes(rowTitle))
    );
  });
}

function publishView(
  platform: PublishPlatformId,
  entry: PublishEntry,
  cuts: VideoCut[],
  covers: VideoCover[],
  id: string,
): VideoPublishView {
  const spec = PLATFORM_SPECS.find((p) => p.id === platform)!;
  const chosen = entry.video ? cuts.find((c) => c.relPath === `${id}/${entry.video}`) : undefined;
  const fits = cuts.find((c) => c.height > c.width === spec.preferPortrait);
  const issues: string[] = [];
  const length = Array.from(entry.title).length;
  if (length > spec.titleLimit)
    issues.push(`标题有 ${length} 个字，${spec.name}最多 ${spec.titleLimit} 个字`);
  const missing = spec.covers.filter((ratio) => !covers.some((c) => c.ratio === ratio));
  if (missing.length > 0) issues.push(`还缺 ${missing.join("、")} 的封面`);
  const text = [entry.title, entry.description, entry.tags.join(" ")].join("\n");
  for (const f of scanTextCompliance(text, { sourceType: "caption" }).findings) {
    issues.push(`“${f.matched}”：${f.suggestion}`);
  }
  return {
    ...entry,
    platform,
    resolvedVideo: (chosen ?? fits ?? cuts[0])?.relPath ?? null,
    issues,
  };
}

/** Steps that some videos never have: a vlog needs no script, a screen recording no extra footage. */
const OPTIONAL_STEPS: ReadonlySet<VideoStepId> = new Set(["script", "material"]);

function minutes(sec: number): string {
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

function buildSteps(input: {
  scripts: VideoFile[];
  materialCount: number;
  cuts: VideoCut[];
  covers: VideoCover[];
  editorRelPath: string | null;
  audit: AuditReport | null;
  auditStale: boolean;
  publish: VideoPublishView[];
  data: DouyinVideoRow | null;
}): VideoStep[] {
  const { scripts, materialCount, cuts, covers, audit, publish, data } = input;
  const step = (id: VideoStepId, state: VideoStep["state"], detail: string): VideoStep => {
    return { id, state, detail };
  };
  const ratios: CoverRatio[] = Array.from(
    new Set(covers.map((c) => c.ratio).filter((r) => r !== "other")),
  );
  const needed = Array.from(
    new Set(publish.flatMap((p) => PLATFORM_SPECS.find((s) => s.id === p.platform)!.covers)),
  );
  const missing = needed.filter((r) => !ratios.includes(r));
  const published = publish.filter((p) => p.status === "published");
  const filled = publish.filter((p) => p.status === "filled");
  const nameOf = (id: PublishPlatformId) => PLATFORM_SPECS.find((s) => s.id === id)!.name;

  const steps = [
    scripts[0] ? step("script", "done", scripts[0].name) : step("script", "todo", "还没有文稿"),
    materialCount > 0
      ? step("material", "done", `${materialCount} 个文件`)
      : step("material", "todo", "还没有素材"),
    cuts[0]
      ? step(
          "edit",
          "done",
          cuts.length > 1
            ? `${cuts.length} 条成片`
            : `${cuts[0].name}，${minutes(cuts[0].durationSec)}`,
        )
      : input.editorRelPath
        ? step("edit", "doing", "已有剪辑工程，还没有导出成片")
        : step("edit", "todo", "还没有成片"),
    !audit
      ? step("check", "todo", "还没有检查")
      : input.auditStale
        ? step("check", "attention", "成片更新过，需要重新检查")
        : audit.redCount > 0
          ? step("check", "attention", `${audit.redCount} 处需要修改`)
          : step(
              "check",
              "done",
              audit.yellowCount > 0 ? `${audit.yellowCount} 处建议确认` : "没有发现问题",
            ),
    covers.length === 0
      ? step("cover", "todo", "还没有封面")
      : missing.length > 0
        ? step("cover", "doing", `还缺 ${missing.join("、")}`)
        : step("cover", "done", ratios.join("、")),
    publish.length > 0 && published.length === publish.length
      ? step("publish", "done", published.map((p) => nameOf(p.platform)).join("、"))
      : filled.length > 0
        ? step(
            "publish",
            "attention",
            `${filled.map((p) => nameOf(p.platform)).join("、")}等你核对`,
          )
        : published.length > 0
          ? step(
              "publish",
              "doing",
              `已发布到${published.map((p) => nameOf(p.platform)).join("、")}`,
            )
          : publish.some((p) => p.title || p.description)
            ? step("publish", "doing", "发布资料已写好")
            : step("publish", "todo", "还没有发布"),
    data
      ? step("review", "done", `播放 ${data.views.toLocaleString("en-US")}`)
      : step("review", "todo", "还没有数据"),
  ];
  const last = steps.reduce((acc, s, i) => (s.state === "todo" ? acc : i), -1);
  return steps.map((s, i) =>
    s.state === "todo" && i < last && OPTIONAL_STEPS.has(s.id) ? { ...s, state: "skipped" } : s,
  );
}

async function readVideo(
  root: string,
  id: string,
  config: WorkbenchConfig,
  audits: AuditReport[],
  rows: DouyinVideoRow[],
): Promise<VideoProject | null> {
  const dir = join(root, id);
  const [files, info] = await Promise.all([readVideoFolder(root, dir), readVideoInfo(dir, id)]);
  if (!files.hasVideoFolders && !existsSync(join(dir, VIDEO_INFO_FILE))) return null;

  const [cuts, covers] = await Promise.all([
    probeAll<VideoCut>(root, files.cuts, "video"),
    probeAll<VideoCover>(root, files.covers, "image"),
  ]);
  const own = audits.filter((a) => cuts.some((c) => c.relPath === a.videoRelPath));
  const audit =
    own.find((a) => a.redCount > 0) ??
    own.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ??
    null;
  const checked = audit ? cuts.find((c) => c.relPath === audit.videoRelPath) : undefined;
  const auditStale = Boolean(audit && checked && checked.mtimeMs !== audit.videoMtimeMs);
  const publish = config.platforms.map((p) =>
    publishView(p, info.publish[p] ?? emptyPublishEntry(), cuts, covers, id),
  );
  const data =
    rows.find((r) => matchesTitle(r, [info.title, ...publish.map((p) => p.title)])) ?? null;
  const steps = buildSteps({
    scripts: files.scripts,
    materialCount: files.materials.length,
    cuts,
    covers,
    editorRelPath: files.editorRelPath,
    audit,
    auditStale,
    publish,
    data,
  });
  return {
    id,
    title: info.title,
    type: info.type,
    updatedAtMs: files.updatedAtMs || Math.round((await stat(dir)).mtimeMs),
    thumbRelPath:
      covers.find((c) => c.ratio === "3:4")?.relPath ??
      covers[0]?.relPath ??
      cuts[0]?.relPath ??
      files.materials.find((m) => /\.(mp4|mov|m4v|webm|jpe?g|png|webp)$/i.test(m.name))?.relPath ??
      null,
    scripts: files.scripts,
    subtitles: files.subtitles,
    materialCount: files.materials.length,
    cuts,
    covers,
    editorRelPath: files.editorRelPath,
    audit,
    auditStale,
    data,
    publish,
    steps,
    nextStep: steps.find((s) => s.state !== "done" && s.state !== "skipped")?.id ?? null,
  };
}

export async function listVideos(
  workspaceRoot: string,
): Promise<{ videos: VideoProject[]; problems: string[] }> {
  const config = await ensureWorkspaceInitialized(workspaceRoot);
  const { root } = getWorkspacePaths(workspaceRoot);
  const [entries, index] = await Promise.all([
    readdir(root, { withFileTypes: true }),
    loadWorkbenchIndex(workspaceRoot),
  ]);
  const ids = entries
    .filter((e) => e.isDirectory() && !isWorkspaceOwnDir(e.name))
    .map((e) => e.name);
  const problems: string[] = [];
  const videos = await Promise.all(
    ids.map((id) =>
      readVideo(root, id, config, index.audits, index.retentionRows).catch((err: unknown) => {
        problems.push(err instanceof Error ? err.message : String(err));
        return null;
      }),
    ),
  );
  return {
    videos: videos
      .filter((v): v is VideoProject => v !== null)
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs),
    problems,
  };
}
