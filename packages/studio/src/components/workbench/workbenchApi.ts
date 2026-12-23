import { studioApiFetch } from "../../utils/studioApiFetch";
import type {
  AssetView,
  AuditFinding,
  AuditReport,
  CoverRatio,
  EffectView,
  ModelStatus,
  PublishEntry,
  PublishPlatformId,
  PublishPlatformSpec,
  PublishStatus,
  RetentionMoment,
  RetentionSummary,
  VideoCover,
  VideoProject,
  VideoPublishView,
  VideoStep,
  VideoStepId,
  VideoStepState,
  WorkbenchConfig,
  WorkbenchStatus,
} from "@hyperframes/studio-server";

export type {
  AssetView,
  AuditFinding,
  AuditReport,
  CoverRatio,
  EffectView,
  ModelStatus,
  PublishEntry,
  PublishPlatformId,
  PublishPlatformSpec,
  PublishStatus,
  RetentionMoment,
  RetentionSummary,
  VideoCover,
  VideoProject,
  VideoPublishView,
  VideoStep,
  VideoStepId,
  VideoStepState,
  WorkbenchConfig,
  WorkbenchStatus,
};

export type Notice = (message: string, type?: "success" | "error" | "info") => void;

const API = "/api/workbench";

async function read<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || "没有成功，稍后再试一次");
  return data;
}

export const wbGet = <T>(path: string, params: Record<string, string> = {}): Promise<T> => {
  const query = new URLSearchParams(params).toString();
  return studioApiFetch(`${API}${path}${query ? `?${query}` : ""}`).then((r) => read<T>(r));
};

export const wbPost = <T>(path: string, body: unknown = {}): Promise<T> =>
  studioApiFetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => read<T>(r));

export type UploadSlot = "script" | "material" | "cut" | "cover";

export async function uploadToVideo(id: string, slot: UploadSlot, files: File[]): Promise<void> {
  for (const file of files) {
    const query = new URLSearchParams({ id, slot, name: file.name }).toString();
    await studioApiFetch(`${API}/videos/upload?${query}`, { method: "POST", body: file }).then(
      (r) => read(r),
    );
  }
}

export async function importDataTable(file: File): Promise<{ imported: number }> {
  const form = new FormData();
  form.append("file", file);
  return studioApiFetch(`${API}/retention/import`, { method: "POST", body: form }).then((r) =>
    read(r),
  );
}

export const fileUrl = (rel: string): string => `${API}/file?${new URLSearchParams({ rel })}`;

/** The address of an effect that plays by itself; its folder stays in the path. */
export const effectUrl = (rel: string): string =>
  `${API}/effects/play/${rel.split("/").map(encodeURIComponent).join("/")}`;

/** `version` changes with the file, so an updated cover is not served from the browser's cache. */
export const thumbUrl = (rel: string, version?: number): string =>
  `${API}/thumb?${new URLSearchParams({ rel, ...(version ? { v: String(version) } : {}) })}`;

export const messageOf = (err: unknown): string =>
  err instanceof Error ? err.message : String(err);

export function formatDuration(sec: number): string {
  const total = Math.round(sec);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Keeps the account name out of paths shown on screen. */
export const shortPath = (path: string): string => path.replace(/^(\/Users|\/home)\/[^/]+/, "~");
