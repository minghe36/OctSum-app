import { useState } from "react";
import { Button, Textarea } from "../ui";
import { add, register } from "../../store/queue";
import { notify, select } from "../../store/workspace";
import { desktop } from "../../services/desktop";
import { t } from "../../locales/copy";
import { w } from "../../locales/workspace";
export function Composer() {
  const [value, change] = useState("");
  const [busy, set] = useState(false);
  return (
    <main>
      <h1>{t.title}</h1>
      <Textarea
        aria-label={t.hint}
        placeholder={t.hint}
        value={value}
        onChange={(e) => change(e.target.value)}
      />
      <nav>
        {(["download", "both", "summary"] as const).map((mode) => (
          <Button
            key={mode}
            variant={mode === "download" ? "default" : "outline"}
            disabled={!value.trim() || value.length > 500000}
            onClick={() => {
              select(add(value, mode));
              change("");
            }}
          >
            {t[mode]}
          </Button>
        ))}
        <Button
          variant="outline"
          disabled={busy}
          onClick={async () => {
            set(true);
            try {
              const media = await desktop.importMedia();
              if (media) select(register(...media));
            } catch {
              notify(w.error);
            } finally {
              set(false);
            }
          }}
        >
          {busy ? "…" : w.open}
        </Button>
      </nav>
      {value.length > 500000 && t.long}
    </main>
  );
}
