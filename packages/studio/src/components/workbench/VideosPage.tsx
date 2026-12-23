import {
  ArrowSquareOut,
  FilmSlate,
  FolderOpen,
  MonitorPlay,
  Plus,
  SquaresFour,
} from "@phosphor-icons/react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { Button, cn, Select } from "../ui";
import { useDialogBehavior } from "../ui/useDialogBehavior";
import {
  EmptyState,
  fieldClass,
  FileButton,
  Panel,
  PromptCard,
  STEP_NAMES,
  StepIcon,
  Thumb,
} from "./parts";
import { editPrompt, materialPrompt, scriptPrompt, VIDEO_TYPES } from "./prompts";
import {
  fileUrl,
  messageOf,
  uploadToVideo,
  wbPost,
  type Notice,
  type UploadSlot,
  type VideoProject,
  type VideoStep,
  type VideoStepId,
} from "./workbenchApi";
import type { WorkbenchPage } from "./WorkbenchHub";

const FILTERS = ["全部", "制作中", "等待发布", "已发布"] as const;
type Filter = (typeof FILTERS)[number];

function filterOf(v: VideoProject): Exclude<Filter, "全部"> {
  if (v.steps.some((s) => s.id === "publish" && s.state === "done")) return "已发布";
  return v.cuts.length > 0 ? "等待发布" : "制作中";
}

const COLUMNS =
  "grid grid-cols-[minmax(150px,1fr)_repeat(7,36px)_minmax(104px,180px)] min-[1360px]:grid-cols-[minmax(230px,1fr)_repeat(7,46px)_minmax(150px,190px)] items-center";

interface VideosPageProps {
  videos: VideoProject[];
  selected: VideoProject | null;
  onSelect: (id: string) => void;
  onNavigate: (page: WorkbenchPage) => void;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}

export function VideosPage(props: VideosPageProps) {
  const { videos, selected, onSelect, onRefresh, onNotice } = props;
  const [filter, setFilter] = useState<Filter>("全部");
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const shown = useMemo(
    () =>
      videos.filter(
        (v) =>
          (filter === "全部" || filterOf(v) === filter) &&
          v.title.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [filter, query, videos],
  );
  const countOf = (f: Filter) =>
    f === "全部" ? videos.length : videos.filter((v) => filterOf(v) === f).length;

  return (
    <>
      <Panel
        title="全部视频"
        icon={SquaresFour}
        className="flex-1"
        actions={
          <Button
            variant="primary"
            size="md"
            icon={<Plus size={13} weight="bold" aria-hidden />}
            onClick={() => setCreating(true)}
          >
            新建视频
          </Button>
        }
      >
        <div className="flex shrink-0 items-center gap-1 border-b border-border px-3 py-2">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
              className={cn(
                "h-ctl shrink-0 cursor-pointer whitespace-nowrap rounded-md px-2.5 text-step-12 transition-colors duration-hover",
                filter === f
                  ? "bg-on font-semibold text-accent-ink"
                  : "font-medium text-text-2 hover:bg-hover hover:text-text-0",
              )}
            >
              {f}
              <span className="ml-1.5 font-mono text-step-11 tabular-nums opacity-70">
                {countOf(f)}
              </span>
            </button>
          ))}
          <input
            type="search"
            aria-label="搜索视频"
            placeholder="搜索视频"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={cn(fieldClass, "ml-auto h-ctl w-[180px] min-w-0 shrink")}
          />
        </div>

        {videos.length === 0 ? (
          <EmptyState
            icon={FilmSlate}
            title="还没有视频"
            action={
              <Button variant="primary" onClick={() => setCreating(true)}>
                新建视频
              </Button>
            }
          >
            新建一条视频，工作台会建好它的文件夹。已经做过的视频，把整个文件夹放进来就会出现在这里。
          </EmptyState>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            <div className="min-w-[534px]">
              <div
                className={cn(
                  COLUMNS,
                  "sticky top-0 z-10 h-8 border-b border-border bg-surface px-3 text-step-11 font-medium text-text-muted",
                )}
              >
                <span>视频</span>
                {Object.values(STEP_NAMES).map((name) => (
                  <span key={name} className="text-center">
                    {name}
                  </span>
                ))}
                <span className="pl-4">下一步</span>
              </div>
              {shown.map((v) => (
                <VideoRow key={v.id} video={v} active={v.id === selected?.id} onSelect={onSelect} />
              ))}
              {shown.length === 0 && (
                <p className="py-12 text-center text-step-12 text-text-muted">没有符合条件的视频</p>
              )}
            </div>
          </div>
        )}
      </Panel>

      {selected && <VideoDetail key={selected.id} {...props} video={selected} />}
      {creating && (
        <NewVideoDialog
          onClose={() => setCreating(false)}
          onNotice={onNotice}
          onCreated={async (id) => {
            setCreating(false);
            setFilter("全部");
            await onRefresh();
            onSelect(id);
          }}
        />
      )}
    </>
  );
}

