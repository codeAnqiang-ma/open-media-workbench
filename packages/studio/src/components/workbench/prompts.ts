import {
  formatDuration,
  type AuditFinding,
  type EffectView,
  type PublishPlatformSpec,
  type VideoProject,
  type VideoPublishView,
} from "./workbenchApi";

/** The kinds of video a creator makes, each with the Skill that edits it. */
export const VIDEO_TYPES: ReadonlyArray<{ name: string; skill: string }> = [
  { name: "真人口播", skill: "口播剪辑Skill" },
  { name: "口播加录屏教学", skill: "口播教学讲解Skill" },
  { name: "录屏教程", skill: "录屏教程剪辑Skill" },
  { name: "不出镜科普", skill: "不出镜科普剪辑Skill" },
  { name: "知识动画", skill: "vibe知识大赏Skill" },
  { name: "新闻科普", skill: "Vox杂志拼贴风新闻科普视频Skill" },
  { name: "文章、PPT 讲解", skill: "文章与PPT转讲解视频Skill" },
  { name: "旅行 Vlog", skill: "旅行Vlog剪辑Skill" },
  { name: "素材混剪", skill: "素材混剪Skill" },
  { name: "长视频切片", skill: "长视频切片Skill" },
  { name: "商品介绍", skill: "商品介绍视频剪辑Skill" },
  { name: "产品宣传片", skill: "发布会风格宣传片剪辑Skill" },
  { name: "产品拆解动画", skill: "产品结构拆解动画Skill" },
  { name: "创意短片", skill: "虚实结合剪辑Skill" },
  { name: "文字 MV", skill: "动感文字MV剪辑Skill" },
  { name: "片头片尾", skill: "品牌标志动画剪辑Skill" },
];

const parentOf = (rel: string) => rel.slice(0, rel.lastIndexOf("/"));
const outputDir = (v: VideoProject) =>
  v.cuts[0] ? parentOf(v.cuts[0].relPath) : `${v.id}/04_导出成片`;
const materialDir = (v: VideoProject) => `${v.id}/01_原始素材`;

export function scriptPrompt(v: VideoProject): string {
  return `给“${v.title}”写一版口播稿。先看 工作台数据/剪辑规范.md 和 工作台数据/复盘经验.md，再列出这条视频可以讲的几个要点给我选。选好以后写全文，保存成 ${materialDir(v)}/口播稿.md。`;
}

export function materialPrompt(v: VideoProject): string {
  const script = v.scripts[0] ? `先看文稿 ${v.scripts[0].relPath}，再` : "先";
  return `给“${v.title}”找素材。${script}看 工作台数据/素材说明.json 里有哪些能用的画面，列一张表，写清楚哪一句配哪个画面，还缺哪些画面。我确认以后，把选中的文件复制到 ${materialDir(v)}。`;
}

export function editPrompt(v: VideoProject): string {
  const skill = VIDEO_TYPES.find((t) => t.name === v.type)?.skill;
  const script = v.scripts[0] ? `，文稿是 ${v.scripts[0].relPath}` : "";
  return `${skill ? `/${skill} ` : ""}剪“${v.title}”这条视频，素材在 ${materialDir(v)}${script}。先看 工作台数据/剪辑规范.md，再给我看剪辑方案，我确认了再剪。成片保存到 ${outputDir(v)}。`;
}

export function fixPrompt(v: VideoProject, video: string, findings: AuditFinding[]): string {
  const lines = findings.map((f, i) => {
    const at = f.startSec === null ? "整条视频" : formatDuration(f.startSec);
    return `${i + 1}. ${at}，${f.category}：${f.message}。${f.suggestion}。`.replace(/。+/g, "。");
  });
  return `“${v.title}”的成片 ${video} 有下面 ${findings.length} 处要改，改好以后重新导出，保存到 ${outputDir(v)}，原来的成片留着。\n${lines.join("\n")}`;
}

