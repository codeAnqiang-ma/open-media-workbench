import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerWorkbenchRoutes } from "../routes/workbench.js";
import { parsePairedSilences, runReadOnlyVideoAudit } from "./auditor.js";
import { scanTextCompliance } from "./compliance.js";
import { appendLesson, getWorkspacePaths } from "./config.js";
import { readLibrary, scanLibrary } from "./library.js";
import { runToolCommand } from "./mediaProbe.js";
import { buildSimpleXlsxBuffer, DOUYIN_16_COLUMNS, importDouyinBuffer } from "./retention.js";
import { searchAssets } from "./store.js";
import { parseSrt } from "./subtitles.js";
import type { VideoProject, VideoStepId } from "./types.js";
import { coverRatio, createVideo, listVideos, updateVideoInfo } from "./videos.js";

let root = "";
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "omw-"));
  // Nothing here may reach the model the person running the tests has set up.
  process.env.OMW_MODEL_CONFIG = join(root, "no-model.json");
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function clip(rel: string, size = "180x320", seconds = 4): Promise<string> {
  const file = join(root, rel);
  await mkdir(join(file, ".."), { recursive: true });
  const res = await runToolCommand("ffmpeg", [
    ...["-y", "-v", "error", "-f", "lavfi", "-i", `testsrc=s=${size}:d=${seconds}:r=25`],
    ...["-f", "lavfi", "-i", `sine=f=440:d=${seconds}`, "-pix_fmt", "yuv420p", "-shortest", file],
  ]);
  expect(res.exitCode).toBe(0);
  return file;
}

async function picture(rel: string, size: string): Promise<void> {
  const file = join(root, rel);
  await mkdir(join(file, ".."), { recursive: true });
  await runToolCommand("ffmpeg", [
    ...["-y", "-v", "error", "-f", "lavfi", "-i", `color=c=red:s=${size}`, "-frames:v", "1", file],
  ]);
}

const stateOf = (v: VideoProject, id: VideoStepId) => v.steps.find((s) => s.id === id)?.state;
const only = async () => (await listVideos(root)).videos[0]!;

describe("video progress", () => {
  it("reads the folders the earlier cases leave behind without changing them", async () => {
    await clip("旅行/01_原始素材/海边.mp4");
    await clip("旅行/04_导出成片/成片.mp4");
    await picture("旅行/04_导出成片/视频封面_3x4.png", "300x400");
    await mkdir(join(root, "大疆官方LUT"));

    const { videos } = await listVideos(root);
    expect(videos.map((v) => v.id)).toEqual(["旅行"]);
    const video = videos[0]!;
    expect(video.cuts[0]).toMatchObject({ width: 180, height: 320 });
    expect(stateOf(video, "script")).toBe("skipped");
    expect(stateOf(video, "material")).toBe("done");
    expect(stateOf(video, "edit")).toBe("done");
    expect(video.nextStep).toBe("check");
    // 抖音 needs both ratios, so one cover is only a start.
    expect(stateOf(video, "cover")).toBe("doing");
    await expect(readFile(join(root, "旅行/视频信息.json"))).rejects.toThrow();
  });

  it("lists a video that only has footage so far", async () => {
    await clip("国庆/01_原始素材/海边.mp4");
    await clip("随手拍/海边.mp4");
    expect((await listVideos(root)).videos.map((v) => [v.id, v.nextStep])).toEqual([
      ["国庆", "edit"],
    ]);
  });

  it("creates a video, and refuses a second one with the same name", async () => {
    const id = await createVideo(root, { title: "冰箱：为什么冷？", type: "" });
    expect(id).toBe("冰箱：为什么冷？");
    expect((await only()).nextStep).toBe("script");
    await expect(createVideo(root, { title: id })).rejects.toThrow(/同名/);
    await expect(createVideo(root, { title: "素材库" })).rejects.toThrow(/已经被工作台使用/);
  });

  it("asks for a new check once the finished video changes", async () => {
    const file = await clip("片子/04_导出成片/成片.mp4");
    await runReadOnlyVideoAudit(root, { videoPath: file });
    expect(stateOf(await only(), "check")).toBe("done");
    await clip("片子/04_导出成片/成片.mp4", "180x320", 5);
    expect((await only()).auditStale).toBe(true);
    expect(stateOf(await only(), "check")).toBe("attention");
  });

  it("follows the publish status that WorkBuddy writes, and flags what a platform would refuse", async () => {
    await clip("片子/04_导出成片/横版.mp4", "320x180");
    await clip("片子/04_导出成片/竖版.mp4", "180x320");
    const id = "片子";
    await updateVideoInfo(root, id, { platform: "xiaohongshu", entry: { title: "字".repeat(21) } });
    let red = (await only()).publish.find((p) => p.platform === "xiaohongshu")!;
    expect(red.resolvedVideo).toBe("片子/04_导出成片/竖版.mp4");
    expect(red.issues[0]).toContain("最多 20 个字");

    await updateVideoInfo(root, id, { platform: "xiaohongshu", entry: { status: "filled" } });
    red = (await only()).publish.find((p) => p.platform === "xiaohongshu")!;
    expect(red).toMatchObject({ status: "filled", title: "字".repeat(21) });
    expect(stateOf(await only(), "publish")).toBe("attention");
  });

  it("reports a broken 视频信息.json instead of dropping every video", async () => {
    await createVideo(root, { title: "好的" });
    await createVideo(root, { title: "坏的" });
    await writeFile(join(root, "坏的/视频信息.json"), "{ 不完整", "utf8");
    const { videos, problems } = await listVideos(root);
    expect(videos.map((v) => v.id)).toEqual(["好的"]);
    expect(problems[0]).toContain("坏的");
  });

  it("names the cover ratios", () => {
    expect(coverRatio(1080, 1440)).toBe("3:4");
    expect(coverRatio(1440, 1080)).toBe("4:3");
    expect(coverRatio(1920, 1080)).toBe("16:9");
    expect(coverRatio(1000, 700)).toBe("other");
  });
});

