import { FolderOpen, MusicNotes, SlidersHorizontal, SquaresFour } from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, cn, Select } from "../ui";
import { EmptyState, fieldClass, Panel, PromptCard, Thumb } from "./parts";
import { DESCRIBE_ASSETS_PROMPT } from "./prompts";
import {
  fileUrl,
  formatDuration,
  messageOf,
  wbGet,
  wbPost,
  type AssetView,
  type Notice,
} from "./workbenchApi";

interface LibraryView {
  total: number;
  undescribed: number;
  sources: string[];
  assets: AssetView[];
}

export function AssetsPage({
  workspaceName,
  hasModel,
  onNotice,
}: {
  workspaceName: string;
  hasModel: boolean;
  onNotice: Notice;
}) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [view, setView] = useState<LibraryView | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await wbGet<LibraryView>("/assets", { q: query, source }));
    } catch (err) {
      onNotice(messageOf(err), "error");
    }
  }, [onNotice, query, source]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 180);
    return () => clearTimeout(timer);
  }, [load]);

  const scan = async () => {
    setScanning(true);
    try {
      const res = await wbPost<{ total: number; added: number; failed: string[] }>("/assets/scan");
      await load();
      onNotice(
        res.failed.length > 0
          ? `有 ${res.failed.length} 个文件读不出来：${res.failed.slice(0, 3).join("、")}`
          : `素材库已更新，新增 ${res.added} 个文件`,
        res.failed.length > 0 ? "error" : "success",
      );
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setScanning(false);
    }
  };

  const picked = view?.assets.find((a) => a.id === pickedId) ?? view?.assets[0] ?? null;
  return (
    <>
      <Panel
        title="素材库"
        icon={SquaresFour}
        className="flex-1"
        actions={
          <Button variant="primary" size="md" loading={scanning} onClick={() => void scan()}>
            {scanning ? "正在读取" : "更新素材库"}
          </Button>
        }
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
          <input
            type="search"
            aria-label="搜索素材"
            placeholder="搜索画面，例如：海边、夜景、吃饭"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={cn(fieldClass, "h-ctl max-w-[320px]")}
          />
          <Select
            label="素材来源"
            value={source}
            options={[
              { label: "全部来源", value: "" },
              ...(view?.sources ?? []).map((s) => ({ label: s, value: s })),
            ]}
            onCommit={setSource}
            className="w-[180px]"
          />
          <span className="ml-auto text-step-11 tabular-nums text-text-muted">
            {view ? `${view.assets.length} 个文件` : ""}
          </span>
        </div>
        {view && view.assets.length === 0 ? (
          <EmptyState
            icon={FolderOpen}
            title={view.total === 0 ? "还没有素材" : "没有找到这样的画面"}
            action={
              view.total === 0 && (
                <Button variant="primary" loading={scanning} onClick={() => void scan()}>
                  更新素材库
                </Button>
              )
            }
          >
            {view.total === 0
              ? "单击“更新素材库”，工作台会读取“素材库”文件夹，以及每条视频用过的素材。"
              : "换一个说法，或者先让 WorkBuddy 给素材写上说明。"}
          </EmptyState>
        ) : (
          <ul className="grid min-h-0 flex-1 grid-cols-[repeat(auto-fill,minmax(172px,1fr))] content-start gap-2.5 overflow-y-auto p-3">
            {view?.assets.map((a) => (
              <li key={a.id}>
                <AssetTile
                  asset={a}
                  active={a.id === picked?.id}
                  onPick={() => setPickedId(a.id)}
                />
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel
        title="素材详情"
        icon={SlidersHorizontal}
        className="w-[312px] shrink-0 min-[1360px]:w-[348px]"
        actions={
          picked &&
          !picked.relPath.startsWith("/") && (
            <Button
              variant="ghost"
              size="sm"
              icon={<FolderOpen size={14} aria-hidden />}
              onClick={() => {
                const rel = picked.relPath.slice(0, picked.relPath.lastIndexOf("/"));
                wbPost("/open-folder", { rel }).catch((err) => onNotice(messageOf(err), "error"));
              }}
            >
              打开文件夹
            </Button>
          )
        }
      >
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {picked && <AssetDetail asset={picked} workspaceName={workspaceName} />}
          {view && view.undescribed > 0 && hasModel && (
            <DescribeCard waiting={view.undescribed} onProgress={load} onNotice={onNotice} />
          )}
          {view && view.undescribed > 0 && (
            <PromptCard
              label={hasModel ? "也可以交给 WorkBuddy" : "让 WorkBuddy 写画面说明"}
              text={DESCRIBE_ASSETS_PROMPT}
              hint={`还有 ${view.undescribed} 个文件没有说明。写好以后，就能按画面内容搜索。`}
              onNotice={onNotice}
            />
          )}
        </div>
      </Panel>
    </>
  );
}

/** Works through the files a few at a time, so it can be stopped and picked up again later. */
function DescribeCard({
  waiting,
  onProgress,
  onNotice,
}: {
  waiting: number;
  onProgress: () => Promise<void>;
  onNotice: Notice;
}) {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const stopped = useRef(false);
  useEffect(
    () => () => {
      stopped.current = true;
    },
    [],
  );

  const run = async () => {
    stopped.current = false;
    const failed: string[] = [];
    let done = 0;
    setProgress({ done, total: waiting });
    try {
      for (let remaining = waiting; remaining > 0 && !stopped.current; ) {
        const res = await wbPost<{ described: number; failed: string[]; remaining: number }>(
          "/assets/describe",
          { skip: failed },
        );
        done += res.described;
        failed.push(...res.failed);
        remaining = res.remaining;
        setProgress({ done, total: waiting });
        await onProgress();
      }
      if (failed.length > 0) onNotice(`有 ${failed.length} 个文件没有写成，可以再试一次`, "error");
      else if (done > 0) onNotice(`写好了 ${done} 个文件的说明`, "success");
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setProgress(null);
    }
  };
  return (
    <div className="space-y-2.5 rounded-lg border border-border-strong bg-bg-0 p-3">
      <p className="text-step-12 leading-relaxed text-text-2">
        {progress
          ? `正在看画面，已写好 ${progress.done} 个，共 ${progress.total} 个`
          : `还有 ${waiting} 个文件没有画面说明。写好以后，就能按画面内容搜索。`}
      </p>
      {progress ? (
        <>
          <div className="h-1 overflow-hidden rounded-full bg-press">
            <div
              className="h-full bg-accent transition-[width] duration-500"
              style={{ width: `${(progress.done / Math.max(1, progress.total)) * 100}%` }}
            />
          </div>
          <Button
            variant="secondary"
            onClick={() => {
              stopped.current = true;
            }}
          >
            停止
          </Button>
        </>
      ) : (
        <Button variant="primary" onClick={() => void run()}>
          写画面说明
        </Button>
      )}
    </div>
  );
}

function AssetTile({
  asset,
  active,
  onPick,
}: {
  asset: AssetView;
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
      <span className="relative block">
        {asset.kind === "audio" ? (
          <span className="flex aspect-video items-center justify-center bg-black text-white/60">
            <MusicNotes size={24} aria-hidden />
          </span>
        ) : (
          <Thumb
            rel={asset.relPath}
            version={asset.mtimeMs}
            className="aspect-video w-full rounded-none"
          />
        )}
        {asset.durationSec > 0 && (
          <span className="absolute bottom-1.5 right-1.5 rounded-sm bg-black/75 px-1 font-mono text-step-10 tabular-nums text-white">
            {formatDuration(asset.durationSec)}
          </span>
        )}
      </span>
      <span className="block px-2.5 py-2">
        <span className="block truncate text-step-12 font-medium text-text-0">
          {asset.summary || asset.fileName}
        </span>
        <span className="mt-0.5 block truncate text-step-11 text-text-muted">{asset.source}</span>
      </span>
    </button>
  );
}

function AssetDetail({ asset, workspaceName }: { asset: AssetView; workspaceName: string }) {
  const shape = asset.width > 0 ? `${asset.width}×${asset.height}` : "";
  const facts = [
    ["文件", asset.fileName],
    ["来源", asset.source === workspaceName ? "素材库" : asset.source],
    ["尺寸", shape],
    ["时长", asset.durationSec > 0 ? formatDuration(asset.durationSec) : ""],
  ].filter(([, value]) => value);
  return (
    <>
      <div className="flex h-[216px] items-center justify-center overflow-hidden rounded-md bg-black">
        {asset.kind === "video" ? (
          <video
            key={asset.id}
            src={fileUrl(asset.relPath)}
            controls
            preload="metadata"
            className="h-full w-full object-contain"
          />
        ) : asset.kind === "audio" ? (
          <audio key={asset.id} src={fileUrl(asset.relPath)} controls className="w-[90%]" />
        ) : (
          <Thumb rel={asset.relPath} className="h-full w-full" />
        )}
      </div>
      <p
        className={cn(
          "text-step-13 leading-relaxed",
          asset.summary ? "text-text-0" : "text-text-muted",
        )}
      >
        {asset.summary || "还没有画面说明"}
      </p>
      {asset.tags.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {asset.tags.map((t) => (
            <li key={t} className="rounded-sm bg-on px-1.5 py-0.5 text-step-11 text-accent-ink">
              {t}
            </li>
          ))}
        </ul>
      )}
      <dl className="space-y-1.5 border-t border-border pt-3 text-step-12">
        {facts.map(([name, value]) => (
          <div key={name} className="flex gap-3">
            <dt className="w-8 shrink-0 text-text-muted">{name}</dt>
            <dd className="min-w-0 break-all text-text-0">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
