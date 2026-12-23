import { homedir } from "node:os";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { WorkbenchConfig } from "./types.js";

export const WORKBENCH_VERSION = "0.4.0";

/**
 * The workspace is the folder that already holds one subfolder per video.
 * The workbench adds its own folders beside them and never moves anything else.
 */
export const WORKSPACE_DIRS = {
  data: "工作台数据",
  library: "素材库",
  effects: "特效库",
} as const;

export const DEFAULT_STYLE_GUIDE = `# 剪辑规范

把自己做视频的固定要求写在这里。WorkBuddy 写文稿、剪视频之前会先读这份文件。

- 画面比例：
- 字幕样式：
- 开头怎么开始：
- 不想出现的画面和说法：
`;

export const DEFAULT_TERMS_CSV = `错误写法,正确写法,备注
帐号,账号,规范用字
视屏,视频,常见错别字
`;

export const DEFAULT_LESSONS_MD = `# 复盘经验

每次复盘以后，把下一条视频要改的地方记在这里。
`;

export function resolveWorkspaceRoot(explicitRoot?: string): string {
  const explicit = explicitRoot?.trim();
  if (explicit) return resolve(explicit);
  const envRoot = process.env.OMW_WORKSPACE?.trim();
  return envRoot ? resolve(envRoot) : process.cwd();
}

export function getWorkspacePaths(workspaceRoot: string) {
  const root = resolve(workspaceRoot);
  const dataDir = join(root, WORKSPACE_DIRS.data);
  const cacheDir = join(dataDir, "缓存");
  return {
    root,
    dataDir,
    libraryDir: join(root, WORKSPACE_DIRS.library),
    cacheDir,
    contactSheetsDir: join(cacheDir, "素材拼图"),
    thumbsDir: join(cacheDir, "缩略图"),
    auditsDir: join(cacheDir, "检查报告"),
    momentsDir: join(cacheDir, "复盘画面"),
    configPath: join(dataDir, "设置.json"),
    indexPath: join(cacheDir, "索引.json"),
    assetNotesPath: join(dataDir, "素材说明.json"),
    styleGuidePath: join(dataDir, "剪辑规范.md"),
    termsPath: join(dataDir, "错别字词典.csv"),
    lessonsPath: join(dataDir, "复盘经验.md"),
  };
}

async function writeIfMissing(filePath: string, content: string): Promise<void> {
  if (existsSync(filePath)) return;
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}

export async function ensureWorkspaceInitialized(workspaceRoot: string): Promise<WorkbenchConfig> {
  const paths = getWorkspacePaths(workspaceRoot);
  await Promise.all(
    [
      paths.libraryDir,
      paths.contactSheetsDir,
      paths.thumbsDir,
      paths.auditsDir,
      paths.momentsDir,
    ].map((dir) => mkdir(dir, { recursive: true })),
  );
  await Promise.all([
    writeIfMissing(paths.styleGuidePath, DEFAULT_STYLE_GUIDE),
    writeIfMissing(paths.termsPath, DEFAULT_TERMS_CSV),
    writeIfMissing(paths.lessonsPath, DEFAULT_LESSONS_MD),
  ]);

  const defaults: WorkbenchConfig = {
    version: WORKBENCH_VERSION,
    platforms: ["douyin", "xiaohongshu"],
    extraAssetDirs: [],
  };
  if (!existsSync(paths.configPath)) {
    await writeFile(paths.configPath, JSON.stringify(defaults, null, 2), "utf8");
    return defaults;
  }
  try {
    const parsed = JSON.parse(await readFile(paths.configPath, "utf8")) as Partial<WorkbenchConfig>;
    return {
      version: WORKBENCH_VERSION,
      platforms:
        Array.isArray(parsed.platforms) && parsed.platforms.length > 0
          ? parsed.platforms
          : defaults.platforms,
      extraAssetDirs: Array.isArray(parsed.extraAssetDirs) ? parsed.extraAssetDirs : [],
    };
  } catch {
    return defaults;
  }
}

/** The page shows the home folder as `~`, so a path copied from it has to work here too. */
export function expandHome(path: string): string {
  const trimmed = path.trim();
  return /^~(?=\/|$)/.test(trimmed) ? homedir() + trimmed.slice(1) : trimmed;
}

export async function updateWorkbenchConfig(
  workspaceRoot: string,
  patch: Partial<Pick<WorkbenchConfig, "platforms" | "extraAssetDirs">>,
): Promise<WorkbenchConfig> {
  const current = await ensureWorkspaceInitialized(workspaceRoot);
  const next: WorkbenchConfig = {
    ...current,
    ...(patch.platforms && patch.platforms.length > 0 ? { platforms: patch.platforms } : {}),
    ...(patch.extraAssetDirs
      ? {
          extraAssetDirs: Array.from(new Set(patch.extraAssetDirs.map(expandHome).filter(Boolean))),
        }
      : {}),
  };
  await writeFile(
    getWorkspacePaths(workspaceRoot).configPath,
    JSON.stringify(next, null, 2),
    "utf8",
  );
  return next;
}

export async function readCustomTermsCsv(
  workspaceRoot: string,
): Promise<Array<{ wrong: string; right: string; note: string }>> {
  const { termsPath } = getWorkspacePaths(workspaceRoot);
  if (!existsSync(termsPath)) return [];
  const lines = (await readFile(termsPath, "utf8")).split(/\r?\n/).filter((l) => l.trim());
  return lines.slice(1).flatMap((line) => {
    const [wrong, right, note] = line.split(",").map((s) => s.trim());
    return wrong && right ? [{ wrong, right, note: note ?? "" }] : [];
  });
}

export async function readLessons(workspaceRoot: string): Promise<string[]> {
  const { lessonsPath } = getWorkspacePaths(workspaceRoot);
  if (!existsSync(lessonsPath)) return [];
  return (await readFile(lessonsPath, "utf8"))
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2).trim());
}

export async function appendLesson(
  workspaceRoot: string,
  entry: string,
  videoTitle?: string,
): Promise<{ added: boolean; lessons: string[] }> {
  await ensureWorkspaceInitialized(workspaceRoot);
  const { lessonsPath } = getWorkspacePaths(workspaceRoot);
  const clean = entry.replace(/\s+/g, " ").replace(/^-\s*/, "").trim();
  const current = await readFile(lessonsPath, "utf8");
  if (!clean || current.includes(clean)) {
    return { added: false, lessons: await readLessons(workspaceRoot) };
  }
  const now = new Date();
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const from = videoTitle ? `《${videoTitle}》` : "";
  await writeFile(lessonsPath, `${current.trimEnd()}\n- ${day} ${from}${clean}\n`, "utf8");
  return { added: true, lessons: await readLessons(workspaceRoot) };
}
