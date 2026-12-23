import {
  CheckCircle,
  Circle,
  CircleHalf,
  Copy,
  FilmSlate,
  Minus,
  WarningCircle,
  type Icon,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, cn } from "../ui";
import {
  formatDuration,
  thumbUrl,
  type CoverRatio,
  type Notice,
  type VideoProject,
  type VideoStep,
  type VideoStepId,
  type VideoStepState,
} from "./workbenchApi";

export const STEP_NAMES: Record<VideoStepId, string> = {
  script: "文稿",
  material: "素材",
  edit: "剪辑",
  check: "检查",
  cover: "封面",
  publish: "发布",
  review: "复盘",
};

const ASPECT: Partial<Record<CoverRatio, string>> = {
  "3:4": "aspect-[3/4]",
  "4:3": "aspect-[4/3]",
  "16:9": "aspect-video",
};

export const fieldClass =
  "w-full rounded-md border border-border-input bg-input px-2.5 text-step-12 text-text-0 placeholder:text-text-5 outline-hidden transition-[border-color] ease-standard duration-focus hover:border-border-strong focus:outline-solid focus:outline-2 focus:outline-offset-1 focus:outline-accent";

/** A card with a tab-shaped title, the same panel the editor is built from. */
export function Panel({
  title,
  icon: TitleIcon,
  strip,
  actions,
  className,
  children,
}: {
  title?: string;
  icon?: Icon;
  /** Replaces the title, for a panel whose strip holds real tabs. */
  strip?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[10px] border border-border-strong bg-surface",
        className,
      )}
    >
      <header className="flex h-9 shrink-0 items-end gap-1 bg-bg-0 pl-1.5 pr-1.5">
        {strip ?? (
          <h2 className="flex h-[30px] items-center gap-1.5 rounded-t-md bg-surface px-3 text-step-12 font-medium text-text-0">
            {TitleIcon && <TitleIcon size={14} aria-hidden />}
            {title}
          </h2>
        )}
        {actions && <div className="ml-auto flex h-9 items-center gap-1.5">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

const STATE_LOOK: Record<VideoStepState, { icon: Icon; className: string; fill: boolean }> = {
  done: { icon: CheckCircle, className: "text-accent-ink", fill: true },
  doing: { icon: CircleHalf, className: "text-accent-ink", fill: true },
  attention: { icon: WarningCircle, className: "text-warning-ink", fill: true },
  todo: { icon: Circle, className: "text-text-off", fill: false },
  skipped: { icon: Minus, className: "text-text-off", fill: false },
};

const STATE_NAMES: Record<VideoStepState, string> = {
  done: "已完成",
  doing: "进行中",
  attention: "需要处理",
  todo: "未开始",
  skipped: "没有这一步",
};

export function StepIcon({ step, size = 18 }: { step: VideoStep; size?: number }) {
  const look = STATE_LOOK[step.state];
  const StateIcon = look.icon;
  return (
    <span
      title={`${STEP_NAMES[step.id]}：${step.detail}`}
      className={cn("inline-flex", look.className)}
    >
      <StateIcon
        size={size}
        weight={look.fill ? "fill" : "regular"}
        aria-label={`${STEP_NAMES[step.id]}${STATE_NAMES[step.state]}`}
      />
    </span>
  );
}

/** Shows the picture whole over a dark ground, whatever its ratio. */
export function Thumb({
  rel,
  version,
  className,
  fit = "contain",
}: {
  rel: string | null;
  version?: number;
  className?: string;
  fit?: "contain" | "cover";
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [rel, version]);
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-sm bg-black text-white/50",
        className,
      )}
    >
      {rel && !failed ? (
        <img
          src={thumbUrl(rel, version)}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className={cn("h-full w-full", fit === "cover" ? "object-cover" : "object-contain")}
        />
      ) : (
        <FilmSlate size={18} aria-hidden />
      )}
    </span>
  );
}

