import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { getWorkspacePaths, readLessons } from "./config.js";
import { fromAssetPath, readLibrary, saveAssetNotes } from "./library.js";
import { askModel } from "./model.js";
import { PLATFORM_SPECS } from "./platforms.js";
import { parseSrt, type ScriptCue } from "./subtitles.js";
import { thumbnailOf } from "./thumbs.js";
import type { AssetNote, AssetView, VideoProject } from "./types.js";
import { updateVideoInfo } from "./videos.js";

const CUES_PER_REQUEST = 120;
const MAX_SCRIPT_CHARS = 12_000;
const DESCRIBE_CONCURRENCY = 8;

function field(value: unknown, key: string): unknown {
  return typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
}
const textOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export interface Typo {
  cue: ScriptCue;
  wrong: string;
  right: string;
}

/** Wrong characters in the subtitles that a fixed word list cannot know about. */
export async function findTypos(cues: ScriptCue[]): Promise<Typo[]> {
  const parts: ScriptCue[][] = [];
  for (let i = 0; i < cues.length; i += CUES_PER_REQUEST) {
    parts.push(cues.slice(i, i + CUES_PER_REQUEST));
  }
  const found = await Promise.all(
    parts.map(async (part) => {
      const answer = await askModel([
        {
          type: "text",
          text: [
            "下面是一条视频的字幕，每行一条，行首是行号。找出写错的字，只找错别字、同音字和“的、地、得”用错的地方，不改说法，不润色，拿不准的不要列。",
            '返回 JSON：{"typos":[{"line":行号,"wrong":"原文里写错的片段","right":"正确写法"}]}，没有写错就返回空数组。',
            ...part.map((c, i) => `${i + 1} ${c.text}`),
          ].join("\n"),
        },
      ]);
      return listOf(field(answer, "typos")).flatMap((t): Typo[] => {
        const cue = part[Number(field(t, "line")) - 1];
        const [wrong, right] = [textOf(field(t, "wrong")), textOf(field(t, "right"))];
        // Only what is really in that line counts, so an invented mistake is never shown.
        return cue && wrong && right && wrong !== right && cue.text.includes(wrong)
          ? [{ cue, wrong, right }]
          : [];
      });
    }),
  );
  return found.flat();
}

/** What the video says: its script, or the words of its subtitles. */
async function spokenText(workspaceRoot: string, video: VideoProject): Promise<string> {
  const { root } = getWorkspacePaths(workspaceRoot);
  const script = video.scripts.find((s) => /\.(md|txt)$/i.test(s.name));
  if (script) return (await readFile(join(root, script.relPath), "utf8")).trim();
  const subtitle = video.subtitles.find((s) => extname(s.name).toLowerCase() === ".srt");
  if (!subtitle) return "";
  const cues = parseSrt(await readFile(join(root, subtitle.relPath), "utf8"));
  return cues.map((c) => c.text).join("\n");
}

