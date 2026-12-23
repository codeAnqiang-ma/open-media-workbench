import { execFile, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createReadStream, createWriteStream, existsSync } from "node:fs";
import { mkdir, readFile, realpath, rename, rm, stat } from "node:fs/promises";
import { basename, extname, isAbsolute, join, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { Context, Hono } from "hono";
import { parseSingleByteRange } from "../helpers/mediaRange.js";
import { getMimeType } from "../helpers/mime.js";
import { describeAssets, writePublishCopy } from "../workbench/assist.js";
import { runReadOnlyVideoAudit } from "../workbench/auditor.js";
import {
  appendLesson,
  ensureWorkspaceInitialized,
  expandHome,
  readLessons,
  resolveWorkspaceRoot,
  updateWorkbenchConfig,
} from "../workbench/config.js";
import { effectFile, listEffects, withAutoplay } from "../workbench/effects.js";
import { fromAssetPath, readLibrary, scanLibrary } from "../workbench/library.js";
import { checkBinaryAvailable } from "../workbench/mediaProbe.js";
import { forgetModelKey, modelStatus, saveModelConfig } from "../workbench/model.js";
import { PLATFORM_SPECS } from "../workbench/platforms.js";
import {
  importDouyinBuffer,
  readRetentionMoment,
  summarizeRetentionRows,
} from "../workbench/retention.js";
import { loadWorkbenchIndex, searchAssets } from "../workbench/store.js";
import { thumbnailOf } from "../workbench/thumbs.js";
import type { WorkbenchConfig, WorkbenchStatus } from "../workbench/types.js";
import { createVideo, listVideos, resolveVideoDir, updateVideoInfo } from "../workbench/videos.js";
import { NEW_VIDEO_DIRS } from "../workbench/videoFolder.js";

/** Where a file picked on a page is saved inside the video's folder. */
const UPLOAD_SLOTS: Record<string, string> = {
  script: NEW_VIDEO_DIRS.material,
  material: NEW_VIDEO_DIRS.material,
  cut: NEW_VIDEO_DIRS.output,
  cover: NEW_VIDEO_DIRS.output,
};

/** Small enough that the page shows progress every few seconds. */
const DESCRIBE_BATCH = 8;

function isUnder(target: string, root: string): boolean {
  return target === root || target.startsWith(root + sep);
}

function openInSystem(target: string): Promise<void> {
  const command =
    process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open";
  return new Promise((done, fail) => {
    // Windows Explorer exits with 1 even when the folder opened.
    execFile(command, [target], (err) =>
      err && process.platform !== "win32" ? fail(err) : done(),
    );
  });
}

/** Sends a file in ranges, which is what lets a browser seek in a video. */
async function sendFile(c: Context, file: string): Promise<Response> {
  const { size } = await stat(file);
  const headers: Record<string, string> = {
    "Content-Type": getMimeType(file),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };
  const range = parseSingleByteRange(c.req.header("range"), size);
  if (range && "unsatisfiable" in range) {
    return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  }
  if (range) headers["Content-Range"] = `bytes ${range.start}-${range.end}/${size}`;
  headers["Content-Length"] = String(range ? range.end - range.start + 1 : size);
  const body = Readable.toWeb(createReadStream(file, range ?? undefined));
  return new Response(body as unknown as ReadableStream, { status: range ? 206 : 200, headers });
}

function freeName(dir: string, name: string): string {
  const ext = extname(name);
  const stem = basename(name, ext);
  let candidate = name;
  for (let n = 2; existsSync(join(dir, candidate)); n++) candidate = `${stem}-${n}${ext}`;
  return candidate;
}

export function registerWorkbenchRoutes(api: Hono): void {
  const rootOf = (c: Context) => resolveWorkspaceRoot(c.req.query("workspace"));

  const handle =
    (run: (c: Context, root: string) => Promise<Response>) =>
    async (c: Context): Promise<Response> => {
      try {
        return await run(c, rootOf(c));
      } catch (err) {
        return c.json({ error: err instanceof Error ? err.message : String(err) }, 400);
      }
    };
  const bodyOf = async <T>(c: Context) => (await c.req.json().catch(() => ({}))) as Partial<T>;

  /** Only files of this workspace, or of a folder the user added to the library, are ever sent. */
  const readablePath = async (root: string, rel: string): Promise<string> => {
    if (!rel || rel.includes("\0")) throw new Error("没有找到这个文件");
    const target = resolve(fromAssetPath(root, rel));
    const config = await ensureWorkspaceInitialized(root);
    const roots = [root, ...config.extraAssetDirs.map((d) => resolve(d))];
    if (!existsSync(target)) throw new Error("没有找到这个文件");
    const real = await realpath(target);
    const realRoots = await Promise.all(roots.map((r) => realpath(r).catch(() => r)));
    if (!realRoots.some((r) => isUnder(real, r))) throw new Error("没有找到这个文件");
    return target;
  };

  api.get(
    "/workbench/status",
    handle(async (c, root) => {
      const [config, ffmpeg, model] = await Promise.all([
        ensureWorkspaceInitialized(root),
        checkBinaryAvailable("ffmpeg"),
        modelStatus(),
      ]);
      const status: WorkbenchStatus = {
        workspaceRoot: root,
        workspaceName: basename(root),
        ffmpeg,
        config,
        model,
      };
      return c.json({ status, platforms: PLATFORM_SPECS });
    }),
  );

  api.post(
    "/workbench/config",
    handle(async (c, root) => {
      const body = await bodyOf<WorkbenchConfig>(c);
      for (const dir of (body.extraAssetDirs ?? []).map(expandHome)) {
        if (!isAbsolute(dir) || !existsSync(dir))
          throw new Error("没有找到这个文件夹，检查一下位置是否正确");
      }
      return c.json({ config: await updateWorkbenchConfig(root, body) });
    }),
  );

  api.get(
    "/workbench/videos",
    handle(async (c, root) => c.json(await listVideos(root))),
  );

  api.post(
    "/workbench/videos",
    handle(async (c, root) => {
      const body = await bodyOf<{ title: string; type: string }>(c);
      return c.json({ id: await createVideo(root, { title: body.title ?? "", type: body.type }) });
    }),
  );

  api.post(
    "/workbench/videos/info",
    handle(async (c, root) => {
      const { id, ...patch } = await bodyOf<{ id: string } & Parameters<typeof updateVideoInfo>[2]>(
        c,
      );
      return c.json({ info: await updateVideoInfo(root, id ?? "", patch) });
    }),
  );

  api.post(
    "/workbench/videos/check",
    handle(async (c, root) => {
      const body = await bodyOf<{ id: string; video: string; srt: string }>(c);
      const dir = resolveVideoDir(root, body.id ?? "");
      const inVideo = (rel?: string) => {
        const abs = resolve(root, rel ?? "");
        if (!rel || !isUnder(abs, dir)) throw new Error("没有找到这个文件");
        return abs;
      };
      const report = await runReadOnlyVideoAudit(root, {
        videoPath: inVideo(body.video),
        srtPath: body.srt ? inVideo(body.srt) : undefined,
      });
      return c.json({ report });
    }),
  );

  // The file is the raw request body, streamed to disk so that a large video never sits in memory.
  api.post(
    "/workbench/videos/upload",
    handle(async (c, root) => {
      const dir = resolveVideoDir(root, c.req.query("id") ?? "");
      const slot = UPLOAD_SLOTS[c.req.query("slot") ?? ""];
      const name = basename((c.req.query("name") ?? "").replaceAll("\\", "/")).replace(/^\.+/, "");
      if (!slot || !name || !c.req.raw.body) throw new Error("没有收到文件");
      const targetDir = join(dir, slot);
      await mkdir(targetDir, { recursive: true });
      const partial = join(targetDir, `.${randomUUID()}.part`);
      try {
        await pipeline(
          Readable.fromWeb(c.req.raw.body as Parameters<typeof Readable.fromWeb>[0]),
          createWriteStream(partial),
        );
        const finalName = freeName(targetDir, name);
        await rename(partial, join(targetDir, finalName));
        return c.json({ name: finalName });
      } finally {
        await rm(partial, { force: true });
      }
    }),
  );

  // Each HyperFrames project keeps its own editor server; this starts one and hands back its address.
  api.post(
    "/workbench/videos/open-editor",
    handle(async (c, root) => {
      const { id } = await bodyOf<{ id: string }>(c);
      const video = (await listVideos(root)).videos.find((v) => v.id === id);
      const cli = process.argv[1];
      if (!video?.editorRelPath || !cli) throw new Error("这条视频还没有剪辑工程");
      const res = await new Promise<string>((done, fail) => {
        const child = spawn(
          process.execPath,
          [cli, "preview", join(root, video.editorRelPath!), "--background", "--no-open", "--json"],
          { env: { ...process.env, OMW_WORKSPACE: root }, stdio: ["ignore", "pipe", "pipe"] },
        );
        let out = "";
        child.stdout.on("data", (d: Buffer) => (out += d.toString()));
        child.stderr.resume();
        child.on("error", fail);
        child.on("close", () => done(out));
      });
      const url = /"studioUrl"\s*:\s*"([^"]+)"/.exec(res)?.[1];
      if (!url) throw new Error("剪辑工程没有打开，稍后再试一次");
      // The project folder is called the same in every video, so the page is told which video it is.
      const opened = new URL(url);
      opened.searchParams.set("video", video.title);
      return c.json({ url: opened.href });
    }),
  );

  api.post(
    "/workbench/open-folder",
    handle(async (c, root) => {
      const { rel } = await bodyOf<{ rel: string }>(c);
      const target = resolve(root, rel ?? "");
      if (!isUnder(target, root) || !existsSync(target)) throw new Error("没有找到这个文件夹");
      await openInSystem(target);
      return c.json({ ok: true });
    }),
  );

  api.get(
    "/workbench/assets",
    handle(async (c, root) => {
      const all = await readLibrary(root);
      const source = c.req.query("source") ?? "";
      const pool = source ? all.filter((a) => a.source === source) : all;
      return c.json({
        total: all.length,
        undescribed: all.filter((a) => a.kind !== "audio" && !a.summary).length,
        sources: Array.from(new Set(all.map((a) => a.source))),
        assets: searchAssets(pool, c.req.query("q") ?? ""),
      });
    }),
  );

  api.post(
    "/workbench/assets/scan",
    handle(async (c, root) => c.json(await scanLibrary(root))),
  );

  api.post(
    "/workbench/assets/describe",
    handle(async (c, root) => {
      const { skip } = await bodyOf<{ skip: string[] }>(c);
      return c.json(await describeAssets(root, DESCRIBE_BATCH, new Set(skip ?? [])));
    }),
  );

  api.post(
    "/workbench/model",
    handle(async (c) => {
      const body = await bodyOf<{
        baseUrl: string;
        model: string;
        apiKey: string;
        forget: boolean;
      }>(c);
      return c.json({ model: body.forget ? await forgetModelKey() : await saveModelConfig(body) });
    }),
  );

  api.post(
    "/workbench/videos/publish-copy",
    handle(async (c, root) => {
      const { id, replace } = await bodyOf<{ id: string; replace: boolean }>(c);
      const video = (await listVideos(root)).videos.find((v) => v.id === id);
      if (!video) throw new Error("没有找到这条视频");
      return c.json({ written: await writePublishCopy(root, video, replace === true) });
    }),
  );

  api.get(
    "/workbench/retention",
    handle(async (c, root) => {
      const [index, lessons] = await Promise.all([loadWorkbenchIndex(root), readLessons(root)]);
      return c.json({ summary: summarizeRetentionRows(index.retentionRows), lessons });
    }),
  );

  api.post(
    "/workbench/retention/import",
    handle(async (c, root) => {
      const file = (await c.req.formData()).get("file");
      if (!(file instanceof File)) throw new Error("没有收到表格文件");
      return c.json(
        await importDouyinBuffer(root, file.name, Buffer.from(await file.arrayBuffer())),
      );
    }),
  );

  api.post(
    "/workbench/retention/moment",
    handle(async (c, root) => {
      const body = await bodyOf<{ video: string; srt: string; sec: number }>(c);
      const moment = await readRetentionMoment(root, {
        videoPath: await readablePath(root, body.video ?? ""),
        srtPath: body.srt ? await readablePath(root, body.srt) : undefined,
        sec: Number(body.sec) || 0,
      });
      return c.json({ moment });
    }),
  );

  api.post(
    "/workbench/lessons",
    handle(async (c, root) => {
      const body = await bodyOf<{ entry: string; title: string }>(c);
      return c.json(await appendLesson(root, body.entry ?? "", body.title));
    }),
  );

  api.get(
    "/workbench/effects",
    handle(async (c, root) => c.json({ effects: await listEffects(root) })),
  );

  // The path holds the whole folder, so an effect finds its own scripts and pictures beside it.
  api.get(
    "/workbench/effects/play/:rel{.+}",
    handle(async (c, root) => {
      const file = await effectFile(root, c.req.param("rel") ?? "");
      const res = file.endsWith(".html")
        ? c.html(withAutoplay(await readFile(file, "utf8")))
        : await sendFile(c, file);
      // The page plays effects in a frame without an origin of its own, which fonts are refused to.
      res.headers.set("Access-Control-Allow-Origin", "*");
      return res;
    }),
  );

  api.get(
    "/workbench/file",
    handle(async (c, root) => sendFile(c, await readablePath(root, c.req.query("rel") ?? ""))),
  );

  api.get(
    "/workbench/thumb",
    handle(async (c, root) => {
      const file = await readablePath(root, c.req.query("rel") ?? "");
      const out = await thumbnailOf(root, file);
      return new Response(new Uint8Array(await readFile(out)), {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-cache" },
      });
    }),
  );
}
