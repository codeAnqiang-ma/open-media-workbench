import {
  readLibrary,
  resolveWorkspaceRoot,
  scanLibrary,
  searchAssets,
} from "@hyperframes/studio-server";
import { defineCommand } from "../utils/defineCommand.js";
import type { Example } from "./_examples.js";

export const examples: Example[] = [
  ["更新素材库", "omw assets scan --workspace ~/Movies/AI剪辑项目 --json"],
  ["搜索素材", 'omw assets search "海边" --json'],
];

export default defineCommand({
  meta: { name: "assets", description: "更新和搜索素材库" },
  args: {
    action: {
      type: "positional",
      description: "scan 或 search",
      required: false,
      default: "search",
    },
    query: { type: "positional", description: "要找的画面", required: false },
    workspace: { type: "string", description: "存放所有视频的文件夹，默认是当前文件夹" },
    json: { type: "boolean", description: "输出 JSON", default: false },
  },
  async run({ args }) {
    const root = resolveWorkspaceRoot(args.workspace);
    if (args.action === "scan") {
      const result = await scanLibrary(root);
      console.log(
        args.json
          ? JSON.stringify({ ok: true, ...result }, null, 2)
          : `素材库共有 ${result.total} 个文件，新增 ${result.added} 个`,
      );
      return;
    }
    const assets = searchAssets(await readLibrary(root), args.query ?? "");
    if (args.json) {
      console.log(JSON.stringify({ ok: true, assets }, null, 2));
      return;
    }
    for (const a of assets) console.log(`${a.relPath}  ${a.summary}`);
  },
});
