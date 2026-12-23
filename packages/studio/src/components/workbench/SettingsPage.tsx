import { FolderOpen, GearSix, PaperPlaneTilt } from "@phosphor-icons/react";
import { useState } from "react";
import { Button, cn, Toggle } from "../ui";
import { ModelPanel } from "./ModelPanel";
import { fieldClass, Panel } from "./parts";
import {
  messageOf,
  shortPath,
  wbPost,
  type Notice,
  type PublishPlatformSpec,
  type WorkbenchConfig,
  type WorkbenchStatus,
} from "./workbenchApi";

export function SettingsPage({
  status,
  platforms,
  onRefresh,
  onNotice,
}: {
  status: WorkbenchStatus;
  platforms: PublishPlatformSpec[];
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}) {
  const { config } = status;
  const [newDir, setNewDir] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      await onRefresh();
      return true;
    } catch (err) {
      onNotice(messageOf(err), "error");
      return false;
    }
  };
  const save = (patch: Partial<WorkbenchConfig>) => run(() => wbPost("/config", patch));
  const setPlatform = (spec: PublishPlatformSpec, on: boolean) => {
    const next = platforms
      .map((p) => p.id)
      .filter((id) => (id === spec.id ? on : config.platforms.includes(id)));
    if (next.length === 0) onNotice("至少保留一个平台", "info");
    else void save({ platforms: next });
  };
  const files: Array<[string, string, string]> = [
    ["剪辑规范", "自己做视频的固定要求，写文稿和剪辑之前先看", "工作台数据/剪辑规范.md"],
    ["错别字词典", "检查字幕时用来找错别字，可以自己补充", "工作台数据/错别字词典.csv"],
  ];

  return (
    <>
      <Panel title="文件夹" icon={GearSix} className="flex-1">
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          <Group title="视频文件夹" note="每条视频一个子文件夹，工作台按里面的文件显示进度">
            <PathRow
              path={shortPath(status.workspaceRoot)}
              onOpen={() => void run(() => wbPost("/open-folder", { rel: "" }))}
            />
          </Group>
          <Group title="其他素材文件夹" note="放在别处的素材，加进来以后也能在素材库里搜索">
            {config.extraAssetDirs.map((dir) => (
              <div key={dir} className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate text-step-12 text-text-0">
                  {shortPath(dir)}
                </code>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void save({ extraAssetDirs: config.extraAssetDirs.filter((d) => d !== dir) })
                  }
                >
                  移除
                </Button>
              </div>
            ))}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void save({ extraAssetDirs: [...config.extraAssetDirs, newDir] }).then(
                  (ok) => ok && setNewDir(""),
                );
              }}
            >
              <input
                aria-label="素材文件夹的位置"
                placeholder="粘贴文件夹的位置"
                value={newDir}
                onChange={(e) => setNewDir(e.target.value)}
                className={cn(fieldClass, "h-ctl")}
              />
              <Button type="submit" variant="secondary" disabled={!newDir.trim()}>
                添加
              </Button>
            </form>
          </Group>
          <Group title="自己的规范">
            {files.map(([name, note, rel]) => (
              <div key={rel} className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-step-12 font-medium text-text-0">{name}</div>
                  <div className="text-step-11 text-text-muted">{note}</div>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => void run(() => wbPost("/open-folder", { rel }))}
                >
                  打开
                </Button>
              </div>
            ))}
          </Group>
          {!status.ffmpeg && (
            <p className="rounded-lg border border-container/40 bg-container/10 px-3.5 py-3 text-step-12 text-warning-ink">
              没有找到 FFmpeg，缩略图和成片检查暂时不能用。让 WorkBuddy 安装
              FFmpeg，再重新打开工作台。
            </p>
          )}
        </div>
      </Panel>
      <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto w-[312px] shrink-0 min-[1360px]:w-[348px]">
        <Panel title="发布平台" icon={PaperPlaneTilt} className="shrink-0">
          <ul>
            {platforms.map((p) => (
              <li key={p.id} className="flex items-center gap-3 border-b border-border px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-step-13 font-medium text-text-0">{p.name}</div>
                  <div className="text-step-11 text-text-muted">
                    标题最多 {p.titleLimit} 个字，封面 {p.covers.join("、")}
                  </div>
                </div>
                <Toggle
                  label={p.name}
                  checked={config.platforms.includes(p.id)}
                  onCommit={(on) => setPlatform(p, on)}
                />
              </li>
            ))}
          </ul>
        </Panel>
        <ModelPanel model={status.model} onRefresh={onRefresh} onNotice={onNotice} />
      </div>
    </>
  );
}

function Group({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="max-w-[620px] space-y-2.5">
      <div>
        <h3 className="text-step-13 font-semibold text-text-0">{title}</h3>
        {note && <p className="mt-0.5 text-step-12 text-text-muted">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function PathRow({ path, onOpen }: { path: string; onOpen: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-bg-0 px-2.5 py-1.5 text-step-12 text-text-0">
        {path}
      </code>
      <Button variant="secondary" icon={<FolderOpen size={14} aria-hidden />} onClick={onOpen}>
        打开
      </Button>
    </div>
  );
}