describe("checking a finished video", () => {
  it("finds the black part and reads the subtitles", async () => {
    const file = join(root, "片子/04_导出成片/成片.mp4");
    await mkdir(join(file, ".."), { recursive: true });
    await runToolCommand("ffmpeg", [
      ...["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=320x180:d=4:r=25"],
      ...["-vf", "drawbox=c=black:t=fill:enable='between(t,1,1.6)'", "-pix_fmt", "yuv420p", file],
    ]);
    const srt = join(root, "片子/04_导出成片/成片.srt");
    await writeFile(srt, "1\n00:00:00,000 --> 00:00:02,000\n全网第一的方法\n", "utf8");
    const report = await runReadOnlyVideoAudit(root, { videoPath: file, srtPath: srt });
    const black = report.findings.find((f) => f.category === "黑屏");
    expect(black?.startSec).toBeCloseTo(1, 1);
    expect(report.findings.some((f) => f.domain === "subtitle" && f.level === "red")).toBe(true);
    expect(report.findings.some((f) => f.message === "整条视频没有声音")).toBe(true);
  });

  it("pairs silences even when loudness lines interleave", () => {
    const log = [
      "[silencedetect @ 0x1] silence_start: 16.51",
      "[Parsed_ebur128_1 @ 0x2] t: 16.6 M: -70.0",
      "[silencedetect @ 0x1] silence_end: 18.60 | silence_duration: 2.09",
    ].join("\n");
    expect(parsePairedSilences(log, 46.1)).toEqual([{ start: 16.51, end: 18.6, duration: 2.09 }]);
  });

  it("separates risky words from ordinary ones", () => {
    const risky = scanTextCompliance("号称全网第—好用，加微信 13800138000");
    expect(risky.findings.some((f) => f.level === "red" && f.matched === "加微信")).toBe(true);
    const ordinary = scanTextCompliance("今天第一步我们先看最近最常见的剪辑流程");
    expect(ordinary.findings.filter((f) => f.level === "red")).toHaveLength(0);
  });

  it("reads subtitles with their times", () => {
    expect(parseSrt("1\n00:00:01,500 --> 00:00:03,000\n第一句\n")).toEqual([
      { index: 1, startSec: 1.5, endSec: 3, text: "第一句" },
    ]);
  });
});

