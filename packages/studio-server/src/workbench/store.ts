import { readFile, rename, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { ensureWorkspaceInitialized, getWorkspacePaths } from "./config.js";
import type { AssetRecord, AssetView, AuditReport, DouyinVideoRow } from "./types.js";

export interface WorkbenchIndexData {
  assets: AssetRecord[];
  /** The latest check of each video file. */
  audits: AuditReport[];
  retentionRows: DouyinVideoRow[];
}

export async function loadWorkbenchIndex(workspaceRoot: string): Promise<WorkbenchIndexData> {
  await ensureWorkspaceInitialized(workspaceRoot);
  const { indexPath } = getWorkspacePaths(workspaceRoot);
  let parsed: Partial<WorkbenchIndexData> = {};
  if (existsSync(indexPath)) {
    try {
      parsed = JSON.parse(await readFile(indexPath, "utf8")) as Partial<WorkbenchIndexData>;
    } catch {
      parsed = {};
    }
  }
  return {
    assets: Array.isArray(parsed.assets) ? parsed.assets : [],
    audits: Array.isArray(parsed.audits) ? parsed.audits : [],
    retentionRows: Array.isArray(parsed.retentionRows) ? parsed.retentionRows : [],
  };
}

export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const tmp = `${filePath}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await rename(tmp, filePath);
}

export async function saveWorkbenchIndex(
  workspaceRoot: string,
  data: WorkbenchIndexData,
): Promise<void> {
  await writeJsonAtomic(getWorkspacePaths(workspaceRoot).indexPath, data);
}

/** Words of two characters or more, so a two-character Chinese query such as 海边 still matches. */
export function tokenizeCjk(text: string): Set<string> {
  const norm = text.normalize("NFKC").toLowerCase();
  const tokens = new Set<string>(norm.match(/[a-z0-9]{2,}/g) ?? []);
  for (const run of norm.match(/[\u4e00-\u9fff]+/g) ?? []) {
    if (run.length === 1) tokens.add(run);
    for (let i = 0; i + 2 <= run.length; i++) tokens.add(run.slice(i, i + 2));
  }
  return tokens;
}

export function searchAssets(assets: readonly AssetView[], query: string): AssetView[] {
  const q = query.trim().normalize("NFKC").toLowerCase();
  if (!q) return [...assets];
  const tokens = tokenizeCjk(q);
  const found = assets
    .map((asset) => {
      const hay = [asset.fileName, asset.summary, ...asset.tags, asset.source]
        .join(" ")
        .normalize("NFKC")
        .toLowerCase();
      let score = hay.includes(q) ? 100 : 0;
      for (const token of tokens) if (hay.includes(token)) score += 10;
      return { asset, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.asset.fileName.localeCompare(b.asset.fileName, "zh"))
    .map((x) => x.asset);
  if (found.length > 0) return found;
  // 骑车 should still find 骑电动车: the same characters, with others in between.
  const chars = [...q.replace(/\s+/g, "")];
  return assets.filter((a) =>
    [a.summary, ...a.tags].some((t) => chars.every((c) => t.includes(c))),
  );
}
