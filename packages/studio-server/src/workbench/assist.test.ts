import { createServer, type Server } from "node:http";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerWorkbenchRoutes } from "../routes/workbench.js";
import { describeAssets, findTypos, writePublishCopy } from "./assist.js";
import { runReadOnlyVideoAudit } from "./auditor.js";
import { getWorkspacePaths } from "./config.js";
import { readLibrary, scanLibrary } from "./library.js";
import { runToolCommand } from "./mediaProbe.js";
import { modelStatus, saveModelConfig } from "./model.js";
import { parseSrt } from "./subtitles.js";
import { listVideos, updateVideoInfo } from "./videos.js";

const KEY = "test-key-not-real";
let root = "";
let service: Server;
let baseUrl = "";
let answer: unknown = {};
let httpStatus = 200;
let prompts: string[] = [];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "omw-"));
  process.env.OMW_MODEL_CONFIG = join(root, "设置", "model.json");
  [answer, httpStatus, prompts] = [{}, 200, []];
  service = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d));
    req.on("end", () => {
      prompts.push(body);
      res.statusCode = req.headers.authorization === `Bearer ${KEY}` ? httpStatus : 401;
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
    });
  });
  await new Promise<void>((done) => service.listen(0, "127.0.0.1", done));
  baseUrl = `http://127.0.0.1:${(service.address() as AddressInfo).port}`;
});
afterEach(async () => {
  await new Promise((done) => service.close(done));
  await rm(root, { recursive: true, force: true });
});

const connect = () => saveModelConfig({ baseUrl, model: "any", apiKey: KEY });
const SRT =
  "1\n00:00:00,000 --> 00:00:01,000\n它跑的最快\n\n2\n00:00:01,000 --> 00:00:02,000\n再见\n";

async function clip(rel: string): Promise<string> {
  const file = join(root, rel);
  await mkdir(join(file, ".."), { recursive: true });
  await runToolCommand("ffmpeg", [
    ...["-y", "-v", "error", "-f", "lavfi", "-i", "testsrc=s=180x320:d=2:r=25"],
    ...["-f", "lavfi", "-i", "sine=f=440:d=2", "-pix_fmt", "yuv420p", "-shortest", file],
  ]);
  return file;
}

describe("model settings", () => {
  it("keeps the key private to this computer and never sends it back to a page", async () => {
    await connect();
    const file = process.env.OMW_MODEL_CONFIG!;
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    const api = new Hono();
    registerWorkbenchRoutes(api);
    const res = await api.request(`/workbench/status?workspace=${encodeURIComponent(root)}`);
    const text = await res.text();
    expect(JSON.parse(text).status.model).toEqual({ configured: true, baseUrl, model: "any" });
    expect(text).not.toContain(KEY);
  });

  it("does not hand a saved key to a new address, or save one the service refuses", async () => {
    await connect();
    await expect(saveModelConfig({ baseUrl: "https://other.example" })).rejects.toThrow("重新填写");
    await expect(saveModelConfig({ apiKey: "wrong" })).rejects.toThrow("密钥不正确");
    expect(await modelStatus()).toMatchObject({ configured: true, baseUrl });
    expect(await readFile(process.env.OMW_MODEL_CONFIG!, "utf8")).toContain(KEY);
  });
});

describe("what the model is used for", () => {
  it("only reports wrong characters that are really in that line", async () => {
    await connect();
    answer = {
      typos: [
        { line: 1, wrong: "跑的", right: "跑得" },
        { line: 2, wrong: "没有这几个字", right: "别的" },
        { line: 9, wrong: "再见", right: "在见" },
      ],
    };
    expect(await findTypos(parseSrt(SRT))).toMatchObject([{ wrong: "跑的", right: "跑得" }]);
  });

  it("still finishes the check when the model cannot be reached", async () => {
    const videoPath = await clip("片子/04_导出成片/片子.mp4");
    const srtPath = join(root, "片子/片子.srt");
    await writeFile(srtPath, SRT);
    expect((await runReadOnlyVideoAudit(root, { videoPath, srtPath })).typoCheck).toBe("off");
    await connect();
    answer = { typos: [{ line: 1, wrong: "跑的", right: "跑得" }] };
    const checked = await runReadOnlyVideoAudit(root, { videoPath, srtPath });
    expect(checked.typoCheck).toBe("done");
    expect(checked.findings.map((f) => f.suggestion)).toContain("可能应该写成“跑得”");
    httpStatus = 500;
    const failed = await runReadOnlyVideoAudit(root, { videoPath, srtPath });
    expect(failed.typoCheck).toBe("failed");
    expect(failed.metrics.subtitleCueCount).toBe(2);
  });

  it("writes the publishing text from the script, leaving what is already written", async () => {
    await clip("片子/04_导出成片/片子.mp4");
    await expect(
      connect().then(async () =>
        writePublishCopy(root, (await listVideos(root)).videos[0]!, false),
      ),
    ).rejects.toThrow("没有文稿和字幕");
    await writeFile(join(root, "片子/口播稿.txt"), "猎豹为什么跑得快");
    await updateVideoInfo(root, "片子", { platform: "douyin", entry: { title: "自己写的" } });
    const copy = { title: "标题", description: "简介", tags: ["#猎豹", "动物"] };
    answer = { douyin: copy, xiaohongshu: copy };
    const video = async () => (await listVideos(root)).videos[0]!;
    expect(await writePublishCopy(root, await video(), false)).toBe(1);
    expect((await video()).publish).toMatchObject([
      { platform: "douyin", title: "自己写的" },
      { platform: "xiaohongshu", title: "标题", tags: ["猎豹", "动物"] },
    ]);
    expect(prompts.at(-1)).toContain("猎豹为什么跑得快");
    expect(await writePublishCopy(root, await video(), true)).toBe(2);
    expect((await video()).publish[0]!.title).toBe("标题");
  });

  it("describes footage without touching descriptions that already exist", async () => {
    await clip("素材库/海边.mp4");
    await clip("素材库/夜景.mp4");
    await scanLibrary(root);
    const { assetNotesPath } = getWorkspacePaths(root);
    await writeFile(
      assetNotesPath,
      JSON.stringify({ "素材库/海边.mp4": { summary: "原来的说明" } }),
    );
    await connect();
    answer = { summary: "夜里的街道", tags: ["夜景"] };
    expect(await describeAssets(root, 8, new Set())).toEqual({
      described: 1,
      failed: [],
      remaining: 0,
    });
    const summaries = (await readLibrary(root)).map((a) => a.summary).sort();
    expect(summaries).toEqual(["原来的说明", "夜里的街道"].sort());
    expect(prompts.at(-1)).toContain("data:image/jpeg;base64,");

    await writeFile(assetNotesPath, "{坏了");
    await expect(describeAssets(root, 1, new Set())).rejects.toThrow("格式不对");
    expect(await readFile(assetNotesPath, "utf8")).toBe("{坏了");
  });
});
