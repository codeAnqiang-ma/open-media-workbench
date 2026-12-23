import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { effectFile, listEffects, withAutoplay } from "./effects.js";

let root = "";
const put = async (rel: string, content: string) => {
  await mkdir(join(root, rel, ".."), { recursive: true });
  await writeFile(join(root, rel), content);
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "omw-effects-"));
});
afterEach(() => rm(root, { recursive: true, force: true }));

it("lists a downloaded library and the user's own cards, own cards first", async () => {
  const lib = "特效库/下载的库";
  await put(
    `${lib}/zoom/template.json`,
    JSON.stringify({ name: "放大", category: "转场", duration: 4.6667, inputs: ["能换文字"] }),
  );
  await put(`${lib}/zoom/index.html`, "<body></body>");
  await put(`${lib}/zoom2/template.json`, JSON.stringify({ name: "缩小" }));
  await put(`${lib}/broken/template.json`, "{");
  await put(
    "特效库/我的特效库/catalog.json",
    JSON.stringify([
      { 代号: "pill", 名字: "标签", 用途: ["字卡"], 缩略图: "cards/pill/thumb.jpg" },
    ]),
  );
  await put("特效库/我的特效库/cards/pill/index.html", "");

  const effects = await listEffects(root);
  expect(effects.map((e) => e.name)).toEqual(["标签", "放大", "缩小"]);
  expect(effects[0]).toMatchObject({
    categories: ["字卡"],
    entryRelPath: "特效库/我的特效库/cards/pill/index.html",
    thumbRelPath: null,
  });
  expect(effects[1]).toMatchObject({
    duration: "4.7 秒",
    entryRelPath: `${lib}/zoom/index.html`,
    sheetRelPath: null,
  });
});

it("is empty before any library is there", async () => {
  expect(await listEffects(root)).toEqual([]);
});

it("serves files inside 特效库 only, even through a link", async () => {
  await put("特效库/a/x/index.html", "ok");
  await put("设置.json", "secret");
  await symlink(join(root, "设置.json"), join(root, "特效库/a/link.json"));
  await expect(effectFile(root, "特效库/a/x/index.html")).resolves.toContain("index.html");
  for (const rel of [
    "设置.json",
    "特效库/../设置.json",
    "特效库/a/link.json",
    "特效库",
    "/etc/hosts",
  ]) {
    await expect(effectFile(root, rel)).rejects.toThrow("没有找到");
  }
});

it("readies the registry before the effect's scripts and plays after them", () => {
  const page = withAutoplay("<html><head><script>A</script></head><body><p></p></body></html>");
  expect(page).toMatch(
    /<head><script>window\.__timelines.*<\/script><script>A<\/script>.*<p><\/p><script>addEvent.*<\/script><\/body>/,
  );
  expect(withAutoplay("<p></p>")).toMatch(/<p><\/p><script>addEvent.*<\/script>$/);
});
