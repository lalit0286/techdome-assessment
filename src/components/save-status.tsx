"use client";
/**
 * Auto-save indicator for clinical screens: "Saving…" → "Saved · 10:42" or
 * "Offline – will retry". Network failures are retried with backoff in order;
 * rule violations (4xx) are shown and not retried.
 */
import { createContext, useCallback, useContext, useRef, useState } from "react";
import { ApiError } from "./api";

type State = { kind: "idle" | "saving" | "saved" | "offline" | "error"; at?: Date; message?: string };
const Ctx = createContext<{ state: State; run: <T>(fn: () => Promise<T>) => Promise<T | undefined> } | null>(null);

export function SaveStatusProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const inflight = useRef(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const run = useCallback(<T,>(fn: () => Promise<T>) => {
    // serialise saves so they reach the server in the order they were made
    const p = chain.current.then(async () => {
      inflight.current++;
      setState({ kind: "saving" });
      let delay = 1000;
      for (;;) {
        try {
          const r = await fn();
          inflight.current--;
          setState({ kind: "saved", at: new Date() });
          return r;
        } catch (e) {
          if (e instanceof ApiError && e.status === 0) {
            setState({ kind: "offline" });
            await new Promise((res) => setTimeout(res, delay));
            delay = Math.min(delay * 2, 15000);
            continue;
          }
          inflight.current--;
          setState({ kind: "error", message: (e as Error).message });
          return undefined;
        }
      }
    });
    chain.current = p.catch(() => undefined);
    return p as Promise<T | undefined>;
  }, []);

  return <Ctx.Provider value={{ state, run }}>{children}</Ctx.Provider>;
}

export function useSaver() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useSaver outside SaveStatusProvider");
  return c;
}

export function SaveIndicator() {
  const c = useContext(Ctx);
  if (!c) return null;
  const s = c.state;
  const t = s.at?.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const map = {
    idle: ["text-muted", "All changes saved"],
    saving: ["text-muted", "Saving…"],
    saved: ["text-success", `Saved · ${t}`],
    offline: ["text-warn", "Offline – will retry"],
    error: ["text-allergy", s.message ?? "Not saved"],
  } as const;
  const [cls, text] = map[s.kind];
  return (
    <span className={`text-xs font-medium ${cls}`} role="status" aria-live="polite" data-testid="save-status">
      {text}
    </span>
  );
}
