import { test } from "node:test";
import assert from "node:assert/strict";
import { links, worker, summarize } from "../src/lib/core.mjs";
test("deduplicates batch URLs without splitting query strings", () =>
  assert.deepEqual(links(" a?x=1&y=2\r\nb\na?x=1&y=2"), ["a?x=1&y=2", "b"]));
test("VTT removes markup and duplicates and keeps playback position", () =>
  assert.equal(
    summarize(
      "WEBVTT\n\n00:00:02.100 --> 00:00:03.210\n<c>视频摘要</c>\n视频摘要",
    ),
    "[00:00:02] 视频摘要",
  ));
test("summary is shorter than the transcript", () =>
  assert.equal(
    summarize("Local video. Local video captions. Simple example.").split("\n")
      .length,
    1,
  ));
test("empty captions", () => assert.equal(summarize("WEBVTT\n\n"), ""));
test("queue continues after errors and avoids duplicate workers", async () => {
  const jobs = [1, 2],
    log = [];
  const run = worker(
    () => jobs.shift(),
    async (n) => {
      log.push(n);
      await Promise.resolve();
      if (n === 1) throw Error();
    },
    (n) => log.push(-n),
  );
  await Promise.all([run(), run()]);
  assert.deepEqual(log, [1, -1, 2]);
});
import { active, chapters, cues, stamp } from "../src/lib/transcript.mjs";
test("match bilingual subtitles to playback and chapter boundaries", () => {
  const rows = cues(
    "WEBVTT\n\n00:00:01.500 --> 00:00:03.000\n<c>你好</c>\nHello\n\n2\n00:02:02,000 --> 00:02:05,000\n再见",
  );
  assert.deepEqual(rows, [
    { start: 1.5, text: "你好 Hello" },
    { start: 122, text: "再见" },
  ]);
  assert.equal(active(rows, 1), -1);
  assert.equal(active(rows, 1.5), 0);
  assert.equal(active(rows, 122), 1);
  assert.equal(chapters(rows).length, 2);
  assert.equal(stamp(3662.8), "01:01:02");
});
test("plain text has no invented timestamps", () => {
  const rows = cues("First line\n第二行");
  assert.equal(active(rows, 100), -1);
  assert.equal(chapters(rows)[0].text, "First line 第二行");
});
