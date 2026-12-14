import { useRef, useState } from "react";
import { Copy, Download, FileInput } from "lucide-react";
import { Button, Icon, Input } from "../ui";
import { ScrollArea } from "../ui/scroll-area";
import { Translate, useModels } from "../settings/Models";
import { refresh, type Job } from "../../store/queue";
import { notify, update } from "../../store/workspace";
import { w } from "../../locales/workspace";
import { t } from "../../locales/copy";
import { stamp } from "../../lib/transcript.mjs";
const tabs = [
  "summary",
  "chapters",
  "points",
  "resources",
  "map",
  "mark",
] as const;
type Row = { start: number | null; text: string };
export function Notes({
  job,
  raw,
  rows,
  groups,
  seek,
  playable,
}: {
  job: Job;
  raw: string;
  rows: Row[];
  groups: (Row & { title: string })[];
  seek: (s: number) => void;
  playable: boolean;
}) {
  const [tab, set] = useState<(typeof tabs)[number]>("summary");
  const input = useRef<HTMLInputElement>(null);
  const model = useModels((s) => s.active);
  const locked = ["waiting", "running"].includes(job.status);
  const result = job.result || "";
  const links = [...new Set(raw.match(/https?:\/\/[^\s<>"，。]+/g) || [])];
  const items: Row[] =
    tab === "mark"
      ? rows.filter((_, i) => job.highlights?.includes(i))
      : tab === "points"
        ? result
            .split(/\n|(?<=[。！？])/)
            .filter(Boolean)
            .map((text) => ({ text, start: null }))
        : tab === "map"
          ? groups.map((g) => ({ ...g, text: g.title }))
          : groups;
  const output =
    tab === "summary"
      ? result
      : tab === "resources"
        ? links.join("\n")
        : items
            .map((r) => (r.start === null ? "" : stamp(r.start) + " ") + r.text)
            .join("\n");
  return (
    <div className="notes">
      <section>
        <Button
          size="sm"
          variant="outline"
          disabled={!job.dir || locked}
          onClick={() => {
            if (!model) {
              notify(w.choose);
              update({ page: "settings" });
            } else refresh(job, "recognize");
          }}
        >
          {w.asr}
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!raw || locked}
          onClick={() => {
            refresh(job, "refresh");
            set("summary");
          }}
        >
          {w.notes}
        </Button>
        <Input
          hidden
          type="file"
          accept=".srt,.txt,.vtt"
          ref={input}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            try {
              if (file.size > 2000000) return notify(t.long);
              const text = await file.text();
              if (!text.trim()) return notify(t.noText);
              refresh(job, "refresh", text);
              set("summary");
            } catch {
              notify(t.failed);
            }
          }}
        />
        <Icon
          label={w.import}
          disabled={locked}
          onClick={() => input.current?.click()}
        >
          <FileInput />
        </Icon>
        <Icon
          label={w.copy}
          disabled={!output}
          onClick={() =>
            navigator.clipboard.writeText(output).then(
              () => notify(w.done),
              () => notify(t.failed),
            )
          }
        >
          <Copy />
        </Icon>
        <Icon
          label={w.save}
          disabled={!output}
          onClick={() => {
            const a = document.createElement("a");
            a.href = URL.createObjectURL(
              new Blob([output], { type: "text/plain;charset=utf-8" }),
            );
            a.download = "OctSum-" + tab + ".txt";
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 30000);
          }}
        >
          <Download />
        </Icon>
      </section>
      <nav>
        {tabs.map((k) => (
          <Button key={k} aria-pressed={k === tab} onClick={() => set(k)}>
            {w[k]}
            {k === "chapters" ? " " + groups.length : ""}
          </Button>
        ))}
      </nav>
      <ScrollArea className="wide" key={tab}>
        <h2>{w[tab]}</h2>
        {tab === "summary" && result && (
          <>
            <p>{result}</p>
            <Translate key={result} text={result} />
            {groups.length > 0 && <h2>{w.chapters}</h2>}
          </>
        )}
        {tab === "resources" ? (
          links.map((url) => <p key={url}>{url}</p>)
        ) : (
          <div className={tab === "map" ? "tree" : ""}>
            {items.map((r, i) => (
              <p key={i}>
                {r.start !== null && (
                  <Button
                    className="time"
                    disabled={!playable}
                    onClick={() => seek(r.start!)}
                  >
                    {stamp(r.start)}
                  </Button>
                )}
                {r.text}
              </p>
            ))}
          </div>
        )}
        {!output && (
          <small>{job.error || (locked ? t[job.status] : w.empty)}</small>
        )}
      </ScrollArea>
    </div>
  );
}
