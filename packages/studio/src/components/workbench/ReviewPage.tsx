import { ChartLine, MonitorPlay, Notebook } from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { Button, cn } from "../ui";
import { EmptyState, fieldClass, FileButton, Panel, PromptCard, Thumb } from "./parts";
import { momentPrompt } from "./prompts";
import {
  importDataTable,
  messageOf,
  wbGet,
  wbPost,
  type Notice,
  type RetentionMoment,
  type RetentionSummary,
  type VideoProject,
} from "./workbenchApi";

interface ReviewPageProps {
  videos: VideoProject[];
  selected: VideoProject | null;
  onSelect: (id: string) => void;
  onRefresh: () => Promise<void>;
  onNotice: Notice;
}

type Row = RetentionSummary["rows"][number];

export function ReviewPage({ videos, selected, onSelect, onRefresh, onNotice }: ReviewPageProps) {
  const [summary, setSummary] = useState<RetentionSummary | null>(null);
  const [lessons, setLessons] = useState<string[]>([]);
  const [importing, setImporting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await wbGet<{ summary: RetentionSummary; lessons: string[] }>("/retention");
      setSummary(res.summary);
      setLessons(res.lessons);
    } catch (err) {
      onNotice(messageOf(err), "error");
    }
  }, [onNotice]);
  useEffect(() => void load(), [load]);

  const importTable = async (file: File) => {
    setImporting(true);
    try {
      const { imported } = await importDataTable(file);
      await Promise.all([load(), onRefresh()]);
      onNotice(imported > 0 ? `新增 ${imported} 条作品数据` : "数据已更新", "success");
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setImporting(false);
    }
  };

  const videoOf = (row: Row) => videos.find((v) => v.data?.id === row.id) ?? null;
  const current = selected && selected.cuts.length > 0 ? selected : null;
  const picker = (
    <FileButton accept=".xlsx,.csv" disabled={importing} onPick={(f) => void importTable(f[0]!)}>
      导入抖音数据
    </FileButton>
  );
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <Panel title="作品数据" icon={ChartLine} className="flex-1" actions={picker}>
          {summary && summary.totalRows > 0 ? (
            <DataTable
              summary={summary}
              videoOf={videoOf}
              selectedId={current?.id ?? null}
              onSelect={onSelect}
            />
          ) : (
            <EmptyState icon={ChartLine} title="还没有作品数据">
              在抖音创作者中心的作品列表里导出表格，再从右上角导入。
            </EmptyState>
          )}
        </Panel>
        {current && <MomentPanel key={current.id} video={current} onNotice={onNotice} />}
      </div>
      <LessonsPanel
        lessons={lessons}
        video={current}
        onNotice={onNotice}
        onSaved={(next) => setLessons(next)}
      />
    </>
  );
}

const RATES: ReadonlyArray<{
  name: string;
  value: (r: Row) => number;
  status: (r: Row) => Row["completionStatus"];
}> = [
  { name: "2 秒跳出率", value: (r) => r.bounce2sPct, status: (r) => r.bounce2sStatus },
  { name: "5 秒完播率", value: (r) => r.completion5sPct, status: (r) => r.completion5sStatus },
  { name: "完播率", value: (r) => r.completionRatePct, status: (r) => r.completionStatus },
];

