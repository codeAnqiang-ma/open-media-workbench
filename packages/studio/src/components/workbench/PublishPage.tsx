import { ArrowSquareOut, CheckCircle, ListChecks, PaperPlaneTilt } from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, cn, Select } from "../ui";
import {
  CoverPicture,
  cutLabel,
  EmptyState,
  fieldClass,
  Panel,
  PromptCard,
  VideoList,
} from "./parts";
import { fillFormPrompt, publishCopyPrompt } from "./prompts";
import {
  messageOf,
  wbPost,
  type Notice,
  type PublishEntry,
  type PublishPlatformId,
  type PublishPlatformSpec,
  type VideoProject,
  type VideoPublishView,
} from "./workbenchApi";

interface PublishPageProps {
  videos: VideoProject[];
  selected: VideoProject | null;
  platforms: PublishPlatformSpec[];
  hasModel: boolean;
  onSelect: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}

export function PublishPage(props: PublishPageProps) {
  const { videos, selected, platforms, onSelect } = props;
  const ready = videos.filter((v) => v.cuts.length > 0);
  const video = selected && selected.cuts.length > 0 ? selected : (ready[0] ?? null);
  const [platformId, setPlatformId] = useState<PublishPlatformId>(platforms[0]?.id ?? "douyin");
  const spec = platforms.find((p) => p.id === platformId) ?? platforms[0];
  const entry = video?.publish.find((p) => p.platform === spec?.id);

  return (
    <>
      <VideoList
        videos={ready}
        selectedId={video?.id ?? null}
        onSelect={onSelect}
        empty="导出成片以后，就能在这里准备发布"
        describe={(v) => {
          const step = v.steps.find((s) => s.id === "publish")!;
          return {
            text: step.detail,
            tone:
              step.state === "attention" ? "warning" : step.state === "done" ? "accent" : "muted",
          };
        }}
      />
      {video && spec && entry ? (
        <PublishWorkspace
          key={`${video.id}/${spec.id}`}
          {...props}
          video={video}
          spec={spec}
          entry={entry}
          onPlatform={setPlatformId}
        />
      ) : (
        <Panel title="发布" icon={PaperPlaneTilt} className="flex-1">
          <EmptyState icon={PaperPlaneTilt} title="还没有可以发布的成片" />
        </Panel>
      )}
    </>
  );
}

/** A field that keeps what is being typed when the page refreshes underneath it. */
function useDraft(value: string, onCommit: (next: string) => void) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);
  return {
    draft,
    bind: {
      value: draft,
      onFocus: () => {
        editing.current = true;
      },
      onBlur: () => {
        editing.current = false;
        if (draft !== value) onCommit(draft);
      },
    },
    setDraft,
  };
}

