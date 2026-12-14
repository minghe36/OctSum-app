import { create } from "zustand";
type State = {
  page: "home" | "new" | "settings";
  side: boolean;
  notes: boolean;
  history: string[];
  index: number;
  notice: string;
};
export const useWorkspace = create<State>(() => ({
  page: "home",
  side: true,
  notes: true,
  history: [],
  index: -1,
  notice: "",
}));
export const update = useWorkspace.setState;
export function select(id: string) {
  update((s) => ({
    page: "home",
    history: [...s.history.slice(0, s.index + 1), id],
    index: s.index + 1,
  }));
}
let timer: number;
export function notify(notice: string) {
  update({ notice });
  clearTimeout(timer);
  timer = window.setTimeout(() => update({ notice: "" }), 3000);
}
