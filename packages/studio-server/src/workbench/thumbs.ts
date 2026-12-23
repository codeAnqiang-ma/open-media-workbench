import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { rename, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { getMimeType } from "../helpers/mime.js";
import { getWorkspacePaths } from "./config.js";
import { runToolCommand } from "./mediaProbe.js";

const THUMB_WIDTH = 480;

/** The small picture of a video or an image, made the first time it is asked for. */
export async function thumbnailOf(workspaceRoot: string, file: string): Promise<string> {
  const { root, thumbsDir } = getWorkspacePaths(workspaceRoot);
  const info = await stat(file);
  const key = createHash("sha1")
    .update(`${relative(root, file)}|${info.size}|${info.mtimeMs}`)
    .digest("hex");
  const out = join(thumbsDir, `${key.slice(0, 20)}.jpg`);
  if (existsSync(out)) return out;
  const isVideo = getMimeType(file).startsWith("video/");
  const tmp = join(thumbsDir, `${randomUUID()}.jpg`);
  const grab = (seek: string[]) =>
    runToolCommand("ffmpeg", [
      ...["-y", "-v", "error", ...seek, "-i", file],
      ...["-frames:v", "1", "-vf", `scale=${THUMB_WIDTH}:-2`, "-q:v", "3", tmp],
    ]);
  await grab(isVideo ? ["-ss", "2"] : []);
  if (!existsSync(tmp)) await grab([]);
  if (!existsSync(tmp)) throw new Error("没能读出画面");
  await rename(tmp, out);
  return out;
}
