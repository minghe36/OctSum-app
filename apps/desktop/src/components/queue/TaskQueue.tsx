import { Pause, Play, RotateCw, X } from "lucide-react";
import { useQueue, pause, retry, remove } from "../../store/queue";
import { select } from "../../store/workspace";
import { Button, Icon } from "../ui";
import { ScrollArea } from "../ui/scroll-area";
import { t } from "../../locales/copy";
export function TaskQueue() {
  const jobs = useQueue((s) => s.jobs),
    paused = useQueue((s) => s.paused);
  return (
    <>
      <section className="bar">
        {t.queue} · {jobs.length}
        <Icon label={paused ? t.resume : t.stop} onClick={() => pause(!paused)}>
          {paused ? <Play /> : <Pause />}
        </Icon>
      </section>
      <ScrollArea>
        {[...jobs].reverse().map((j) => (
          <div className="task" key={j.id}>
            <section>
              <Button className="row" onClick={() => select(j.id)}>
                {j.input.slice(0, 100)}
              </Button>
              {["failed", "interrupted"].includes(j.status) && (
                <Icon label={t.retry} onClick={() => retry(j.id)}>
                  <RotateCw />
                </Icon>
              )}
              {j.status !== "running" && (
                <Icon label={t.remove} onClick={() => remove(j.id)}>
                  <X />
                </Icon>
              )}
            </section>
            <small>
              {t[j.mode]} · {j.error || t[j.status]}{" "}
              {j.status === "running" && j.progress
                ? Math.round(j.progress * 100) + "%"
                : ""}
            </small>
          </div>
        ))}
      </ScrollArea>
    </>
  );
}
