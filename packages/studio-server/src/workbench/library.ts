import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { basename, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ensureWorkspaceInitialized, getWorkspacePaths, WORKSPACE_DIRS } from "./config.js";
import { generateContactSheet, probeImageDimensions, probeMediaFile } from "./mediaProbe.js";
import { loadWorkbenchIndex, saveWorkbenchIndex, writeJsonAtomic } from "./store.js";
import {
  AUDIO_EXTS,
  IMAGE_EXTS,
  isWorkspaceOwnDir,
  readVideoFolder,
  VIDEO_EXTS,
} from "./videoFolder.js";
import type { AssetKind, AssetNote, AssetRecord, AssetView } from "./types.js";

const SCAN_CONCURRENCY = 4;

function kindOf(fileName: string): AssetKind | null {
  const ext = extname(fileName).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return "video";
  if (IMAGE_EXTS.has(ext)) return "image";
  return AUDIO_EXTS.has(ext) ? "audio" : null;
}

async function collectMedia(dir: string, out: string[]): Promise<void> {
  for (const entry of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) await collectMedia(full, out);
    else if (entry.isFile() && kindOf(entry.name)) out.push(full);
  }
}

/** Files inside the workspace are stored relative to it, so the whole folder can be moved. */
export function toAssetPath(root: string, abs: string): string {
  const inside = abs === root || abs.startsWith(root + sep);
  return (inside ? relative(root, abs) : abs).replaceAll("\\", "/");
}

export function fromAssetPath(root: string, relPath: string): string {
  return isAbsolute(relPath) ? relPath : resolve(root, relPath);
}

async function listAssetFiles(root: string, extraDirs: string[]): Promise<Array<[string, string]>> {
  const files = new Map<string, string>();
  const add = async (dir: string, source: string) => {
    const found: string[] = [];
    await collectMedia(dir, found);
    for (const f of found) if (!files.has(f)) files.set(f, source);
  };
  await add(join(root, WORKSPACE_DIRS.library), WORKSPACE_DIRS.library);
  for (const dir of extraDirs) await add(resolve(dir), basename(dir));
  for (const entry of await readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isDirectory() || isWorkspaceOwnDir(entry.name)) continue;
    const { materials } = await readVideoFolder(root, join(root, entry.name));
    for (const m of materials) {
      const abs = join(root, m.relPath);
      if (!files.has(abs)) files.set(abs, entry.name);
    }
  }
  return Array.from(files).sort((a, b) => a[0].localeCompare(b[0], "zh"));
}

