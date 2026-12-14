import { useModels, modelError } from "../components/settings/Models";
import { create } from "zustand";
import { Channel, invoke } from "@tauri-apps/api/core";
import { links, summarize, worker } from "../lib/core.mjs";
import { t } from "../locales/copy";

type Mode = "download" | "both" | "summary";
export type Job = {
  transcript?: string;
  highlights?: number[];
  action?: "recognize" | "refresh";
  id: string;
  mode: Mode;
  model?: string;
  lang?: string;
  input: string;
  status: "waiting" | "running" | "done" | "interrupted" | "failed";
  progress?: number;
  result?: string;
  dir?: string;
  error?: string;
};
import { get, set as save } from "idb-keyval";
import { desktop } from "../services/desktop";
export const useQueue = create<{
  jobs: Job[];
  paused: boolean;
  ready: boolean;
  storageError: boolean;
}>(() => ({ jobs: [], paused: false, ready: false, storageError: false }));
const set = useQueue.setState;
async function restore() {
  let jobs: Job[] = [];
  try {
    jobs =
      (await get("jobs")) ?? JSON.parse(localStorage.getItem("queue") || "[]");
  } catch {
    set({ storageError: true });
  }
  set({
    ready: true,
    jobs: jobs.map((j) =>
      j.status === "running" ? { ...j, status: "interrupted" } : j,
    ),
    paused: localStorage.getItem("paused") === "true",
  });
  useQueue.subscribe((state, prev) => {
    if (state.paused !== prev.paused)
      localStorage.setItem("paused", String(state.paused));
    if (
      (state.jobs !== prev.jobs &&
        state.jobs.some(
          (j, i) =>
            j.status !== prev.jobs[i]?.status ||
            j.highlights !== prev.jobs[i]?.highlights,
        )) ||
      state.jobs.length !== prev.jobs.length
    )
      void save("jobs", state.jobs)
        .then(() => localStorage.removeItem("queue"))
        .catch(() => set({ storageError: true }));
  });
  void run();
}
export function patch(id: string, change: Partial<Job>) {
  set((s) => ({
    jobs: s.jobs.map((j) => (j.id === id ? { ...j, ...change } : j)),
  }));
}
function download(
  input: string,
  captions: boolean,
  job: Job,
  onProgress: (p: number) => void,
) {
  const updates = new Channel<number>();
  updates.onmessage = onProgress;
  return invoke<[string, string, boolean]>("download_video", {
    input,
    captions,
    model: job.model || "",
    lang: job.lang || "en",
    updates,
  });
}
export const run = worker(
  () => {
    const { paused, jobs } = useQueue.getState();
    return paused ? undefined : jobs.find((j) => j.status === "waiting");
  },
  async (job: Job) => {
    const { id, mode, input } = job;
    patch(id, { status: "running", progress: 0, error: undefined });
    let text = input,
      dir = job.dir;
    if (job.action === "recognize" && dir)
      text = await desktop.recognize(dir, job.model!, job.lang!);
    else if (job.action === "refresh") text = job.transcript || input;
    else if (mode !== "summary") {
      let failed;
      [dir, text, failed] = await download(input, mode === "both", job, (p) =>
        patch(id, { progress: p }),
      );
      if (failed) {
        patch(id, { status: "failed", dir, error: modelError });
        return;
      }
    }
    let result =
      mode === "download"
        ? ""
        : text.length > 500000
          ? t.long
          : summarize(text) || t.noText;
    if (mode !== "download" && result !== t.noText && result !== t.long) {
      try {
        result =
          (await invoke<string | null>("local_summary", {
            text: Array.from(result).slice(0, 1800).join(""),
            zh: navigator.language.startsWith("zh"),
          })) ?? result;
      } catch {
        result = t.fallback + "\n" + result;
      }
    }
    patch(id, {
      status: "done",
      dir,
      result,
      transcript: text,
      action: undefined,
    });
  },
  (job: Job, e: unknown) => {
    const key = String(e);
    patch(job.id, {
      status: "failed",
      error:
        key === "missing" || key === "invalid" || key === "folder"
          ? t[key]
          : t.failed,
    });
  },
);
export function add(input: string, mode: Mode) {
  const items: string[] = mode === "summary" ? [input.trim()] : links(input);
  const first = crypto.randomUUID();
  set((s) => ({
    jobs: [
      ...s.jobs,
      ...items.map((value, index) => ({
        id: index ? crypto.randomUUID() : first,
        mode,
        model: mode === "both" ? useModels.getState().active : "",
        lang: useModels.getState().lang,
        input: value,
        status: "waiting" as const,
      })),
    ],
  }));
  void run();
  return first;
}
export function pause(paused: boolean) {
  set({ paused });
  if (!paused) void run();
}
export function retry(id: string) {
  patch(id, { status: "waiting" });
  void run();
}
export function remove(id: string) {
  set((s) => ({ jobs: s.jobs.filter((j) => j.id !== id) }));
}

export function refresh(
  job: Job,
  action: "recognize" | "refresh",
  text?: string,
) {
  const m = useModels.getState();
  patch(job.id, {
    mode: job.dir ? "both" : "summary",
    model: m.active,
    lang: m.lang,
    action,
    status: "waiting",
    transcript: text ?? job.transcript,
    highlights: text || action === "recognize" ? [] : job.highlights,
  });
  void run();
}
export function register(dir: string, input: string) {
  const id = crypto.randomUUID();
  set((s) => ({
    jobs: [...s.jobs, { id, input, dir, status: "done", mode: "download" }],
  }));
  return id;
}
void restore();
