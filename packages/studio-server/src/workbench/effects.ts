import { existsSync } from "node:fs";
import { readdir, readFile, realpath } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { WORKSPACE_DIRS } from "./config.js";
import type { EffectView } from "./types.js";

type Fields = Record<string, unknown>;

const isFields = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

/** A downloaded library: one folder per effect, described by its template.json. */
async function readTemplate(dir: string, rel: string, source: string): Promise<EffectView | null> {
  const [info, origin] = await Promise.all([
    readJson(join(dir, "template.json")),
    readJson(join(dir, "source-info.json")),
  ]);
  if (!isFields(info) || !text(info.name)) return null;
  const file = (name: unknown, fallback: string) => {
    const found = text(name) || fallback;
    return existsSync(join(dir, found)) ? `${rel}/${found}` : null;
  };
  return {
    id: rel,
    name: text(info.name),
    action: text(info.description),
    categories: [text(info.category)].filter(Boolean),
    useWhen: text(info.useWhen),
    avoidWhen: text(info.avoidWhen),
    notes: list(info.inputs),
    duration: typeof info.duration === "number" ? `${Number(info.duration.toFixed(1))} 秒` : "",
    source,
    origin: isFields(origin) ? text(origin.upstreamRepo) : "",
    keywords: list(info.tags),
    dirRelPath: rel,
    docRelPath: `${rel}/template.json`,
    entryRelPath: file(info.entry, "index.html"),
    thumbRelPath: file(info.thumbnail, "thumbnail.jpg"),
    sheetRelPath: file(null, "sheet.jpg"),
  };
}

/** The user's own cards, listed in the catalog.json that the Motion模板库Skill keeps. */
async function readCards(dir: string, rel: string, source: string): Promise<EffectView[]> {
  const catalog = await readJson(join(dir, "catalog.json"));
  if (!Array.isArray(catalog)) return [];
  return catalog.flatMap((card): EffectView[] => {
    if (!isFields(card) || !text(card["代号"]) || !text(card["名字"])) return [];
    const cardRel = `${rel}/cards/${text(card["代号"])}`;
    const file = (name: string) => (name && existsSync(join(dir, name)) ? `${rel}/${name}` : null);
    return [
      {
        id: cardRel,
        name: text(card["名字"]),
        action: text(card["一句话"]),
        categories: list(card["用途"]),
        useWhen: "",
        avoidWhen: "",
        notes: [text(card["可换"])].filter(Boolean),
        duration: text(card["时长"]),
        source,
        origin: text(card["来源"]),
        keywords: [],
        dirRelPath: cardRel,
        docRelPath: file(text(card["说明书"])) ?? cardRel,
        entryRelPath: file(`cards/${text(card["代号"])}/index.html`),
        thumbRelPath: file(text(card["缩略图"])),
        sheetRelPath: file(text(card["联系图"])),
      },
    ];
  });
}

/** Every effect under 特效库. Each folder in it is one library, whoever made it. */
export async function listEffects(workspaceRoot: string): Promise<EffectView[]> {
  const root = join(workspaceRoot, WORKSPACE_DIRS.effects);
  if (!existsSync(root)) return [];
  const foldersOf = async (dir: string) =>
    (await readdir(dir, { withFileTypes: true }))
      .filter((d) => d.isDirectory() && !d.name.startsWith("."))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, "zh-CN"));
  const libraries = await Promise.all(
    (await foldersOf(root)).map(async (source) => {
      const dir = join(root, source);
      const rel = `${WORKSPACE_DIRS.effects}/${source}`;
      const folders = await foldersOf(dir);
      const [cards, templates] = await Promise.all([
        readCards(dir, rel, source),
        Promise.all(folders.map((name) => readTemplate(join(dir, name), `${rel}/${name}`, source))),
      ]);
      return [...cards, ...templates.filter((t) => t !== null)];
    }),
  );
  // The user's own few cards come before a downloaded library of hundreds.
  return libraries.sort((a, b) => a.length - b.length).flat();
}

/** A file of an effect. The page only plays what lies inside 特效库. */
export async function effectFile(workspaceRoot: string, rel: string): Promise<string> {
  const root = resolve(workspaceRoot, WORKSPACE_DIRS.effects);
  const target = resolve(workspaceRoot, rel);
  const missing = new Error("没有找到这个特效文件");
  if (rel.includes("\0") || !existsSync(target)) throw missing;
  const inside = relative(await realpath(root), await realpath(target));
  if (!inside || inside === ".." || inside.startsWith(`..${sep}`) || resolve(inside) === inside) {
    throw missing;
  }
  return target;
}

/** Effects wait for a video to drive them; on their own page they play, hold, and start over. */
const REGISTRY = `<script>window.__timelines=window.__timelines||{}</script>`;
// Some register their timeline only once their fonts are in, so the first seconds are watched.
const AUTOPLAY = `<script>addEventListener("load",()=>{const seen=new Set();const look=()=>{for(const tl of Object.values(window.__timelines)){if(seen.has(tl))continue;seen.add(tl);tl.eventCallback("onComplete",()=>setTimeout(()=>tl.restart(),900));tl.play(0)}};look();const timer=setInterval(look,100);setTimeout(()=>clearInterval(timer),8000)})</script>`;

export function withAutoplay(html: string): string {
  // Some effects count on the video's page having made the registry before their own scripts run.
  const start = Math.max(0, html.search(/<script\b/i));
  const end = Math.max(html.lastIndexOf("</body>"), start);
  const tail = end > start ? end : html.length;
  return html.slice(0, start) + REGISTRY + html.slice(start, tail) + AUTOPLAY + html.slice(tail);
}
