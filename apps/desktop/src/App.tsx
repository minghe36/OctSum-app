import { Shell } from "./components/layout/Shell";
import { Library } from "./components/library/Library";
import { Composer } from "./components/download/Composer";
import { Models } from "./components/settings/Models";
import { Reader } from "./components/player/Reader";
import { Toast } from "./components/Toast";
import { ScrollArea } from "./components/ui/scroll-area";
import { useWorkspace } from "./store/workspace";
import { useQueue } from "./store/queue";
import { w } from "./locales/workspace";
export function App() {
  const page = useWorkspace((s) => s.page),
    side = useWorkspace((s) => s.side),
    id = useWorkspace((s) => s.history[s.index]);
  const jobs = useQueue((s) => s.jobs),
    ready = useQueue((s) => s.ready),
    error = useQueue((s) => s.storageError);
  const job = jobs.find((j) => j.id === id) || jobs.at(-1);
  return (
    <Shell
      title={page === "home" && job ? job.input.slice(0, 100) : "OctSum Local"}
    >
      {side && <Library id={job?.id} />}
      {error && <aside>{w.storage}</aside>}
      {ready &&
        (page === "home" && job ? (
          <Reader key={job.id} job={job} />
        ) : (
          <ScrollArea className="wide">
            {page === "settings" ? (
              <main>
                <h1>{w.settings}</h1>
                <Models
                  locked={jobs.some((j) =>
                    ["running", "waiting"].includes(j.status),
                  )}
                />
              </main>
            ) : (
              <Composer />
            )}
          </ScrollArea>
        ))}
      <Toast />
    </Shell>
  );
}