export function coverPrompt(v: VideoProject, missing: string[]): string {
  const ratios = missing.length > 0 ? missing : ["3:4", "4:3"];
  const from = v.cuts[0] ? `画面从 ${v.cuts[0].relPath} 里挑，` : "";
  const names = ratios.map((r) => `视频封面_${r.replace(":", "x")}.png`).join("、");
  const want = ratios.length > 1 ? `${ratios.join(" 和 ")} 各一张` : `一张 ${ratios[0]} 的`;
  return `/封面设计Skill 给“${v.title}”做封面，${want}。${from}先给我看效果，定下来以后保存到 ${outputDir(v)}，文件名用 ${names}。`;
}

export function publishCopyPrompt(v: VideoProject, specs: PublishPlatformSpec[]): string {
  const source = v.scripts[0]?.relPath ?? v.subtitles[0]?.relPath ?? v.cuts[0]?.relPath;
  const limits = specs.map((s) => `${s.name}不超过 ${s.titleLimit} 个字`).join("，");
  const keys = specs.map((s) => `${s.name}写在 ${s.id}`).join("，");
  return `给“${v.title}”写发布用的标题、简介和话题，要发到${specs.map((s) => s.name).join("、")}。${source ? `先看 ${source}。` : ""}标题的字数，${limits}。先给我看，我确认以后写进 ${v.id}/视频信息.json 的 publish 里，${keys}，每一项都有 title、description 和 tags。`;
}

export function fillFormPrompt(
  v: VideoProject,
  spec: PublishPlatformSpec,
  entry: VideoPublishView,
): string {
  const covers = spec.covers.flatMap((ratio) => {
    const file = v.covers.find((c) => c.ratio === ratio)?.relPath;
    return file ? [`${ratio} 用 ${file}`] : [];
  });
  return [
    `打开${spec.name}的创作者后台 ${spec.creatorUrl} ，把“${v.title}”的发布页面填好。`,
    `视频：${entry.resolvedVideo ?? ""}`,
    `标题：${entry.title}`,
    `简介：${entry.description}`,
    `话题：${entry.tags.join("、")}`,
    ...(covers.length > 0 ? [`封面：${covers.join("，")}`] : []),
    `全部填好以后停下来，不要点发布，我核对以后自己发。再把 ${v.id}/视频信息.json 里 ${spec.id} 的 status 改成 filled。`,
  ].join("\n");
}

export function momentPrompt(
  v: VideoProject,
  sec: number,
  subtitle: string | null,
  frames: string[],
): string {
  const line = subtitle ? `，这时说的是“${subtitle}”` : "";
  return `“${v.title}”播到 ${formatDuration(sec)} 时离开的人比较多${line}。看一下这几张画面：${frames.join("、")}，再看成片 ${v.cuts[0]?.relPath ?? ""} 前后的内容，说说观众可能为什么离开，给我两种改法。`;
}

export function effectPrompt(effect: EffectView, v: VideoProject | null): string {
  const target = v ? `“${v.title}”` : "我正在做的视频";
  const project = v?.editorRelPath ? `，动画工程在 ${v.editorRelPath}` : "";
  return `把特效“${effect.name}”用到${target}里${project}。特效在 ${effect.dirRelPath}，先看 ${effect.docRelPath}${effect.sheetRelPath ? ` 和 ${effect.sheetRelPath}` : ""}。告诉我放在哪一句最合适，我确认以后，把这个特效的文件夹复制到动画工程里再改，文字和颜色换成这条视频的，特效库里的原文件不要动。`;
}

export const DOWNLOAD_EFFECTS_PROMPT =
  "把这个开源特效库下载到 特效库/动效特效库，https://github.com/codeAnqiang-ma/hyperframes-motion-library ，下载完告诉我一共有多少个特效，分哪几类。";

export const DESCRIBE_ASSETS_PROMPT =
  "给素材库里还没有说明的画面写说明。文件清单在 工作台数据/缓存/索引.json 的 assets 里，视频看 contactSheetRelPath 对应的拼图，图片直接看原图。每个文件写一句画面说明和 3 到 5 个关键词，写进 工作台数据/素材说明.json，用 relPath 当键，每一项有 summary 和 tags，已经写好的不要改。";