function PublishWorkspace({
  video,
  spec,
  entry,
  platforms,
  hasModel,
  onPlatform,
  onRefresh,
  onNotice,
}: PublishPageProps & {
  video: VideoProject;
  spec: PublishPlatformSpec;
  entry: VideoPublishView;
  onPlatform: (id: PublishPlatformId) => void;
}) {
  const save = async (patch: Partial<PublishEntry>) => {
    try {
      await wbPost("/videos/info", { id: video.id, platform: spec.id, entry: patch });
      await onRefresh();
    } catch (err) {
      onNotice(messageOf(err), "error");
    }
  };
  const [writing, setWriting] = useState(false);
  const write = async () => {
    setWriting(true);
    try {
      // Rewriting is asked for by a button that says so; otherwise only empty platforms are filled.
      const replace = Boolean(entry.title && entry.description);
      await wbPost("/videos/publish-copy", { id: video.id, replace });
      await onRefresh();
      onNotice("已经写好，核对以后再发布", "success");
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setWriting(false);
    }
  };
  const title = useDraft(entry.title, (next) => void save({ title: next.trim() }));
  const description = useDraft(
    entry.description,
    (next) => void save({ description: next.trim() }),
  );
  const tags = useDraft(
    entry.tags.join(" "),
    (next) => void save({ tags: next.split(/[\s,，、#]+/).filter(Boolean) }),
  );
  const url = useDraft(entry.url, (next) => {
    const link = next.trim();
    void save(link ? { url: link, status: "published" } : { url: "" });
  });
  const titleLength = Array.from(title.draft).length;

  return (
    <>
      <Panel
        className="flex-1"
        strip={
          <div role="tablist" aria-label="发布平台" className="flex items-end gap-0.5">
            {platforms.map((p) => {
              const status = video.publish.find((e) => e.platform === p.id)?.status;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === spec.id}
                  onClick={() => onPlatform(p.id)}
                  className={cn(
                    "flex h-[30px] cursor-pointer items-center gap-1.5 rounded-t-md px-3 text-step-12 font-medium transition-colors duration-hover",
                    p.id === spec.id ? "bg-surface text-text-0" : "text-text-2 hover:text-text-0",
                  )}
                >
                  {p.name}
                  {status !== "todo" && (
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        status === "published" ? "bg-accent" : "bg-container",
                      )}
                    />
                  )}
                </button>
              );
            })}
          </div>
        }
      >
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[640px] space-y-5 p-6">
            <Field
              label="标题"
              note={`${titleLength} / ${spec.titleLimit}`}
              warn={titleLength > spec.titleLimit}
            >
              <input
                aria-label="标题"
                placeholder="还没有标题"
                {...title.bind}
                onChange={(e) => title.setDraft(e.target.value)}
                className={cn(fieldClass, "h-9 text-step-13")}
              />
            </Field>
            <Field label="简介">
              <textarea
                aria-label="简介"
                rows={5}
                placeholder="还没有简介"
                {...description.bind}
                onChange={(e) => description.setDraft(e.target.value)}
                className={cn(fieldClass, "resize-y py-2 leading-relaxed")}
              />
            </Field>
            <Field label="话题" note="用空格分开">
              <input
                aria-label="话题"
                placeholder="还没有话题"
                {...tags.bind}
                onChange={(e) => tags.setDraft(e.target.value)}
                className={cn(fieldClass, "h-9")}
              />
            </Field>
            <Field label="视频">
              <Select
                label="发布的视频"
                value={entry.resolvedVideo ?? ""}
                options={video.cuts.map((c) => ({ label: cutLabel(c), value: c.relPath }))}
                onCommit={(rel) => void save({ video: rel.slice(video.id.length + 1) })}
                className="h-9 w-full"
              />
            </Field>
            <Field label="封面">
              <div className="flex gap-3">
                {spec.covers.map((ratio) => (
                  <CoverPicture
                    key={ratio}
                    video={video}
                    ratio={ratio}
                    className="h-36 w-auto rounded-md"
                  />
                ))}
              </div>
            </Field>
            {entry.issues.length > 0 && (
              <ul className="space-y-1 rounded-lg border border-container/40 bg-container/10 px-3.5 py-3 text-step-12 leading-relaxed text-warning-ink">
                {entry.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Panel>
      <PublishSteps
        video={video}
        spec={spec}
        entry={entry}
        platforms={platforms}
        urlField={
          <input
            aria-label="作品链接"
            placeholder="粘贴作品链接"
            {...url.bind}
            onChange={(e) => url.setDraft(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            className={cn(fieldClass, "h-ctl-lg")}
          />
        }
        hasModel={hasModel}
        writing={writing}
        onWrite={() => void write()}
        onStatus={(status) => void save({ status })}
        onNotice={onNotice}
      />
    </>
  );
}

function PublishSteps({
  video,
  spec,
  entry,
  platforms,
  urlField,
  hasModel,
  writing,
  onWrite,
  onStatus,
  onNotice,
}: {
  video: VideoProject;
  spec: PublishPlatformSpec;
  entry: VideoPublishView;
  platforms: PublishPlatformSpec[];
  urlField: ReactNode;
  hasModel: boolean;
  writing: boolean;
  onWrite: () => void;
  onStatus: (status: PublishEntry["status"]) => void;
  onNotice: Notice;
}) {
  const written = Boolean(entry.title && entry.description);
  const filled = entry.status !== "todo";
  const published = entry.status === "published";
  const current = published ? 0 : filled ? 3 : written ? 2 : 1;
  return (
    <Panel title="发布步骤" icon={ListChecks} className="w-[312px] shrink-0 min-[1360px]:w-[348px]">
      <ol className="min-h-0 flex-1 overflow-y-auto">
        <Step number={1} title="写好标题、简介和话题" done={written} current={current === 1}>
          {hasModel && (
            <Button
              variant={written ? "secondary" : "primary"}
              loading={writing}
              onClick={onWrite}
              className="w-full"
            >
              {writing ? "正在写" : written ? "重新写一版" : "按文稿写好各平台的资料"}
            </Button>
          )}
          <PromptCard
            label={hasModel ? "也可以交给 WorkBuddy" : undefined}
            text={publishCopyPrompt(video, platforms)}
            hint="写好以后会显示在中间，可以直接修改。"
            onNotice={onNotice}
          />
        </Step>
        <Step number={2} title={`在${spec.name}填写发布页面`} done={filled} current={current === 2}>
          <PromptCard
            text={fillFormPrompt(video, spec, entry)}
            hint={
              entry.issues.length > 0
                ? "中间还有几处提示，处理好以后再复制。"
                : "在 WorkBuddy 的输入框里输入 @，选择“浏览器操作”，再粘贴这段要求。"
            }
            onNotice={onNotice}
          />
        </Step>
        <Step number={3} title="核对以后，自己单击“发布”" done={published} current={current === 3}>
          <p className="text-step-12 leading-relaxed text-text-2">
            回到{spec.name}的发布页面，核对视频、封面、标题和作品声明，确认没有问题再发布。
          </p>
          <div className="flex gap-2">
            <Button variant="primary" size="md" onClick={() => onStatus("published")}>
              我已经发布
            </Button>
            <Button variant="secondary" size="md" onClick={() => onStatus("todo")}>
              重新填写
            </Button>
          </div>
        </Step>
        <Step number={4} title="记录作品链接" done={Boolean(entry.url)} current={published}>
          {urlField}
          {entry.url && /^https?:\/\//.test(entry.url) && (
            <a
              href={entry.url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-step-12 font-medium text-accent-ink hover:underline"
            >
              打开作品 <ArrowSquareOut size={13} aria-hidden />
            </a>
          )}
        </Step>
      </ol>
    </Panel>
  );
}

function Step({
  number,
  title,
  done,
  current,
  children,
}: {
  number: number;
  title: string;
  done: boolean;
  current: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(current);
  useEffect(() => setOpen(current), [current]);
  return (
    <li className="border-b border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full cursor-pointer items-center gap-2.5 px-3 text-left transition-colors duration-hover hover:bg-hover"
      >
        {done ? (
          <CheckCircle
            size={20}
            weight="fill"
            className="shrink-0 text-accent-ink"
            aria-label="已完成"
          />
        ) : (
          <span
            className={cn(
              "flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-mono text-step-11 font-semibold",
              current ? "bg-accent text-on-accent" : "border border-border-strong text-text-muted",
            )}
          >
            {number}
          </span>
        )}
        <span
          className={cn(
            "text-step-12",
            current ? "font-semibold text-text-0" : "font-medium text-text-2",
          )}
        >
          {title}
        </span>
      </button>
      {open && <div className="space-y-2.5 px-3 pb-3.5 pt-0.5">{children}</div>}
    </li>
  );
}

function Field({
  label,
  note,
  warn,
  children,
}: {
  label: string;
  note?: string;
  warn?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-step-12 font-semibold text-text-0">{label}</span>
        {note && (
          <span
            className={cn(
              "text-step-11 tabular-nums",
              warn ? "font-semibold text-danger-ink" : "text-text-muted",
            )}
          >
            {note}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}
