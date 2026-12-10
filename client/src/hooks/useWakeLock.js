import { useEffect, useRef } from "react";

/** Keep the screen awake while a game or display is active (where supported). */
export default function useWakeLock(active) {
  const lockRef = useRef(null);

  useEffect(() => {
    if (!active) return undefined;
    if (typeof navigator === "undefined" || !("wakeLock" in navigator)) return undefined;
    let disposed = false;

    async function request() {
      if (disposed || document.visibilityState !== "visible") return;
      try {
        const lock = await navigator.wakeLock.request("screen");
        if (disposed) {
          lock.release?.().catch?.(() => {});
          return;
        }
        lockRef.current = lock;
        lock.addEventListener?.("release", () => {
          if (lockRef.current === lock) lockRef.current = null;
        });
      } catch {
        // Wake lock is best-effort; browsers may deny it (battery saver, etc.).
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "visible") request();
    }

    request();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      try {
        lockRef.current?.release?.();
      } catch {}
      lockRef.current = null;
    };
  }, [active]);
}
