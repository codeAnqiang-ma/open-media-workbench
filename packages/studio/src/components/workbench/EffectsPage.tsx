import { CornersOut, FolderOpen, MagicWand, SlidersHorizontal } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, cn, Select } from "../ui";
import { EmptyState, fieldClass, Panel, PromptCard } from "./parts";
import { DOWNLOAD_EFFECTS_PROMPT, effectPrompt } from "./prompts";
import {
  effectUrl,
  fileUrl,
  messageOf,
  wbGet,
  wbPost,
  type EffectView,
  type Notice,
  type VideoProject,
} from "./workbenchApi";

/** The size effects are drawn at. */
const STAGE = { width: 1920, height: 1080 };

export function EffectsPage({
  videos,
  selected,
  onNotice,
}: {
  videos: VideoProject[];
  selected: VideoProject | null;
  onNotice: Notice;
}) {
  const [effects, setEffects] = useState<EffectView[] | null>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [videoId, setVideoId] = useState(selected?.id ?? "");

  useEffect(() => {
    const load = () =>
      wbGet<{ effects: EffectView[] }>("/effects")
        .then((r) => setEffects(r.effects))
        .catch((err) => onNotice(messageOf(err), "error"));
    void load();
    // A library that WorkBuddy has just downloaded shows up when the user comes back here.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [onNotice]);

  const categories = useMemo(() => countCategories(effects ?? []), [effects]);
  const shown = useMemo(
    () => (effects ?? []).filter((e) => matches(e, query, category)),
    [effects, query, category],
  );

  const picked = shown.find((e) => e.id === pickedId) ?? shown[0] ?? null;
  const video = videos.find((v) => v.id === videoId) ?? null;
  return (
    <>
      <Panel title="特效库" icon={MagicWand} className="flex-1">
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <input
            type="search"
            aria-label="搜索特效"
            placeholder="搜索动作，例如：数字、转场、放大"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={cn(fieldClass, "h-ctl max-w-[320px]")}
          />
          <Select
            label="特效类别"
            value={category}
            options={[
              { label: "全部类别", value: "" },
              ...categories.map(([name, count]) => ({ label: `${name}（${count}）`, value: name })),
            ]}
            onCommit={setCategory}
            className="w-[180px]"
          />
          <span className="ml-auto text-step-11 tabular-nums text-text-muted">
            {effects ? `${shown.length} 个特效` : ""}
          </span>
        </div>
        {effects && shown.length === 0 ? (
          <EmptyState
            icon={MagicWand}
            title={effects.length === 0 ? "还没有特效" : "没有找到这样的特效"}
          >
            {effects.length === 0
              ? "把特效库放进“特效库”文件夹，就会显示在这里。右侧有下载的要求，可以交给 WorkBuddy。"
              : "换一个说法，或者改选“全部类别”。"}
          </EmptyState>
        ) : (
          <ul className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(188px,1fr))] content-start gap-2.5 overflow-y-auto p-3">
            {shown.map((e) => (
              <li key={e.id}>
                <EffectTile
                  effect={e}
                  active={e.id === picked?.id}
                  onPick={() => setPickedId(e.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel
        title="特效详情"
        icon={SlidersHorizontal}
        className="w-[340px] shrink-0 min-[1360px]:w-[440px]"
        actions={
          picked && (
            <Button
              variant="ghost"
              size="sm"
              icon={<FolderOpen size={14} aria-hidden />}
              onClick={() =>
                void wbPost("/open-folder", { rel: picked.dirRelPath }).catch((err) =>
                  onNotice(messageOf(err), "error"),
                )
              }
            >
              打开文件夹
            </Button>
          )
        }
      >
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {picked && (
            <>
              <EffectPlayer key={picked.id} effect={picked} />
              <EffectDetail effect={picked} />
              <Select
                label="用到哪条视频"
                value={video?.id ?? ""}
                options={[
                  { label: "选择要用到哪条视频", value: "" },
                  ...videos.map((v) => ({ label: v.title, value: v.id })),
                ]}
                onCommit={setVideoId}
                className="w-full"
              />
              <PromptCard text={effectPrompt(picked, video)} onNotice={onNotice} />
              {picked.sheetRelPath && (
                <figure className="space-y-1.5">
                  <figcaption className="text-step-12 font-semibold text-text-0">
                    每秒的画面
                  </figcaption>
                  <img
                    src={fileUrl(picked.sheetRelPath)}
                    alt={`${picked.name}每秒的画面`}
                    className="w-full rounded-md border border-border"
                  />
                </figure>
              )}
            </>
          )}
          {effects?.length === 0 && (
            <PromptCard
              label="让 WorkBuddy 下载特效库"
              text={DOWNLOAD_EFFECTS_PROMPT}
              hint="下载完回到这个页面，特效会自动显示出来。"
              onNotice={onNotice}
            />
          )}
        </div>
      </Panel>
    </>
  );
}

function countCategories(effects: EffectView[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const name of effects.flatMap((e) => e.categories)) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function matches(e: EffectView, query: string, category: string): boolean {
  if (category && !e.categories.includes(category)) return false;
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const all = [e.name, e.action, e.useWhen, ...e.categories, ...e.keywords].join(" ").toLowerCase();
  return words.every((w) => all.includes(w));
}

function EffectTile({
  effect,
  active,
  onPick,
}: {
  effect: EffectView;
  active: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active}
      onClick={onPick}
      className={cn(
        "w-full cursor-pointer overflow-hidden rounded-lg border bg-raised text-left transition-colors duration-hover",
        active ? "border-accent" : "border-border-strong hover:border-text-off",
      )}
    >
      <span className="block aspect-video bg-black">
        {effect.thumbRelPath && (
          <img
            src={fileUrl(effect.thumbRelPath)}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        )}
      </span>
      <span className="block px-2.5 py-2">
        <span className="block truncate text-step-12 font-medium text-text-0">{effect.name}</span>
        <span className="mt-0.5 block truncate text-step-11 text-text-muted">
          {effect.categories.join("、")}
        </span>
      </span>
    </button>
  );
}

/** Plays the effect itself, not a recording. Its scripts get no access to the workbench. */
function EffectPlayer({ effect }: { effect: EffectView }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  if (!effect.entryRelPath) return null;
  const scale = Math.min(size.width / STAGE.width, size.height / STAGE.height);
  return (
    <div className="group relative">
      <div
        ref={box}
        className="flex aspect-video w-full items-center justify-center overflow-hidden rounded-md bg-black"
      >
        <iframe
          title={`${effect.name}预览`}
          src={effectUrl(effect.entryRelPath)}
          sandbox="allow-scripts"
          className="shrink-0 border-0"
          style={{ ...STAGE, transform: `scale(${scale})` }}
        />
      </div>
      <button
        type="button"
        aria-label="全屏播放"
        title="全屏播放"
        onClick={() => void box.current?.requestFullscreen()}
        className="absolute bottom-2 right-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-md bg-black/60 text-white opacity-0 transition-opacity duration-hover hover:bg-black/80 focus-visible:opacity-100 group-hover:opacity-100"
      >
        <CornersOut size={15} aria-hidden />
      </button>
    </div>
  );
}

function EffectDetail({ effect }: { effect: EffectView }) {
  const facts = [
    ["适合", effect.useWhen],
    ["不适合", effect.avoidWhen],
    ["可以改", effect.notes.join("\n")],
    ["时长", effect.duration],
    [
      "来源",
      [effect.source, effect.origin.replace("https://github.com/", "")].filter(Boolean).join("，"),
    ],
  ].filter(([, value]) => value);
  return (
    <>
      <div className="space-y-1.5">
        <h3 className="text-step-14 font-semibold text-text-0">{effect.name}</h3>
        <p className="text-step-12 leading-relaxed text-text-1">{effect.action}</p>
      </div>
      <dl className="space-y-2 border-t border-border pt-3 text-step-12 leading-relaxed">
        {facts.map(([name, value]) => (
          <div key={name} className="flex gap-3">
            <dt className="w-9 shrink-0 text-text-muted">{name}</dt>
            <dd className="min-w-0 whitespace-pre-line break-words text-text-1">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
