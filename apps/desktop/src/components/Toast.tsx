import { useWorkspace } from "../store/workspace";
export function Toast() {
  const message = useWorkspace((s) => s.notice);
  return message ? <aside role="status">{message}</aside> : null;
}
