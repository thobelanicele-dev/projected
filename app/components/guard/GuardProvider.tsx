"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { ACTION_TITLES, describeBriefly } from "@/app/lib/guard/messages";
import type { GuardStatus } from "@/app/lib/guard/service";
import { showToast } from "@/app/lib/toast";

/** Fire this after anything that could change the guard's state, to refresh without waiting. */
export const GUARD_CHANGED_EVENT = "fxinsites:guard-changed";

const POLL_MS = 5000;

interface GuardContextValue {
  status: GuardStatus | null;
  setStatus: (status: GuardStatus) => void;
  /** Add this to the device's clock to get the server's. */
  clockOffset: number;
}

const GuardContext = createContext<GuardContextValue>({ status: null, setStatus: () => {}, clockOffset: 0 });

export const useGuard = () => useContext(GuardContext);

/** Keeps an eye on the Behaviour Guard while a page is open, and speaks up when something new happens. */
export function GuardProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<{ status: GuardStatus | null; clockOffset: number }>({
    status: null,
    clockOffset: 0,
  });
  // undefined until the first answer, so opening a page doesn't replay old alerts.
  const lastEventId = useRef<string | null | undefined>(undefined);

  const setStatus = useCallback((status: GuardStatus) => {
    const event = status.latestEvent;
    if (event && lastEventId.current !== undefined && event.id !== lastEventId.current) {
      showToast({
        message: `${ACTION_TITLES[event.action]}. ${describeBriefly(event.signals)}`,
        tone: event.severity === "high" ? "error" : "warning",
        href: "/guard",
        hrefLabel: "See your guard",
      });
    }
    lastEventId.current = event?.id ?? null;
    setState({ status, clockOffset: status.serverNow - Date.now() });
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      if (document.visibilityState === "hidden") return;
      try {
        const res = await fetch("/api/guard/status", { cache: "no-store" });
        const data = res.ok ? ((await res.json()) as GuardStatus) : null;
        if (data && !cancelled) setStatus(data);
      } catch {
        // Offline for a moment: keep showing what we know and try again shortly.
      }
    }
    void load();
    const timer = window.setInterval(load, POLL_MS);
    window.addEventListener(GUARD_CHANGED_EVENT, load);
    document.addEventListener("visibilitychange", load);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener(GUARD_CHANGED_EVENT, load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [setStatus]);

  return <GuardContext.Provider value={{ ...state, setStatus }}>{children}</GuardContext.Provider>;
}
