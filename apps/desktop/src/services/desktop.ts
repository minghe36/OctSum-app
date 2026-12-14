import { invoke, convertFileSrc } from "@tauri-apps/api/core";
export const desktop = {
  importMedia: () => invoke<[string, string] | null>("import_media"),
  play: async (dir: string) =>
    convertFileSrc(await invoke<string>("play_media", { dir })),
  recognize: (dir: string, model: string, lang: string) =>
    invoke<string>("recognize", { dir, model, lang }),
};
