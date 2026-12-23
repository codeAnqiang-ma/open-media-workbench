import { ListChecks, MonitorPlay, ShieldCheck } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button, cn, Select } from "../ui";
import { CheckTimeline } from "./CheckTimeline";
import { cutLabel, EmptyState, Panel, PromptCard, VideoList } from "./parts";
import { fixPrompt } from "./prompts";
import {
  fileUrl,
  formatDuration,
  messageOf,
  wbPost,
  type AuditFinding,
  type Notice,
  type VideoProject,
} from "./workbenchApi";

interface CheckPageProps {
  videos: VideoProject[];
  selected: VideoProject | null;
  onSelect: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}

export function CheckPage({ videos, selected, onSelect, onRefresh, onNotice }: CheckPageProps) {
  const ready = videos.filter((v) => v.cuts.length > 0);
  const video = selected && selected.cuts.length > 0 ? selected : (ready[0] ?? null);
  return (
    <>
      <VideoList
        videos={ready}
        selectedId={video?.id ?? null}
        onSelect={onSelect}
        empty="导出成片以后，就能在这里检查"
        describe={(v) => {
          const step = v.steps.find((s) => s.id === "check")!;
          return {
            text: step.detail,
            tone:
              step.state === "attention" ? "warning" : step.state === "done" ? "accent" : "muted",
          };
        }}
      />
      {video ? (
        <CheckWorkspace key={video.id} video={video} onRefresh={onRefresh} onNotice={onNotice} />
      ) : (
        <Panel title="成片检查" icon={ShieldCheck} className="flex-1">
          <EmptyState icon={ShieldCheck} title="还没有可以检查的成片" />
        </Panel>
      )}
    </>
  );
}

