import { resolveWorkspaceRoot, runReadOnlyVideoAudit } from "@hyperframes/studio-server";
import { defineCommand } from "../utils/defineCommand.js";
import type { Example } from "./_examples.js";

export const examples: Example[] = [
  ["检查一条成片", "omw audit 成片.mp4 --workspace ~/Movies/AI剪辑项目 --json"],
  ["连同字幕一起检查", "omw audit 成片.mp4 --srt 字幕.srt --json"],
];

export default defineCommand({
  meta: {
    name: "audit",
    description: "检查成片的黑屏、白屏、静止画面、静音、破音和字幕，不修改视频",
  },
  args: {
    video: { type: "positional", description: "成片的路径", required: true },
    srt: { type: "string", description: "字幕文件的路径" },
    workspace: { type: "string", description: "存放所有视频的文件夹，默认是当前文件夹" },
    json: { type: "boolean", description: "输出 JSON", default: false },
  },
  async run({ args }) {
    const report = await runReadOnlyVideoAudit(resolveWorkspaceRoot(args.workspace), {
      videoPath: args.video,
      srtPath: args.srt,
    });
    if (args.json) {
      console.log(JSON.stringify({ ok: true, report }, null, 2));
      return;
    }
    console.log(`需要修改 ${report.redCount} 处，建议确认 ${report.yellowCount} 处`);
    for (const f of report.findings) {
      const at = f.startSec === null ? "整条视频" : `${f.startSec.toFixed(1)} 秒`;
      console.log(`- ${at} ${f.category}：${f.message}。${f.suggestion}`);
    }
  },
});
