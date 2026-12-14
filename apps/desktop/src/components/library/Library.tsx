import { useState } from "react";
import { FolderOpen } from "lucide-react";
import { Button, Input } from "../ui";
import { ScrollArea } from "../ui/scroll-area";
import { TaskQueue } from "../queue/TaskQueue";
import { select } from "../../store/workspace";
import { useQueue } from "../../store/queue";
import { w } from "../../locales/workspace";
export function Library({ id }: { id?: string }) {
  const [query, set] = useState("");
  const jobs = useQueue((s) => s.jobs).filter(
    (j) => j.dir || j.transcript || j.result,
  );
  return (
    <div className="library">
      <section className="bar">
        <FolderOpen />
        {w.library} · {jobs.length}
      </section>
      <Input
        placeholder={w.find}
        aria-label={w.find}
        value={query}
        onChange={(e) => set(e.target.value)}
      />
      <ScrollArea>
        {[...jobs]
          .reverse()
          .filter((j) => j.input.toLowerCase().includes(query.toLowerCase()))
          .map((j) => (
            <Button
              className="row"
              title={j.result?.slice(0, 400) || j.input.slice(0, 120)}
              aria-pressed={id === j.id}
              key={j.id}
              onClick={() => select(j.id)}
            >
              {j.result ? "● " : "○ "}
              {j.input.slice(0, 120)}
            </Button>
          ))}
      </ScrollArea>
      <TaskQueue />
    </div>
  );
}
