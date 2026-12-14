export function cues(raw) {
  const timed = /^\s*[\d:]+[.,]\d+\s+-->/m.test(raw);
  const rows = [];
  let start = null;
  for (const line of raw.split(/\r?\n/)) {
    const m = line.trim().match(/^((?:\d+:)?\d+:\d+[.,]\d+)\s+-->/);
    if (m) {
      start = m[1]
        .replace(",", ".")
        .split(":")
        .reduce((a, v) => a * 60 + Number(v), 0);
      continue;
    }
    if (timed && (start === null || /^\d+$/.test(line))) continue;
    const text = line.replace(/<[^>]*>/g, "").trim();
    if (!text) continue;
    if (timed && rows.at(-1)?.start === start) rows.at(-1).text += " " + text;
    else rows.push({ start, text });
  }
  return rows;
}
export function chapters(rows) {
  const groups = [];
  for (const row of rows) {
    let last = groups.at(-1);
    if (
      !last ||
      (row.start != null
        ? row.start - last.start >= 120
        : last.text.length >= 600)
    ) {
      last = { ...row, title: row.text.slice(0, 42) };
      groups.push(last);
    } else last.text += " " + row.text;
  }
  return groups;
}
export function stamp(seconds) {
  const n = Math.floor(seconds);
  return [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60]
    .slice(n >= 3600 ? 0 : 1)
    .map((x) => String(x).padStart(2, "0"))
    .join(":");
}
export function active(rows, seconds) {
  let l = 0,
    r = rows.length;
  while (l < r) {
    const i = (l + r) >> 1;
    if (rows[i].start != null && rows[i].start <= seconds) l = i + 1;
    else r = i;
  }
  return l - 1;
}