function DataTable({
  summary,
  videoOf,
  selectedId,
  onSelect,
}: {
  summary: RetentionSummary;
  videoOf: (row: Row) => VideoProject | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const { videoStats } = summary;
  const medians = [
    videoStats.medianBounce2sPct,
    videoStats.medianCompletion5sPct,
    videoStats.medianCompletionPct,
  ];
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <table className="w-full min-w-[620px] border-collapse text-left text-step-12">
        <thead className="sticky top-0 bg-surface text-step-11 text-text-muted">
          <tr className="border-b border-border">
            <th className="px-3 py-2 font-medium">作品</th>
            <th className="px-3 py-2 text-right font-medium">播放</th>
            {RATES.map((r) => (
              <th key={r.name} className="px-3 py-2 text-right font-medium">
                {r.name}
              </th>
            ))}
            <th className="px-3 py-2 text-right font-medium">平均观看</th>
          </tr>
          <tr className="border-b border-border bg-bg-0 font-mono tabular-nums text-text-2">
            <td className="px-3 py-1.5 font-sans">自己视频的中间水平</td>
            <td className="px-3 py-1.5 text-right">
              {videoStats.medianViews.toLocaleString("en-US")}
            </td>
            {medians.map((m, i) => (
              <td key={RATES[i]!.name} className="px-3 py-1.5 text-right">
                {m.toFixed(1)}%
              </td>
            ))}
            <td />
          </tr>
        </thead>
        <tbody>
          {summary.rows.map((row) => {
            const video = videoOf(row);
            return (
              <tr
                key={row.id}
                onClick={() => video && onSelect(video.id)}
                className={cn(
                  "border-b border-border transition-colors duration-hover",
                  video && "cursor-pointer hover:bg-hover",
                  video && video.id === selectedId && "bg-on",
                )}
              >
                <td className="max-w-[320px] px-3 py-2">
                  <span className="block truncate font-medium text-text-0">{row.title}</span>
                  <span className="text-step-11 text-text-muted">
                    {row.publishTime.slice(0, 10)}
                    {!video && "，没有对应的视频文件夹"}
                  </span>
                </td>
                <td className="px-3 py-2 text-right font-mono tabular-nums text-text-0">
                  {row.views.toLocaleString("en-US")}
                </td>
                {RATES.map((r) => (
                  <td
                    key={r.name}
                    className={cn(
                      "px-3 py-2 text-right font-mono tabular-nums",
                      r.status(row) === "warn" ? "text-warning-ink" : "text-text-0",
                    )}
                  >
                    {r.value(row).toFixed(1)}%
                  </td>
                ))}
                <td className="px-3 py-2 text-right font-mono tabular-nums text-text-0">
                  {row.avgWatchSec.toFixed(1)} 秒
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function MomentPanel({ video, onNotice }: { video: VideoProject; onNotice: Notice }) {
  const [sec, setSec] = useState("3");
  const [moment, setMoment] = useState<RetentionMoment | null>(null);
  const [loading, setLoading] = useState(false);
  const cut = video.cuts[0]!;

  const show = async () => {
    setLoading(true);
    try {
      const res = await wbPost<{ moment: RetentionMoment }>("/retention/moment", {
        video: cut.relPath,
        srt: video.subtitles[0]?.relPath,
        sec: Number(sec),
      });
      setMoment(res.moment);
    } catch (err) {
      onNotice(messageOf(err), "error");
    } finally {
      setLoading(false);
    }
  };
  return (
    <Panel
      title={`《${video.title}》的画面`}
      icon={MonitorPlay}
      className="h-[330px] shrink-0"
      actions={
        <form
          className="flex items-center gap-1.5 text-step-12 text-text-2"
          onSubmit={(e) => {
            e.preventDefault();
            void show();
          }}
        >
          第
          <input
            type="number"
            aria-label="第几秒"
            min={0}
            max={cut.durationSec}
            step={0.1}
            value={sec}
            onChange={(e) => setSec(e.target.value)}
            className={cn(fieldClass, "h-ctl w-16 text-right font-mono")}
          />
          秒
          <Button type="submit" variant="secondary" loading={loading}>
            查看画面
          </Button>
        </form>
      }
    >
      {moment ? (
        <div className="flex min-h-0 flex-1 gap-4 p-3">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <ul className="flex min-h-0 flex-1 gap-2">
              {moment.frames.map((f) => (
                <li key={f.sec} className="flex min-w-0 flex-1 flex-col gap-1">
                  <Thumb
                    rel={f.relPath}
                    className={cn(
                      "min-h-0 w-full flex-1",
                      Math.abs(f.sec - moment.sec) < 0.06 &&
                        "outline-solid outline-2 outline-offset-1 outline-accent",
                    )}
                  />
                  <span className="text-center font-mono text-step-11 tabular-nums text-text-muted">
                    {f.sec.toFixed(1)} 秒
                  </span>
                </li>
              ))}
            </ul>
            <p className="truncate text-step-12 text-text-0">
              {moment.subtitle ?? "没有字幕文件，看不到这一秒说的话"}
            </p>
          </div>
          <div className="w-[300px] shrink-0 overflow-y-auto">
            <PromptCard
              label="让 WorkBuddy 分析"
              text={momentPrompt(
                video,
                moment.sec,
                moment.subtitle,
                moment.frames.map((f) => f.relPath),
              )}
              onNotice={onNotice}
            />
          </div>
        </div>
      ) : (
        <EmptyState icon={MonitorPlay} title="看看观众在哪一秒离开">
          在抖音创作者中心打开这条作品的观看曲线，找到下降最明显的那一秒，填到右上角。
        </EmptyState>
      )}
    </Panel>
  );
}

function LessonsPanel({
  lessons,
  video,
  onNotice,
  onSaved,
}: {
  lessons: string[];
  video: VideoProject | null;
  onNotice: Notice;
  onSaved: (lessons: string[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const save = async () => {
    try {
      const res = await wbPost<{ added: boolean; lessons: string[] }>("/lessons", {
        entry: draft,
        title: video?.title,
      });
      onSaved(res.lessons);
      setDraft("");
      onNotice(
        res.added ? "已经记下来，写下一条文稿时会先看这些经验" : "这一条已经记过",
        "success",
      );
    } catch (err) {
      onNotice(messageOf(err), "error");
    }
  };
  return (
    <Panel title="复盘经验" icon={Notebook} className="w-[320px] shrink-0">
      <form
        className="shrink-0 space-y-2 border-b border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <textarea
          aria-label="下一条视频要改的地方"
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="下一条视频要改的地方"
          className={cn(fieldClass, "resize-none py-2 leading-relaxed")}
        />
        <Button type="submit" variant="primary" disabled={!draft.trim()} className="w-full">
          记下来
        </Button>
      </form>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        {lessons.length === 0 && (
          <li className="px-5 py-8 text-center text-step-12 leading-relaxed text-text-muted">
            记下来的经验，WorkBuddy 写下一条文稿时会先看一遍。
          </li>
        )}
        {lessons
          .slice()
          .reverse()
          .map((l) => (
            <li
              key={l}
              className="border-b border-border px-3 py-2.5 text-step-12 leading-relaxed text-text-0"
            >
              {l}
            </li>
          ))}
      </ul>
    </Panel>
  );
}