describe("library", () => {
  it("collects footage from every video and merges the notes WorkBuddy wrote", async () => {
    await clip("素材库/海浪.mp4");
    await clip("旅行/01_原始素材/a.mp4");
    expect(await scanLibrary(root)).toMatchObject({ total: 2, added: 2, failed: [] });
    expect(await scanLibrary(root)).toMatchObject({ total: 2, added: 0 });
    await writeFile(
      getWorkspacePaths(root).assetNotesPath,
      JSON.stringify({
        "旅行/01_原始素材/a.mp4": { summary: "女孩在海边跑步", tags: ["海边", "骑电动车"] },
      }),
    );
    const found = searchAssets(await readLibrary(root), "海边");
    expect(found.map((a) => [a.source, a.summary])).toEqual([["旅行", "女孩在海边跑步"]]);
    expect(searchAssets(await readLibrary(root), "骑车")).toHaveLength(1);
    expect(searchAssets(await readLibrary(root), "滑雪")).toHaveLength(0);
  });

  it("reads the frames of a 4K recording, and keeps a clip whose picture cannot be made", async () => {
    await clip("素材库/山顶.mp4", "3840x2160", 3);
    expect(await scanLibrary(root)).toMatchObject({ total: 1, failed: [] });
    await runToolCommand("ffmpeg", [
      ...["-y", "-v", "error", "-f", "lavfi", "-i", "sine=f=440:d=2"],
      join(root, "素材库/只有声音.mp4"),
    ]);
    expect(await scanLibrary(root)).toMatchObject({ total: 2, failed: ["只有声音.mp4"] });
  });
});

describe("review", () => {
  it("matches the exported table to a video and keeps lessons once", async () => {
    await clip("没有发射按钮/03_成片/成片.mp4");
    const table = buildSimpleXlsxBuffer(DOUYIN_16_COLUMNS, [
      [
        ...["没有发射按钮 #火箭", "2026-12-01 18:00:01", "视频", "01:00", 12000, "35.0%", "24"],
        ...["25.0%", "65.0%", 300, 30, 50, 120, 40, 80, "已发布"],
      ],
    ]);
    expect(await importDouyinBuffer(root, "a.xlsx", table)).toMatchObject({ imported: 1 });
    expect(await importDouyinBuffer(root, "a.xlsx", table)).toMatchObject({ imported: 0 });
    expect((await only()).data?.views).toBe(12000);
    expect((await appendLesson(root, "开头先放火箭", "没有发射按钮")).added).toBe(true);
    expect((await appendLesson(root, "开头先放火箭")).added).toBe(false);
  });
});

describe("routes", () => {
  const app = () => {
    const api = new Hono();
    registerWorkbenchRoutes(api);
    return api;
  };
  const at = (path: string, params: Record<string, string>) =>
    `/workbench/${path}?${new URLSearchParams({ workspace: root, ...params }).toString()}`;

  it("sends a video in ranges, and nothing from outside the workspace", async () => {
    await clip("片子/04_导出成片/成片.mp4");
    const rel = "片子/04_导出成片/成片.mp4";
    const part = await app().request(at("file", { rel }), { headers: { range: "bytes=0-99" } });
    expect(part.status).toBe(206);
    expect((await part.arrayBuffer()).byteLength).toBe(100);
    for (const bad of ["../../etc/hosts", "/etc/hosts"]) {
      expect((await app().request(at("file", { rel: bad }))).status).toBe(400);
    }
    const thumb = await app().request(at("thumb", { rel }));
    expect(thumb.headers.get("content-type")).toBe("image/jpeg");
  });

  it("saves an uploaded file beside the others and never overwrites one", async () => {
    const id = await createVideo(root, { title: "片子" });
    const send = () =>
      app().request(at("videos/upload", { id, slot: "script", name: "../口播稿.txt" }), {
        method: "POST",
        body: "正文",
      });
    expect(await (await send()).json()).toEqual({ name: "口播稿.txt" });
    expect(await (await send()).json()).toEqual({ name: "口播稿-2.txt" });
    expect(stateOf(await only(), "script")).toBe("done");
  });
});