/** The words to hand to WorkBuddy, with the button that copies them. */
export function PromptCard({
  label = "交给 WorkBuddy",
  text,
  hint,
  onNotice,
  disabledReason,
}: {
  label?: string;
  text: string;
  hint?: ReactNode;
  onNotice: Notice;
  disabledReason?: string;
}) {
  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [text]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      onNotice("已复制，粘贴到 WorkBuddy 的输入框里", "success");
    } catch {
      onNotice("没有复制成功，可以选中文字手动复制", "error");
    }
  };
  return (
    <div className="overflow-hidden rounded-lg border border-border-strong bg-bg-0">
      <div className="flex h-9 items-center justify-between gap-2 border-b border-border pl-3 pr-1.5">
        <span className="text-step-12 font-semibold text-text-0">{label}</span>
        <Button
          variant="primary"
          size="sm"
          icon={<Copy size={13} aria-hidden />}
          disabled={Boolean(disabledReason)}
          onClick={() => void copy()}
        >
          {copied ? "已复制" : "复制"}
        </Button>
      </div>
      <p className="max-h-44 overflow-y-auto whitespace-pre-wrap break-words px-3 py-2.5 text-step-12 leading-relaxed text-text-2 select-text">
        {text}
      </p>
      {(disabledReason ?? hint) && (
        <p className="border-t border-border px-3 py-2 text-step-11 leading-relaxed text-text-muted">
          {disabledReason ?? hint}
        </p>
      )}
    </div>
  );
}

/** The column of videos beside every page that works on one of them. */
export function VideoList({
  videos,
  selectedId,
  onSelect,
  describe,
  empty,
}: {
  videos: VideoProject[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  describe: (v: VideoProject) => { text: string; tone?: "muted" | "accent" | "warning" };
  empty: string;
}) {
  return (
    <Panel title="视频" icon={FilmSlate} className="w-[196px] shrink-0 min-[1360px]:w-[232px]">
      <ul className="flex-1 overflow-y-auto">
        {videos.length === 0 && (
          <li className="px-4 py-8 text-center text-step-12 leading-relaxed text-text-muted">
            {empty}
          </li>
        )}
        {videos.map((v) => {
          const note = describe(v);
          const active = v.id === selectedId;
          return (
            <li key={v.id}>
              <button
                type="button"
                aria-current={active}
                onClick={() => onSelect(v.id)}
                className={cn(
                  "flex w-full cursor-pointer items-center gap-2.5 border-l-2 px-2.5 py-2 text-left transition-colors duration-hover",
                  active ? "border-accent bg-on" : "border-transparent hover:bg-hover",
                )}
              >
                <Thumb rel={v.thumbRelPath} fit="cover" className="h-11 w-9" />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-step-12 font-medium leading-snug text-text-0">
                    {v.title}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 block truncate text-step-11",
                      note.tone === "warning"
                        ? "text-warning-ink"
                        : note.tone === "accent"
                          ? "text-accent-ink"
                          : "text-text-muted",
                    )}
                  >
                    {note.text}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function EmptyState({
  icon: EmptyIcon,
  title,
  children,
  action,
}: {
  icon: Icon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-lg border border-border-strong text-text-2">
        <EmptyIcon size={20} aria-hidden />
      </span>
      <h3 className="text-step-14 font-semibold text-text-0">{title}</h3>
      {children && (
        <p className="max-w-[340px] text-step-12 leading-relaxed text-text-muted">{children}</p>
      )}
      {action}
    </div>
  );
}

export function FileButton({
  accept,
  multiple,
  disabled,
  children,
  onPick,
}: {
  accept: string;
  multiple?: boolean;
  disabled?: boolean;
  children: ReactNode;
  onPick: (files: File[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        size="md"
        variant="secondary"
        loading={disabled}
        onClick={() => input.current?.click()}
      >
        {children}
      </Button>
      <input
        ref={input}
        type="file"
        accept={accept}
        multiple={multiple}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length > 0) onPick(files);
        }}
      />
    </>
  );
}

export function cutLabel(cut: {
  name: string;
  width: number;
  height: number;
  durationSec: number;
}): string {
  const shape = cut.height > cut.width ? "竖屏" : cut.height === cut.width ? "方形" : "横屏";
  return `${cut.name}（${shape}，${formatDuration(cut.durationSec)}）`;
}

/** A cover at its real shape, or an outline of the shape that is still missing. */
export function CoverPicture({
  video,
  ratio,
  className,
}: {
  video: VideoProject;
  ratio: CoverRatio;
  className?: string;
}) {
  const cover = video.covers.find((c) => c.ratio === ratio);
  if (cover) {
    return (
      <Thumb
        rel={cover.relPath}
        version={cover.mtimeMs}
        fit="cover"
        className={cn("w-full rounded-none", ASPECT[ratio], className)}
      />
    );
  }
  return (
    <div
      className={cn(
        "flex w-full items-center justify-center border border-dashed border-border-strong bg-bg-0 p-2 text-center text-step-11 text-text-muted",
        ASPECT[ratio],
        className,
      )}
    >
      还缺 {ratio} 封面
    </div>
  );
}
