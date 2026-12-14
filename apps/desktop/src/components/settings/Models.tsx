import { Channel, invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { Button } from "../ui";
import catalog from "../../../src-tauri/models.json";
const zh = navigator.language.startsWith("zh");
const copy = zh
  ? {
      title: "本地模型",
      qwen: "Qwen3-ASR 0.6B",
      cohere: "Cohere Transcribe 2",
      zh: "中文词语对齐",
      en: "英文词语对齐",
      translate: "Index-Translate-2B",
      install: "下载",
      remove: "删除",
      activate: "使用",
      off: "仅用平台字幕",
      lang: "音频语言",
      cn: "中文",
      english: "英文",
      failed: "操作失败，请检查网络、磁盘空间及模型文件",
      error: "本地转录失败，视频已保存",
      to: "翻译为",
      bad: "翻译失败",
    }
  : {
      title: "Local models",
      qwen: "Qwen3-ASR 0.6B",
      cohere: "Cohere Transcribe 2",
      zh: "Chinese alignment",
      en: "English alignment",
      translate: "Index-Translate-2B",
      install: "Install",
      remove: "Delete",
      activate: "Use",
      off: "Platform captions only",
      lang: "Audio language",
      cn: "Chinese",
      english: "English",
      failed: "Check network, storage and model files",
      error: "Transcription failed. Video saved",
      to: "Translate to",
      bad: "Translation failed",
    };
export const modelError = copy.error;
type State = {
  installed: string[];
  active: string;
  lang: string;
  busy: string;
  pct: number;
  error: boolean;
};
export const useModels = create<State>(() => ({
  installed: [],
  active: localStorage.getItem("model") || "",
  lang: localStorage.getItem("lang") || (zh ? "zh" : "en"),
  busy: "",
  pct: 0,
  error: false,
}));
const set = useModels.setState;
function select(active: string, lang = useModels.getState().lang) {
  localStorage.setItem("model", active);
  localStorage.setItem("lang", lang);
  set({ active, lang });
}
async function refresh() {
  const installed = await invoke<string[]>("list_models");
  set({ installed });
  if (!installed.includes(useModels.getState().active)) select("");
}
void refresh().catch(() => set({ error: true }));
async function update(id: string, remove: boolean) {
  set({ busy: id, pct: 0, error: false });
  const updates = new Channel<number>();
  updates.onmessage = (pct) => set({ pct });
  try {
    if (remove) await invoke("remove_model", { id });
    else await invoke("install_model", { id, updates });
    await refresh();
    if (!remove && ["qwen", "cohere"].includes(id)) select(id);
  } catch {
    set({ error: true });
  } finally {
    set({ busy: "" });
  }
}
export function Models({ locked }: { locked: boolean }) {
  const m = useModels();
  return (
    <details open>
      <summary>
        {copy.title} ·{" "}
        {m.active ? copy[m.active as "qwen" | "cohere"] : copy.off}
      </summary>
      {catalog.map(({ id, size }) => {
        const present = m.installed.includes(id);
        return (
          <section key={id}>
            <b>{copy[id as keyof typeof copy]}</b>
            <small>{Math.round(size / 1e6)} MB</small>
            {present && ["qwen", "cohere"].includes(id) && (
              <Button
                size="sm"
                aria-pressed={m.active === id}
                variant={m.active === id ? "default" : "outline"}
                onClick={() => select(m.active === id ? "" : id)}
              >
                {m.active === id ? "✓ " : ""}
                {copy.activate}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              disabled={!!m.busy || (present && locked)}
              onClick={() => update(id, present)}
            >
              {m.busy === id
                ? m.pct + "%"
                : present
                  ? copy.remove
                  : copy.install}
            </Button>
          </section>
        );
      })}
      <section>
        {copy.lang}
        {["zh", "en"].map((lang) => (
          <Button
            key={lang}
            size="sm"
            variant={m.lang === lang ? "default" : "outline"}
            onClick={() => select(m.active, lang)}
          >
            {lang === "zh" ? copy.cn : copy.english}
          </Button>
        ))}
      </section>
      {m.error && <p role="alert">{copy.failed}</p>}
    </details>
  );
}
import { useState } from "react";
export function Translate({ text }: { text: string }) {
  const enabled = useModels((s) => s.installed.includes("translate"));
  const [result, show] = useState("");
  if (!enabled) return null;
  return (
    <>
      <nav>
        {["zh", "en"].map((target) => (
          <Button
            key={target}
            size="sm"
            variant="outline"
            disabled={result === "…"}
            onClick={async () => {
              show("…");
              try {
                show(
                  await invoke<string>("translate_summary", { text, target }),
                );
              } catch {
                show(copy.bad);
              }
            }}
          >
            {copy.to} {target === "zh" ? copy.cn : copy.english}
          </Button>
        ))}
      </nav>
      {result && <p>{result}</p>}
    </>
  );
}