function CheckWorkspace({
  video,
  onRefresh,
  onNotice,
}: {
  video: VideoProject;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}) {
  const [cutPath, setCutPath] = useState(video.audit?.videoRelPath ?? video.cuts[0]!.relPath);
  const [running, setRunning] = useState(false);
  const [now, setNow] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  /** Findings the person switched by hand; the rest follow their level. */
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const player = useRef<HTMLVideoElement>(null);

  const cut = video.cuts.find((c) => c.relPath === cutPath) ?? video.cuts[0]!;
  const report = video.audit?.videoRelPath === cut.relPath ? video.audit : null;
  // The subtitle file that carries the video's own name, or the only one there is.
  const stem = cut.name.replace(/\.[^.]+$/, "");
  const subtitle =
    video.subtitles.find((s) => s.name.startsWith(stem)) ??
    (video.subtitles.length === 1 ? video.subtitles[0] : undefined);

  useEffect(() => setNow(0), [cut.relPath]);

  const run = async () => {
    setRunning(true);
    try {
      await wbPost("/videos/check", { id: video.id, video: cut.relPath, srt: subtitle?.relPath });
      await onRefresh();
      onNotice("检查完成", "success");
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setRunning(false);
    }
  };
  const seek = (sec: number) => {
    if (player.current) player.current.currentTime = sec;
    setNow(sec);
  };
  const jumpTo = (f: AuditFinding) => {
    setPicked(f.id);
    if (f.startSec !== null) seek(f.startSec);
  };
  const findings = report?.findings ?? [];
  const toFix = (f: AuditFinding) => choices[f.id] ?? f.level === "red";
  const chosen = findings.filter(toFix);

  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Panel
          title="画面"
          icon={MonitorPlay}
          className="flex-1"
          actions={
            <>
              {video.cuts.length > 1 && (
                <Select
                  label="选择成片"
                  value={cut.relPath}
                  options={video.cuts.map((c) => ({ label: cutLabel(c), value: c.relPath }))}
                  onCommit={setCutPath}
                  className="w-[220px]"
                />
              )}
              <Button variant="primary" size="md" loading={running} onClick={() => void run()}>
                {running ? "正在检查" : report ? "重新检查" : "开始检查"}
              </Button>
            </>
          }
        >
          <div className="m-2.5 flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-md bg-black">
            <video
              ref={player}
              key={cut.relPath + cut.mtimeMs}
              src={fileUrl(cut.relPath)}
              controls
              preload="metadata"
              onTimeUpdate={(e) => setNow(e.currentTarget.currentTime)}
              className="h-full w-full object-contain"
            />
          </div>
        </Panel>
        <CheckTimeline
          durationSec={cut.durationSec}
          now={now}
          findings={findings}
          checked={report !== null}
          picked={picked}
          hasSubtitle={(report?.metrics.subtitleCueCount ?? 0) > 0}
          onSeek={seek}
          onPick={jumpTo}
        />
      </div>

      <Panel
        title="检查结果"
        icon={ListChecks}
        className="w-[312px] shrink-0 min-[1360px]:w-[348px]"
      >
        {!report ? (
          <EmptyState icon={ShieldCheck} title="还没有检查这条成片">
            检查黑屏、白屏、长时间不动的画面、没有声音的地方、过大的音量，以及字幕里的错别字和违禁词。只读取文件，不会改动视频。
          </EmptyState>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="grid shrink-0 grid-cols-3 border-b border-border">
              <Metric label="需要修改" value={String(report.redCount)} warn={report.redCount > 0} />
              <Metric label="建议确认" value={String(report.yellowCount)} />
              <Metric
                label="整体响度"
                value={report.metrics.integratedLufs?.toFixed(1) ?? "无"}
                unit={report.metrics.integratedLufs === null ? "" : "LUFS"}
              />
            </div>
            {video.auditStale && (
              <p className="shrink-0 border-b border-border px-3 py-2 text-step-12 text-warning-ink">
                检查以后成片又更新过，重新检查一次
              </p>
            )}
            {report.typoCheck === "failed" && (
              <p className="shrink-0 border-b border-border px-3 py-2 text-step-12 text-warning-ink">
                这次没有连上大模型，字幕里的错别字没有检查完整
              </p>
            )}
            {report.typoCheck === "off" && report.metrics.subtitleCueCount > 0 && (
              <p className="shrink-0 border-b border-border px-3 py-2 text-step-12 leading-relaxed text-text-muted">
                错别字只按词典查了一遍。在设置里填好大模型，会逐句检查。
              </p>
            )}
            <ul className="min-h-0 flex-1 overflow-y-auto">
              {findings.length === 0 && (
                <li className="px-6 py-12 text-center text-step-12 leading-relaxed text-text-muted">
                  没有发现这几类问题。内容是否准确、画面是否合适，还要自己从头看一遍。
                </li>
              )}
              {findings.map((f) => (
                <li
                  key={f.id}
                  className={cn(
                    "flex border-b border-border transition-colors duration-hover",
                    picked === f.id ? "bg-on" : "hover:bg-hover",
                  )}
                >
                  <label className="flex cursor-pointer items-start py-3 pl-3 pr-0.5">
                    <input
                      type="checkbox"
                      checked={toFix(f)}
                      aria-label={`修改这一处：${f.message}`}
                      onChange={(e) => setChoices({ ...choices, [f.id]: e.target.checked })}
                      className="h-3.5 w-3.5 cursor-pointer accent-accent"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => jumpTo(f)}
                    className="flex min-w-0 flex-1 cursor-pointer gap-2 px-2 py-2.5 text-left"
                  >
                    <span className="w-9 shrink-0 pt-px font-mono text-step-11 tabular-nums text-text-muted">
                      {f.startSec === null ? "全片" : formatDuration(f.startSec)}
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "text-step-12 font-semibold",
                          f.level === "red" ? "text-danger-ink" : "text-warning-ink",
                        )}
                      >
                        {f.category}
                      </span>
                      <span className="mt-0.5 block text-step-12 leading-relaxed text-text-0">
                        {f.message}
                      </span>
                      <span className="mt-0.5 block text-step-11 leading-relaxed text-text-muted">
                        {f.suggestion}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {chosen.length > 0 && (
              <div className="shrink-0 border-t border-border p-3">
                <PromptCard
                  label="让 WorkBuddy 修改"
                  text={fixPrompt(video, cut.relPath, chosen)}
                  hint="上面勾选的问题会写进这段要求。"
                  onNotice={onNotice}
                />
              </div>
            )}
          </div>
        )}
      </Panel>
    </>
  );
}

function Metric({
  label,
  value,
  unit,
  warn,
}: {
  label: string;
  value: string;
  unit?: string;
  warn?: boolean;
}) {
  return (
    <div className="border-r border-border px-3 py-2.5 last:border-r-0">
      <div className="text-step-11 text-text-muted">{label}</div>
      <div
        className={cn(
          "mt-0.5 font-mono text-step-17 font-semibold tabular-nums",
          warn ? "text-danger-ink" : "text-text-0",
        )}
      >
        {value}
        {unit && <span className="ml-1 text-step-10 font-normal text-text-muted">{unit}</span>}
      </div>
    </div>
  );
}