function VideoRow({
  video,
  active,
  onSelect,
}: {
  video: VideoProject;
  active: boolean;
  onSelect: (id: string) => void;
}) {
  const next = video.steps.find((s) => s.id === video.nextStep);
  return (
    <button
      type="button"
      aria-current={active}
      onClick={() => onSelect(video.id)}
      className={cn(
        COLUMNS,
        "h-[62px] w-full cursor-pointer border-b border-border px-3 text-left transition-colors duration-hover",
        active ? "bg-on" : "hover:bg-hover",
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <Thumb rel={video.thumbRelPath} fit="cover" className="h-12 w-[42px]" />
        <span className="min-w-0">
          <span className="block truncate text-step-13 font-medium text-text-0">{video.title}</span>
          <span className="mt-0.5 block truncate text-step-11 text-text-muted">
            {video.type || new Date(video.updatedAtMs).toLocaleDateString("zh-CN")}
          </span>
        </span>
      </span>
      {video.steps.map((s) => (
        <span key={s.id} className="flex justify-center">
          <StepIcon step={s} />
        </span>
      ))}
      <span className="min-w-0 pl-4">
        {next ? (
          <>
            <span className="block text-step-12 font-medium text-text-0">
              {STEP_NAMES[next.id]}
            </span>
            <span
              className={cn(
                "block truncate text-step-11",
                next.state === "attention" ? "text-warning-ink" : "text-text-muted",
              )}
            >
              {next.detail}
            </span>
          </>
        ) : (
          <span className="text-step-12 text-accent-ink">已全部完成</span>
        )}
      </span>
    </button>
  );
}

const PAGE_FOR_STEP: Partial<Record<VideoStepId, { page: WorkbenchPage; label: string }>> = {
  check: { page: "check", label: "打开成片检查" },
  cover: { page: "cover", label: "打开封面" },
  publish: { page: "publish", label: "打开发布" },
  review: { page: "review", label: "打开数据复盘" },
};

const PROMPT_FOR_STEP: Partial<Record<VideoStepId, (v: VideoProject) => string>> = {
  script: scriptPrompt,
  material: materialPrompt,
  edit: editPrompt,
};

const UPLOAD_FOR_STEP: Partial<
  Record<VideoStepId, { slot: UploadSlot; accept: string; label: string }>
> = {
  script: { slot: "script", accept: ".md,.txt,.docx", label: "选择文稿" },
  material: { slot: "material", accept: "video/*,image/*,audio/*", label: "选择素材" },
  edit: { slot: "cut", accept: "video/*", label: "选择成片" },
};

function VideoDetail({
  video,
  onNavigate,
  onRefresh,
  onNotice,
}: VideosPageProps & { video: VideoProject }) {
  const [openStep, setOpenStep] = useState<VideoStepId | null>(video.nextStep);
  const [busy, setBusy] = useState(false);

  const act = async (run: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await run();
      await onRefresh();
      if (done) onNotice(done, "success");
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setBusy(false);
    }
  };
  const openEditor = () =>
    act(async () => {
      const { url } = await wbPost<{ url: string }>("/videos/open-editor", { id: video.id });
      window.open(url, "_blank");
    });

  const cut = video.cuts[0];
  return (
    <Panel
      title="视频详情"
      icon={FilmSlate}
      className="w-[312px] shrink-0 min-[1360px]:w-[348px]"
      actions={
        <Button
          variant="ghost"
          size="sm"
          icon={<FolderOpen size={14} aria-hidden />}
          onClick={() => void act(() => wbPost("/open-folder", { rel: video.id }))}
        >
          打开文件夹
        </Button>
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="m-3 flex h-[216px] items-center justify-center overflow-hidden rounded-md bg-black">
          {cut ? (
            <video
              key={cut.relPath + cut.mtimeMs}
              src={fileUrl(cut.relPath)}
              controls
              preload="metadata"
              className="h-full w-full object-contain"
            />
          ) : (
            <Thumb rel={video.thumbRelPath} className="h-full w-full" />
          )}
        </div>
        <div className="space-y-2.5 px-3 pb-3">
          <h3 className="text-step-15 font-semibold leading-snug text-text-0">{video.title}</h3>
          <div className="flex items-center gap-2">
            <Select
              label="视频类型"
              value={video.type}
              options={[
                { label: "选择视频类型", value: "" },
                ...VIDEO_TYPES.map((t) => ({ label: t.name, value: t.name })),
              ]}
              onCommit={(type) => void act(() => wbPost("/videos/info", { id: video.id, type }))}
              className="flex-1"
            />
            {video.editorRelPath && (
              <Button
                variant="secondary"
                loading={busy}
                icon={<MonitorPlay size={14} aria-hidden />}
                onClick={() => void openEditor()}
              >
                打开剪辑工程
              </Button>
            )}
          </div>
        </div>
        <ol className="border-t border-border">
          {video.steps.map((s) => (
            <StepRow
              key={s.id}
              step={s}
              open={openStep === s.id}
              isNext={video.nextStep === s.id}
              onToggle={() => setOpenStep(openStep === s.id ? null : s.id)}
            >
              <StepAction
                step={s}
                video={video}
                busy={busy}
                onNavigate={onNavigate}
                onNotice={onNotice}
                onUpload={(slot, files) =>
                  act(() => uploadToVideo(video.id, slot, files), `已放进这条视频的文件夹`)
                }
              />
            </StepRow>
          ))}
        </ol>
      </div>
    </Panel>
  );
}

function StepRow({
  step,
  open,
  isNext,
  onToggle,
  children,
}: {
  step: VideoStep;
  open: boolean;
  isNext: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <li className="border-b border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex h-10 w-full cursor-pointer items-center gap-2.5 px-3 text-left transition-colors duration-hover hover:bg-hover"
      >
        <StepIcon step={step} />
        <span className="text-step-12 font-semibold text-text-0">{STEP_NAMES[step.id]}</span>
        <span className="min-w-0 flex-1 truncate text-right text-step-11 text-text-muted">
          {step.state === "skipped" ? "这条视频没有这一步" : step.detail}
        </span>
        {isNext && (
          <span className="shrink-0 rounded-sm bg-on px-1.5 py-0.5 text-step-10 font-semibold text-accent-ink">
            下一步
          </span>
        )}
      </button>
      {open && <div className="space-y-2.5 px-3 pb-3">{children}</div>}
    </li>
  );
}

function StepAction({
  step,
  video,
  busy,
  onNavigate,
  onNotice,
  onUpload,
}: {
  step: VideoStep;
  video: VideoProject;
  busy: boolean;
  onNavigate: (page: WorkbenchPage) => void;
  onNotice: Notice;
  onUpload: (slot: UploadSlot, files: File[]) => void;
}) {
  const link = PAGE_FOR_STEP[step.id];
  if (link) {
    return (
      <Button
        variant="secondary"
        size="md"
        icon={<ArrowSquareOut size={14} aria-hidden />}
        onClick={() => onNavigate(link.page)}
      >
        {link.label}
      </Button>
    );
  }
  const prompt = PROMPT_FOR_STEP[step.id];
  const upload = UPLOAD_FOR_STEP[step.id];
  return (
    <>
      {prompt && <PromptCard text={prompt(video)} onNotice={onNotice} />}
      {upload && (
        <div className="flex items-center gap-2 text-step-11 text-text-muted">
          <FileButton
            accept={upload.accept}
            multiple
            disabled={busy}
            onPick={(files) => onUpload(upload.slot, files)}
          >
            {upload.label}
          </FileButton>
          已经有文件时，从这里放进来
        </div>
      )}
    </>
  );
}

function NewVideoDialog({
  onClose,
  onCreated,
  onNotice,
}: {
  onClose: () => void;
  onCreated: (id: string) => Promise<void>;
  onNotice: Notice;
}) {
  const [title, setTitle] = useState("");
  const [type, setType] = useState("");
  const [saving, setSaving] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  useDialogBehavior({ open: true, onClose, containerRef: box });

  const create = async () => {
    setSaving(true);
    try {
      const { id } = await wbPost<{ id: string }>("/videos", { title, type });
      await onCreated(id);
    } catch (err) {
      onNotice(messageOf(err), "error");
      setSaving(false);
    }
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label="新建视频"
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
        className="w-[400px] space-y-4 rounded-[10px] border border-border-strong bg-raised p-5 shadow-2xl"
      >
        <h2 className="text-step-15 font-semibold text-text-0">新建视频</h2>
        <label className="block space-y-1.5 text-step-12 font-medium text-text-2">
          <span className="block">名称</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：西瓜冰镇以后为什么更甜"
            className={cn(fieldClass, "h-ctl-lg")}
          />
        </label>
        <div className="space-y-1.5 text-step-12 font-medium text-text-2">
          <span className="block">类型</span>
          <Select
            label="视频类型"
            value={type}
            options={[
              { label: "以后再选", value: "" },
              ...VIDEO_TYPES.map((t) => ({ label: t.name, value: t.name })),
            ]}
            onCommit={setType}
            className="h-ctl-lg w-full"
          />
          <p className="text-step-11 font-normal text-text-muted">
            {type
              ? `剪辑时使用“${VIDEO_TYPES.find((t) => t.name === type)?.skill}”`
              : "选好类型以后，剪辑要求里会带上对应的 Skill"}
          </p>
        </div>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            取消
          </Button>
          <Button type="submit" variant="primary" loading={saving} disabled={!title.trim()}>
            新建
          </Button>
        </div>
      </form>
    </div>
  );
}
