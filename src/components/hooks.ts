"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { get } from "./api";

/** Load JSON from an API path; optional polling. Keeps the last good data on refresh errors. */
export function useApi<T = any>(path: string | null, opts: { poll?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const ctl = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    if (!path) return;
    ctl.current?.abort();
    const c = new AbortController();
    ctl.current = c;
    try {
      const d = await get<T>(path, c.signal);
      setData(d);
      setError(null);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError((e as Error).message);
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setLoading(true);
    reload();
    if (!opts.poll) return () => ctl.current?.abort();
    const t = setInterval(() => {
      if (document.visibilityState === "visible") reload();
    }, opts.poll);
    return () => {
      clearInterval(t);
      ctl.current?.abort();
    };
  }, [reload, opts.poll]);

  return { data, error, loading, reload, setData };
}

export function useNow(intervalMs = 30000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function waitText(fromIso: string, now: number) {
  const mins = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 60000));
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} m`;
}
