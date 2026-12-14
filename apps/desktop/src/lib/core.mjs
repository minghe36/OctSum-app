// Score sentences by repeated terms, then restore playback order.
export function summarize(input) {
  const seen = new Set(),
    counts = new Map(),
    rows = [];
  let time = "";
  const words = new Intl.Segmenter(undefined, { granularity: "word" });
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    const cue = line.match(/^([\d:]+)[.,]\d+\s+-->/);
    if (cue) {
      time = cue[1];
      continue;
    }
    if (!line || /^(WEBVTT|Kind:|Language:|NOTE |\d+$)/.test(line)) continue;
    const clean = line
      .replace(/<[^>]*>/g, "")
      .replaceAll("&amp;", "&")
      .replaceAll("&nbsp;", " ")
      .trim();
    for (const sentence of clean.split(/(?<=[。！？!?])|(?<=\.)\s+/)) {
      const text = sentence.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      const terms = new Set();
      for (const { segment, isWordLike } of words.segment(text.toLowerCase())) {
        if (
          isWordLike &&
          segment.length > 1 &&
          !/^(the|and|for|are|this|that|with|from|you|was|to|of|in|is|it|on|as|an|we|or|be|at|by|这些|我们|这个|就是|可以)$/.test(
            segment,
          )
        )
          terms.add(segment);
      }
      for (const term of terms) counts.set(term, (counts.get(term) || 0) + 1);
      rows.push({ text, time, terms, index: rows.length });
    }
  }
  const score = (row) =>
    [...row.terms].reduce((n, t) => n + Math.log(counts.get(t) + 1), 0) /
    Math.sqrt(1 + row.terms.size);
  return rows
    .map((row) => ({ ...row, score: score(row) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(8, Math.ceil(rows.length / 3)))
    .sort((a, b) => a.index - b.index)
    .map((r) => (r.time ? "[" + r.time + "] " : "") + r.text)
    .join("\n");
}

export function links(text) {
  return [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

// One consumer per queue. Errors are recorded before the next task starts.
export function worker(next, execute, fail) {
  let busy = false;
  return async () => {
    if (busy) return;
    busy = true;
    try {
      for (let job; (job = next());) {
        try {
          await execute(job);
        } catch (error) {
          fail(job, error);
        }
      }
    } finally {
      busy = false;
    }
  };
}