export async function scanLibrary(
  workspaceRoot: string,
): Promise<{ total: number; added: number; removed: number; failed: string[] }> {
  const config = await ensureWorkspaceInitialized(workspaceRoot);
  const paths = getWorkspacePaths(workspaceRoot);
  const index = await loadWorkbenchIndex(workspaceRoot);
  const known = new Map(index.assets.map((a) => [a.relPath, a]));
  const files = await listAssetFiles(paths.root, config.extraAssetDirs);
  const next: Array<AssetRecord | null> = files.map(() => null);
  const failed: string[] = [];
  let added = 0;

  const readOne = async (i: number): Promise<void> => {
    const [abs, source] = files[i]!;
    const info = await stat(abs);
    const relPath = toAssetPath(paths.root, abs);
    const mtimeMs = Math.round(info.mtimeMs);
    const prev = known.get(relPath);
    if (prev && prev.sizeBytes === info.size && prev.mtimeMs === mtimeMs) {
      const sheet = prev.contactSheetRelPath;
      if (prev.kind !== "video" || (sheet && existsSync(join(paths.root, sheet)))) {
        next[i] = { ...prev, source };
        return;
      }
    }
    const kind = kindOf(abs)!;
    const id = createHash("sha1")
      .update(`${relPath}|${info.size}|${mtimeMs}`)
      .digest("hex")
      .slice(0, 12);
    const record: AssetRecord = {
      id,
      kind,
      fileName: basename(abs),
      relPath,
      source,
      sizeBytes: info.size,
      mtimeMs,
      durationSec: 0,
      width: 0,
      height: 0,
      contactSheetRelPath: "",
    };
    if (kind === "image") Object.assign(record, await probeImageDimensions(abs));
    else {
      const probe = await probeMediaFile(abs);
      record.durationSec = probe.durationSec;
      record.width = probe.width;
      record.height = probe.height;
    }
    if (kind === "video") {
      const sheet = join(paths.contactSheetsDir, `${id}.jpg`);
      try {
        await generateContactSheet(abs, record, sheet);
        record.contactSheetRelPath = relative(paths.root, sheet).replaceAll("\\", "/");
      } catch {
        // The clip itself is readable, so it stays in the library and the page names it.
        failed.push(basename(abs));
      }
    }
    if (!prev) added++;
    next[i] = record;
  };

  let cursor = 0;
  await Promise.all(
    Array.from({ length: SCAN_CONCURRENCY }, async () => {
      while (cursor < files.length) {
        const i = cursor++;
        await readOne(i).catch(() => failed.push(basename(files[i]![0])));
      }
    }),
  );

  const assets = next.filter((a): a is AssetRecord => a !== null);
  const kept = new Set(assets.map((a) => a.relPath));
  const removed = index.assets.filter((a) => !kept.has(a.relPath)).length;
  // Re-read before saving: a check or an import may have finished while the scan ran.
  const latest = await loadWorkbenchIndex(workspaceRoot);
  await saveWorkbenchIndex(workspaceRoot, { ...latest, assets });
  return { total: assets.length, added, removed, failed };
}

async function readAssetNotes(workspaceRoot: string): Promise<Map<string, AssetNote>> {
  const { assetNotesPath } = getWorkspacePaths(workspaceRoot);
  if (!existsSync(assetNotesPath)) return new Map();
  try {
    const raw = JSON.parse(await readFile(assetNotesPath, "utf8")) as Record<
      string,
      Partial<AssetNote>
    >;
    return new Map(
      Object.entries(raw).map(([key, v]) => [
        key.normalize("NFC"),
        {
          summary: typeof v?.summary === "string" ? v.summary : "",
          tags: Array.isArray(v?.tags) ? v.tags.map(String).filter(Boolean) : [],
        },
      ]),
    );
  } catch {
    return new Map();
  }
}

/** The library with the descriptions WorkBuddy wrote into 素材说明.json. */
export async function readLibrary(workspaceRoot: string): Promise<AssetView[]> {
  const [index, notes] = await Promise.all([
    loadWorkbenchIndex(workspaceRoot),
    readAssetNotes(workspaceRoot),
  ]);
  return index.assets.map((a) => ({
    ...a,
    ...(notes.get(a.relPath.normalize("NFC")) ?? { summary: "", tags: [] }),
  }));
}

/** Adds descriptions to 素材说明.json, keeping every one that is already there. */
export async function saveAssetNotes(
  workspaceRoot: string,
  notes: Record<string, AssetNote>,
): Promise<void> {
  const { assetNotesPath } = getWorkspacePaths(workspaceRoot);
  let merged: Record<string, unknown> = {};
  if (existsSync(assetNotesPath)) {
    try {
      merged = JSON.parse(await readFile(assetNotesPath, "utf8")) as Record<string, unknown>;
    } catch {
      // Writing now would throw away everything the file holds.
      throw new Error("素材说明.json 的格式不对，先让 WorkBuddy 修好这个文件");
    }
  }
  // WorkBuddy may have written some of these since the list was read.
  const written = await readAssetNotes(workspaceRoot);
  for (const [relPath, note] of Object.entries(notes)) {
    if (!written.get(relPath.normalize("NFC"))?.summary) merged[relPath] = note;
  }
  await writeJsonAtomic(assetNotesPath, merged);
}
