import { useState } from "react";
import { Highlighter } from "lucide-react";
import { useMedia } from "../../hooks/useMedia";
import { active, cues, chapters, stamp } from "../../lib/transcript.mjs";
import { patch, type Job } from "../../store/queue";
import { useWorkspace } from "../../store/workspace";
import { Button, Icon, Input } from "../ui";
import { ScrollArea } from "../ui/scroll-area";
import { Notes } from "../notes/Notes";
import { t } from "../../locales/copy";
import { w } from "../../locales/workspace";
export function Reader({ job }: { job: Job }) {
  const raw = job.transcript ?? (job.mode === "summary" ? job.input : "");
  const notes = useWorkspace((s) => s.notes);
  return (
    <div className="reader">
      <Playback job={job} raw={raw} notes={notes} rows={cues(raw)} />
    </div>
  );
}
function Playback({
  job,
  raw,
  notes,
  rows,
}: {
  job: Job;
  raw: string;
  notes: boolean;
  rows: ReturnType<typeof cues>;
}) {
  const media = useMedia(job.dir);
  const [q, set] = useState("");
  const groups = chapters(rows);
  const current = active(rows, media.time),
    marks = job.highlights || [];
  return (
    <>
      <div className="center">
        {media.src && (
          <video
            controls
            ref={media.video}
            src={media.src}
            onError={() => media.fail(true)}
            onTimeUpdate={(e) => media.tick(e.currentTarget.currentTime)}
          />
        )}
        {media.error && <small>{w.error}</small>}
        <section className="bar">
          <b>{w.text}</b>
          <Input
            aria-label={w.search}
            placeholder={w.search}
            value={q}
            onChange={(e) => set(e.target.value)}
          />
        </section>
        <ScrollArea className="wide">
          {!rows.length && (
            <p>
              {job.error || (job.status === "done" ? t.noText : t[job.status])}
            </p>
          )}
          {rows.map(
            (row, i) =>
              row.text.toLowerCase().includes(q.toLowerCase()) && (
                <div className="cue" data-current={i === current} key={i}>
                  <Icon
                    label={w.mark}
                    aria-pressed={marks.includes(i)}
                    onClick={() =>
                      patch(job.id, {
                        highlights: marks.includes(i)
                          ? marks.filter((x) => x !== i)
                          : [...marks, i],
                      })
                    }
                  >
                    <Highlighter />
                  </Icon>
                  <div>
                    {row.start !== null && (
                      <Button
                        className="time"
                        disabled={!media.src}
                        onClick={() => media.seek(row.start)}
                      >
                        {stamp(row.start)}
                      </Button>
                    )}
                    {row.text}
                  </div>
                </div>
              ),
          )}
        </ScrollArea>
        <small className="path">{job.dir}</small>
      </div>
      {notes && (
        <Notes
          job={job}
          raw={raw}
          rows={rows}
          groups={groups}
          seek={media.seek}
          playable={!!media.src}
        />
      )}
    </>
  );
}
