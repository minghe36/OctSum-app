import { useEffect, useRef, useState } from "react";
import { desktop } from "../services/desktop";
export function useMedia(dir?: string) {
  const video = useRef<HTMLVideoElement>(null);
  const [src, set] = useState(""),
    [error, fail] = useState(false),
    [time, tick] = useState(0);
  useEffect(() => {
    let live = true;
    set("");
    fail(false);
    if (dir)
      void desktop.play(dir).then(
        (v) => {
          if (live) set(v);
        },
        () => {
          if (live) fail(true);
        },
      );
    return () => {
      live = false;
    };
  }, [dir]);
  function seek(seconds: number) {
    if (video.current) {
      video.current.currentTime = seconds;
      tick(seconds);
    }
  }
  return { video, src, error, fail, time, tick, seek };
}
