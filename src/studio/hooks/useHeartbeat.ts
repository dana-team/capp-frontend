// Keeps the session's lock (spec D7) while the editor is open: a heartbeat
// now and every 30 s. A 409 LOCKED means someone else took the app over;
// the editor becomes read-only and the heartbeat stops. It also stops when
// the session is gone (404) or has ended (410).
import { useEffect, useState } from "react";
import { StudioApiError, api } from "../api/client";

export const HEARTBEAT_MS = 30_000;

export function useHeartbeat(sessionId: string, enabled = true): { lockedBy?: string; gone?: boolean } {
  const [lockedBy, setLockedBy] = useState<string>();
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!enabled || lockedBy !== undefined || gone) return;
    let stopped = false;
    const beat = () =>
      api(`/api/v1/sessions/${encodeURIComponent(sessionId)}/heartbeat`, { method: "POST" }).catch((e: unknown) => {
        if (stopped || !(e instanceof StudioApiError)) return;
        if (e.code === "LOCKED") setLockedBy(typeof e.details.owner === "string" ? e.details.owner : "someone else");
        else if (e.status === 404 || e.status === 410) setGone(true);
      });
    void beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [sessionId, enabled, lockedBy, gone]);

  return { ...(lockedBy === undefined ? {} : { lockedBy }), ...(gone ? { gone } : {}) };
}
