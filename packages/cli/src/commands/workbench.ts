import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import {
  checkBinaryAvailable,
  ensureWorkspaceInitialized,
  getWorkspacePaths,
  listVideos,
  resolveWorkspaceRoot,
} from "@hyperframes/studio-server";
import { testPortOnAllHosts } from "../server/portUtils.js";
import { defineCommand } from "../utils/defineCommand.js";
import { openBrowser } from "../utils/openBrowser.js";
import { parsePort } from "../utils/port.js";
import type { Example } from "./_examples.js";

export const examples: Example[] = [
  ["打开工作台", "omw workbench open --workspace ~/Movies/AI剪辑项目"],
  ["查看每条视频的进度", "omw workbench status --json"],
];

const DEFAULT_PORT = "3031";
const START_TIMEOUT_MS = 60_000;
const PORTS_TO_TRY = 20;

/** The editor server needs a project to open; the workbench pages never show this one. */
const HOME_PROJECT = "omw-home";
const HOME_HTML = `<!doctype html>
<html lang="zh-CN">
<head><meta charset="utf-8" /><title>自媒体工作台</title></head>
<body>
<div id="root" data-composition-id="main" data-width="1080" data-height="1920" data-start="0" data-duration="1"></div>
<script>window.__timelines = window.__timelines || {};</script>
</body>
</html>
`;

/** The folder whose workbench already answers at this address, if there is one. */
async function runningWorkspace(origin: string): Promise<string | null> {
  const res = await fetch(`${origin}/api/workbench/status`).catch(() => null);
  if (!res?.ok) return null;
  const body: unknown = await res.json().catch(() => null);
  if (typeof body !== "object" || body === null || !("status" in body)) return null;
  const { status } = body;
  if (typeof status !== "object" || status === null || !("workspaceRoot" in status)) return null;
  return typeof status.workspaceRoot === "string" ? status.workspaceRoot : null;
}

async function isServing(origin: string, root: string): Promise<boolean> {
  const running = await runningWorkspace(origin);
  return running !== null && resolve(running) === resolve(root);
}

async function waitUntilServing(origin: string, root: string): Promise<boolean> {
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isServing(origin, root)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

/**
 * The first port where this folder's workbench already runs, or nothing runs at all. The preview
 * server would also move on from a busy port, but without telling anyone which one it took.
 */
async function pickPort(root: string, first: number): Promise<{ port: number; running: boolean }> {
  for (let port = first; port < first + PORTS_TO_TRY; port++) {
    if (await isServing(`http://localhost:${port}`, root)) return { port, running: true };
    if (await testPortOnAllHosts(port)) return { port, running: false };
  }
  throw new Error(`从 ${first} 开始的 ${PORTS_TO_TRY} 个端口都被占用，用 --port 换一个再试`);
}

function announce(port: number, browser: boolean): void {
  const url = `http://localhost:${port}/?mode=workbench`;
  console.log(`工作台已经打开：${url}`);
  if (browser) openBrowser(url);
}

async function open(root: string, firstPort: number, browser: boolean): Promise<void> {
  await ensureWorkspaceInitialized(root);
  const { port, running } = await pickPort(root, firstPort);
  if (running) return announce(port, browser);

  const home = join(getWorkspacePaths(root).cacheDir, HOME_PROJECT);
  await mkdir(home, { recursive: true });
  if (!existsSync(join(home, "index.html"))) await writeFile(join(home, "index.html"), HOME_HTML);

  const args = ["preview", home, "--port", String(port), "--foreground", "--no-open"];
  const child = spawn(process.execPath, [process.argv[1]!, ...args], {
    env: { ...process.env, OMW_WORKSPACE: root },
    stdio: ["inherit", "ignore", "inherit"],
  });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(signal, () => child.kill());
  }
  const exited = new Promise<void>((done, fail) => {
    child.on("error", fail);
    child.on("exit", (code) => (code ? fail(new Error("工作台没有启动")) : done()));
  });
  const origin = `http://localhost:${port}`;
  const ready = await Promise.race([waitUntilServing(origin, root), exited.then(() => false)]);
  if (!ready) {
    child.kill();
    throw new Error("工作台没有启动，用 --port 换一个端口再试");
  }
  announce(port, browser);
  await exited;
}

export default defineCommand({
  meta: { name: "workbench", description: "打开自媒体工作台，查看每条视频的进度" },
  args: {
    action: {
      type: "positional",
      description: "open 或 status",
      required: false,
      default: "open",
    },
    workspace: { type: "string", description: "存放所有视频的文件夹，默认是当前文件夹" },
    port: { type: "string", description: "网页端口", default: DEFAULT_PORT },
    browser: { type: "boolean", description: "启动后打开浏览器", default: true },
    json: { type: "boolean", description: "输出 JSON", default: false },
  },
  async run({ args }) {
    const root = resolveWorkspaceRoot(args.workspace);
    if (args.action === "status") {
      const [{ videos, problems }, ffmpeg] = await Promise.all([
        listVideos(root),
        checkBinaryAvailable("ffmpeg"),
      ]);
      const summary = videos.map((v) => ({
        id: v.id,
        title: v.title,
        nextStep: v.nextStep,
        steps: v.steps,
      }));
      if (args.json) {
        console.log(
          JSON.stringify({ ok: true, workspace: root, ffmpeg, videos: summary, problems }, null, 2),
        );
        return;
      }
      console.log(`${basename(root)} 里有 ${videos.length} 条视频`);
      for (const v of videos) {
        const next = v.steps.find((s) => s.id === v.nextStep);
        console.log(`- ${v.title}：${next ? next.detail : "已经全部完成"}`);
      }
      return;
    }
    await open(root, parsePort(args.port), args.browser);
  },
});
