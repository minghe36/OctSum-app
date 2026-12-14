import {
  House,
  Settings,
  PanelLeft,
  PanelRight,
  Plus,
  ArrowLeft,
  ArrowRight,
} from "lucide-react";
import { Icon } from "../ui";
import { w } from "../../locales/workspace";
import { useWorkspace, update } from "../../store/workspace";
export function Shell({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  const side = useWorkspace((s) => s.side),
    notes = useWorkspace((s) => s.notes),
    page = useWorkspace((s) => s.page),
    index = useWorkspace((s) => s.index),
    history = useWorkspace((s) => s.history);
  return (
    <div className="shell">
      <header>
        <Icon label={w.library} onClick={() => update({ side: !side })}>
          <PanelLeft />
        </Icon>
        <Icon
          label={w.back}
          disabled={index <= 0}
          onClick={() => update({ page: "home", index: index - 1 })}
        >
          <ArrowLeft />
        </Icon>
        <Icon
          label={w.next}
          disabled={index >= history.length - 1}
          onClick={() => update({ page: "home", index: index + 1 })}
        >
          <ArrowRight />
        </Icon>
        <strong>{title}</strong>
        <Icon
          label={w.notes}
          onClick={() => update({ notes: !notes, page: "home" })}
        >
          <PanelRight />
        </Icon>
      </header>
      <div className="rail">
        <Icon
          label={w.library}
          aria-pressed={page === "home"}
          onClick={() => update({ page: "home" })}
        >
          <House />
        </Icon>
        <Icon
          label={w.new}
          aria-pressed={page === "new"}
          onClick={() => update({ page: "new" })}
        >
          <Plus />
        </Icon>
        <Icon
          label={w.settings}
          aria-pressed={page === "settings"}
          onClick={() => update({ page: "settings" })}
        >
          <Settings />
        </Icon>
      </div>
      <div className="body">{children}</div>
    </div>
  );
}