/** Writes the title, description and tags. Without `replace`, only platforms still empty are filled. */
export async function writePublishCopy(
  workspaceRoot: string,
  video: VideoProject,
  replace: boolean,
): Promise<number> {
  const text = await spokenText(workspaceRoot, video);
  if (!text)
    throw new Error("这条视频没有文稿和字幕，可以把要求复制给 WorkBuddy，让它看过视频再写");
  const targets = video.publish.filter((p) => replace || (!p.title && !p.description));
  const specs = PLATFORM_SPECS.filter((s) => targets.some((t) => t.platform === s.id));
  if (specs.length === 0) return 0;
  const lessons = (await readLessons(workspaceRoot)).slice(-10);
  const answer = await askModel([
    {
      type: "text",
      text: [
        `给一条视频写发布用的标题、简介和话题。视频叫“${video.title}”，内容在最后。`,
        "标题写出观众熟悉的具体东西和这条视频回答的问题，让没看过的人一眼知道讲什么。只写内容里有的事实，不夸张，不用“震惊”“必看”“最”“第一”这类词，不加表情符号。",
        "简介写一两句完整的话，像跟朋友介绍这条视频讲了什么，直接从内容说起，不用“看完能知道”“本视频”这类开头，不引导私信、加群或去别的平台。话题写 3 到 5 个观众会搜索的词，不带 # 号。",
        `各平台标题的字数上限，标点也算：${specs.map((s) => `${s.id}（${s.name}）${s.titleLimit} 个字`).join("，")}。各平台的标题和简介分开写，不要照抄。`,
        ...(lessons.length > 0 ? [`以前总结的经验：${lessons.join("；")}`] : []),
        `返回 JSON，键是 ${specs.map((s) => s.id).join("、")}，值是 {"title":"","description":"","tags":[]}。`,
        "视频内容：",
        text.slice(0, MAX_SCRIPT_CHARS),
      ].join("\n"),
    },
  ]);
  let written = 0;
  for (const spec of specs) {
    const entry = field(answer, spec.id);
    const [title, description] = [
      textOf(field(entry, "title")),
      textOf(field(entry, "description")),
    ];
    if (!title || !description) continue;
    const tags = listOf(field(entry, "tags"))
      .map((t) => textOf(t).replace(/^#+/, ""))
      .filter(Boolean);
    await updateVideoInfo(workspaceRoot, video.id, {
      platform: spec.id,
      entry: { title, description, tags },
    });
    written++;
  }
  if (written === 0) throw new Error("模型返回的内容不完整，再试一次");
  return written;
}

async function describeOne(workspaceRoot: string, asset: AssetView): Promise<AssetNote> {
  const { root } = getWorkspacePaths(workspaceRoot);
  const picture = asset.contactSheetRelPath
    ? join(root, asset.contactSheetRelPath)
    : await thumbnailOf(workspaceRoot, fromAssetPath(root, asset.relPath));
  const data = (await readFile(picture)).toString("base64");
  const what = asset.contactSheetRelPath
    ? "这是一段视频里按时间先后取出的四帧，左上、右上、左下、右下。"
    : "这是一张图片。";
  const answer = await askModel([
    { type: "image_url", image_url: { url: `data:image/jpeg;base64,${data}` } },
    {
      type: "text",
      text: `${what}用一句 30 个字以内的话写清画面里有什么、在做什么，再给 5 到 8 个别人找这段画面时会输入的词，既有画面里具体的东西，也有概括的说法，例如吃面的画面可以写“面条、吃饭、美食”。只写看得见的内容，不猜人物身份。返回 JSON：{"summary":"","tags":[]}`,
    },
  ]);
  const summary = textOf(field(answer, "summary"));
  if (!summary) throw new Error("模型返回的内容不完整，再试一次");
  return { summary, tags: listOf(field(answer, "tags")).map(textOf).filter(Boolean) };
}

/** Describes the next few files, so the page can show progress and stop between two calls. */
export async function describeAssets(
  workspaceRoot: string,
  limit: number,
  skip: ReadonlySet<string>,
): Promise<{ described: number; failed: string[]; remaining: number }> {
  const waiting = (await readLibrary(workspaceRoot)).filter(
    (a) => a.kind !== "audio" && !a.summary && !skip.has(a.relPath),
  );
  const batch = waiting.slice(0, limit);
  const notes: Record<string, AssetNote> = {};
  const failed: string[] = [];
  let firstError: unknown = null;
  let cursor = 0;
  await Promise.all(
    Array.from({ length: DESCRIBE_CONCURRENCY }, async () => {
      while (cursor < batch.length) {
        const asset = batch[cursor++]!;
        try {
          notes[asset.relPath] = await describeOne(workspaceRoot, asset);
        } catch (err) {
          firstError ??= err;
          failed.push(asset.relPath);
        }
      }
    }),
  );
  const described = Object.keys(notes).length;
  // Nothing worked, so the cause is the service rather than one file: stop and say why.
  if (described === 0 && firstError) throw firstError;
  if (described > 0) await saveAssetNotes(workspaceRoot, notes);
  return { described, failed, remaining: waiting.length - batch.length };
}
