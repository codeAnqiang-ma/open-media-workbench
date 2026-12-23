import { Heart, ImageSquare, Play, SquaresFour } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import { cn } from "../ui";
import { CoverPicture, FileButton, Panel, PromptCard, Thumb, VideoList } from "./parts";
import { coverPrompt } from "./prompts";
import {
  formatDuration,
  messageOf,
  uploadToVideo,
  type CoverRatio,
  type Notice,
  type PublishPlatformSpec,
  type VideoCover,
  type VideoProject,
} from "./workbenchApi";

interface CoverPageProps {
  videos: VideoProject[];
  selected: VideoProject | null;
  platforms: PublishPlatformSpec[];
  onSelect: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}

export function CoverPage(props: CoverPageProps) {
  const { videos, selected, platforms, onSelect, onRefresh, onNotice } = props;
  const [uploading, setUploading] = useState(false);
  const video = selected ?? videos[0] ?? null;
  const needed = Array.from(new Set(platforms.flatMap((p) => p.covers)));
  const missing = needed.filter((r) => !video?.covers.some((c) => c.ratio === r));

  const add = async (files: File[]) => {
    if (!video) return;
    setUploading(true);
    try {
      // The name is what marks an image in the output folder as a cover.
      const named = files.map((f) =>
        /封面|cover/i.test(f.name) ? f : new File([f], `视频封面_${f.name}`, { type: f.type }),
      );
      await uploadToVideo(video.id, "cover", named);
      await onRefresh();
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <VideoList
        videos={videos}
        selectedId={video?.id ?? null}
        onSelect={onSelect}
        empty="还没有视频"
        describe={(v) => {
          const step = v.steps.find((s) => s.id === "cover")!;
          return { text: step.detail, tone: step.state === "done" ? "accent" : "muted" };
        }}
      />
      <Panel title="平台预览" icon={SquaresFour} className="flex-1">
        {video && (
          <div className="min-h-0 flex-1 overflow-y-auto p-6">
            <div className="mx-auto flex max-w-[900px] flex-wrap items-start justify-center gap-x-10 gap-y-9">
              {platforms.map((p) => (
                <PlatformPreview key={p.id} spec={p} video={video} />
              ))}
            </div>
          </div>
        )}
      </Panel>
      <Panel
        title="封面文件"
        icon={ImageSquare}
        className="w-[312px] shrink-0 min-[1360px]:w-[348px]"
        actions={
          <FileButton
            accept="image/png,image/jpeg,image/webp"
            multiple
            disabled={uploading}
            onPick={(files) => void add(files)}
          >
            选择图片
          </FileButton>
        }
      >
        {video && (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <ul className="space-y-1.5">
              {needed.map((ratio) => (
                <CoverRow
                  key={ratio}
                  ratio={ratio}
                  cover={video.covers.find((c) => c.ratio === ratio)}
                  usedBy={platforms.filter((p) => p.covers.includes(ratio)).map((p) => p.name)}
                />
              ))}
            </ul>
            <PromptCard
              label={missing.length > 0 ? "让 WorkBuddy 做封面" : "重新做一版"}
              text={coverPrompt(video, missing)}
              onNotice={onNotice}
            />
          </div>
        )}
      </Panel>
    </>
  );
}

function CoverRow({
  ratio,
  cover,
  usedBy,
}: {
  ratio: CoverRatio;
  cover?: VideoCover;
  usedBy: string[];
}) {
  return (
    <li className="flex items-center gap-3 rounded-lg border border-border-strong p-2">
      <Thumb rel={cover?.relPath ?? null} version={cover?.mtimeMs} className="h-14 w-14" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-step-13 font-semibold text-text-0">{ratio}</span>
          <span className="text-step-11 text-text-muted">{usedBy.join("、")}</span>
        </div>
        <div
          className={cn("mt-0.5 truncate text-step-11", cover ? "text-text-2" : "text-warning-ink")}
          title={cover?.name}
        >
          {cover ? `${cover.width}×${cover.height}，${cover.name}` : "还没有这个比例的封面"}
        </div>
      </div>
    </li>
  );
}

function PlatformPreview({ spec, video }: { spec: PublishPlatformSpec; video: VideoProject }) {
  const entry = video.publish.find((p) => p.platform === spec.id);
  const title = entry?.title || video.title;
  const portrait = <CoverPicture video={video} ratio="3:4" />;
  if (spec.id === "douyin") {
    return (
      <>
        <Preview name="抖音主页" width="w-[312px]">
          <div className="grid grid-cols-3 gap-[2px] overflow-hidden rounded-md">
            {[0, 1, 2, 3, 4, 5].map((i) =>
              i === 1 ? (
                <div key={i} className="relative">
                  {portrait}
                  {video.covers.some((c) => c.ratio === "3:4") && (
                    <span className="absolute bottom-1 left-1.5 flex items-center gap-0.5 text-step-10 font-medium text-white drop-shadow">
                      <Play size={10} aria-hidden /> 0
                    </span>
                  )}
                </div>
              ) : (
                <div key={i} className="aspect-[3/4] bg-bg-0" />
              ),
            )}
          </div>
        </Preview>
        <Preview name="抖音横版封面" width="w-[312px]">
          <div className="overflow-hidden rounded-md">
            <CoverPicture video={video} ratio="4:3" />
          </div>
        </Preview>
      </>
    );
  }
  if (spec.id === "xiaohongshu" || spec.id === "wechat_channels") {
    return (
      <Preview name={spec.name} width="w-[188px]">
        <div className="overflow-hidden rounded-lg border border-border-strong bg-raised">
          {portrait}
          <div className="space-y-2 p-2.5">
            <p className="line-clamp-2 text-step-12 font-medium leading-snug text-text-0">
              {title}
            </p>
            <div className="flex items-center gap-1.5 text-step-10 text-text-muted">
              <span className="h-3.5 w-3.5 rounded-full bg-press" />
              <span className="h-1.5 w-10 rounded-full bg-press" />
              <Heart size={11} aria-hidden className="ml-auto" />
            </div>
          </div>
        </div>
      </Preview>
    );
  }
  return (
    <Preview name={spec.name} width="w-[312px]">
      <div className="relative overflow-hidden rounded-md">
        <CoverPicture video={video} ratio="16:9" />
        {video.cuts[0] && (
          <span className="absolute bottom-1.5 right-1.5 rounded-sm bg-black/75 px-1 font-mono text-step-10 text-white">
            {formatDuration(video.cuts[0].durationSec)}
          </span>
        )}
      </div>
      <p className="mt-2 line-clamp-2 text-step-12 font-medium leading-snug text-text-0">{title}</p>
    </Preview>
  );
}

function Preview({ name, width, children }: { name: string; width: string; children: ReactNode }) {
  return (
    <figure className={cn("shrink-0", width)}>
      <figcaption className="mb-2 text-step-12 font-semibold text-text-0">{name}</figcaption>
      {children}
    </figure>
  );
}
