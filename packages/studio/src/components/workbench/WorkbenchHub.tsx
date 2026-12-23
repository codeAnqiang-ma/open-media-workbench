import {
  ChartLine,
  FolderOpen,
  GearSix,
  ImageSquare,
  PaperPlaneTilt,
  ShieldCheck,
  MagicWand,
  SquaresFour,
  Stack,
  type Icon,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "../ui";
import { AssetsPage } from "./AssetsPage";
import { CheckPage } from "./CheckPage";
import { CoverPage } from "./CoverPage";
import { EffectsPage } from "./EffectsPage";
import { Panel } from "./parts";
import { PublishPage } from "./PublishPage";
import { ReviewPage } from "./ReviewPage";
import { SettingsPage } from "./SettingsPage";
import { VideosPage } from "./VideosPage";
import {
  messageOf,
  wbGet,
  type Notice,
  type PublishPlatformSpec,
  type VideoProject,
  type VideoStepId,
  type WorkbenchStatus,
} from "./workbenchApi";

export type WorkbenchPage =
  | "videos"
  | "assets"
  | "effects"
  | "check"
  | "cover"
  | "publish"
  | "review"
  | "settings";

const NAV: ReadonlyArray<{ id: WorkbenchPage; name: string; icon: Icon; step?: VideoStepId }> = [
  { id: "videos", name: "全部视频", icon: SquaresFour },
  { id: "assets", name: "素材库", icon: Stack },
  { id: "effects", name: "特效库", icon: MagicWand },
  { id: "check", name: "成片检查", icon: ShieldCheck, step: "check" },
  { id: "cover", name: "封面", icon: ImageSquare },
  { id: "publish", name: "发布", icon: PaperPlaneTilt, step: "publish" },
  { id: "review", name: "数据复盘", icon: ChartLine },
];

/** WorkBuddy changes the files directly, so the page looks again on its own. */
const REFRESH_MS = 4000;

export function WorkbenchHub({ onNotice }: { onNotice: Notice }) {
  const [page, setPage] = useState<WorkbenchPage>("videos");
  const [status, setStatus] = useState<WorkbenchStatus | null>(null);
  const [allPlatforms, setAllPlatforms] = useState<PublishPlatformSpec[]>([]);
  const [videos, setVideos] = useState<VideoProject[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const lastList = useRef("");

  const refresh = useCallback(async () => {
    try {
      const [head, list] = await Promise.all([
        wbGet<{ status: WorkbenchStatus; platforms: PublishPlatformSpec[] }>("/status"),
        wbGet<{ videos: VideoProject[]; problems: string[] }>("/videos"),
      ]);
      setFailure(null);
      const seen = JSON.stringify([head, list]);
      if (seen === lastList.current) return;
      lastList.current = seen;
      setStatus(head.status);
      setAllPlatforms(head.platforms);
      setVideos(list.videos);
      setProblems(list.problems);
    } catch (err) {
      setFailure(messageOf(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  if (!status || !videos) {
    return (
      <div className="flex flex-1 items-center justify-center bg-bg-0 text-step-12 text-text-muted">
        {failure ?? "正在读取视频"}
      </div>
    );
  }

  const selected = videos.find((v) => v.id === selectedId) ?? videos[0] ?? null;
  const platforms = allPlatforms.filter((p) => status.config.platforms.includes(p.id));
  const waiting = (step?: VideoStepId) =>
    step
      ? videos.filter((v) => v.steps.some((s) => s.id === step && s.state === "attention")).length
      : 0;
  const shared = { videos, selected, onSelect: setSelectedId, onRefresh: refresh, onNotice };

  return (
    <div className="flex min-h-0 flex-1 gap-1.5 overflow-hidden bg-bg-0 p-1.5">
      <nav aria-label="工作台" className="flex w-[150px] shrink-0 flex-col gap-0.5 py-1">
        {NAV.map((item) => (
          <NavItem
            key={item.id}
            name={item.name}
            icon={item.icon}
            active={page === item.id}
            badge={waiting(item.step)}
            onClick={() => setPage(item.id)}
          />
        ))}
        <div className="mt-auto space-y-0.5">
          <NavItem
            name="设置"
            icon={GearSix}
            active={page === "settings"}
            badge={0}
            onClick={() => setPage("settings")}
          />
          <p
            className="flex items-center gap-1.5 truncate px-2.5 pt-1.5 text-step-11 text-text-muted"
            title={status.workspaceName}
          >
            <FolderOpen size={13} aria-hidden className="shrink-0" />
            <span className="truncate">{status.workspaceName}</span>
          </p>
        </div>
      </nav>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        {(problems.length > 0 || failure) && (
          <Panel title="需要处理" className="shrink-0">
            <p className="px-3 py-2 text-step-12 text-warning-ink">
              {failure ? `和工作台断开了：${failure}` : problems.join("；")}
            </p>
          </Panel>
        )}
        <main className="flex min-h-0 flex-1 gap-1.5">
          {page === "videos" && <VideosPage {...shared} onNavigate={setPage} />}
          {page === "assets" && (
            <AssetsPage
              workspaceName={status.workspaceName}
              hasModel={status.model.configured}
              onNotice={onNotice}
            />
          )}
          {page === "effects" && (
            <EffectsPage videos={videos} selected={selected} onNotice={onNotice} />
          )}
          {page === "check" && <CheckPage {...shared} />}
          {page === "cover" && <CoverPage {...shared} platforms={platforms} />}
          {page === "publish" && (
            <PublishPage {...shared} platforms={platforms} hasModel={status.model.configured} />
          )}
          {page === "review" && <ReviewPage {...shared} />}
          {page === "settings" && (
            <SettingsPage
              status={status}
              platforms={allPlatforms}
              onRefresh={refresh}
              onNotice={onNotice}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function NavItem({
  name,
  icon: ItemIcon,
  active,
  badge,
  onClick,
}: {
  name: string;
  icon: Icon;
  active: boolean;
  badge: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex h-[34px] w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-step-13 transition-colors duration-hover",
        active
          ? "bg-on font-semibold text-accent-ink"
          : "font-medium text-text-2 hover:bg-hover hover:text-text-0",
      )}
    >
      <ItemIcon size={16} weight={active ? "fill" : "regular"} aria-hidden />
      {name}
      {badge > 0 && (
        <span className="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-container/20 px-1 font-mono text-step-10 font-semibold tabular-nums text-warning-ink">
          {badge}
        </span>
      )}
    </button>
  );
}
