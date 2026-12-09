"use client";
/**
 * The one input pattern: inline type-ahead (type, pick, Enter).
 * Debounced (~250 ms); every keystroke aborts the previous in-flight request, so stale
 * results never overwrite fresh ones. Empty input shows the master's isDefault items first.
 */
import { useEffect, useRef, useState } from "react";
import { TYPEAHEAD_DEBOUNCE_MS } from "@/lib/config";
import { get } from "./api";

export interface TypeAheadProps<T> {
  endpoint: string; // e.g. /api/masters/complaints?type=OCULAR
  placeholder?: string;
  onPick: (item: T) => void;
  render?: (item: T) => React.ReactNode;
  itemKey?: (item: T) => string | number;
  label?: (item: T) => string;
  onAddNew?: (text: string) => Promise<T | void>;
  disabled?: boolean;
  value?: string;
  onTextChange?: (t: string) => void;
  autoFocus?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  className?: string;
  ariaLabel?: string;
}

export function TypeAhead<T extends Record<string, any>>(p: TypeAheadProps<T>) {
  const [text, setText] = useState(p.value ?? "");
  const [items, setItems] = useState<T[]>([]);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [busy, setBusy] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const ownRef = useRef<HTMLInputElement>(null);
  const ref = p.inputRef ?? ownRef;
  const label = p.label ?? ((i: T) => String(i.name ?? i));
  const key = p.itemKey ?? ((i: T) => (i.id ?? label(i)) as string | number);

  useEffect(() => {
    if (p.value !== undefined) setText(p.value);
  }, [p.value]);

  function search(q: string) {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      ctl.current?.abort();
      const c = new AbortController();
      ctl.current = c;
      try {
        const sep = p.endpoint.includes("?") ? "&" : "?";
        const r = await get<{ items: T[] }>(`${p.endpoint}${sep}q=${encodeURIComponent(q)}`, c.signal);
        if (!c.signal.aborted) {
          setItems(r.items);
          setHi(0);
        }
      } catch {
        /* aborted or offline: keep previous list */
      }
    }, TYPEAHEAD_DEBOUNCE_MS);
  }

  useEffect(() => () => {
    ctl.current?.abort();
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const exact = items.some((i) => label(i).toLowerCase() === text.trim().toLowerCase());
  const showAdd = !!p.onAddNew && text.trim().length > 1 && !exact;
  const total = items.length + (showAdd ? 1 : 0);

  async function choose(idx: number) {
    if (idx < items.length) {
      p.onPick(items[idx]);
      setText("");
      p.onTextChange?.("");
      setOpen(false);
      return;
    }
    if (showAdd && p.onAddNew) {
      setBusy(true);
      try {
        const created = await p.onAddNew(text.trim());
        if (created) p.onPick(created);
        setText("");
        setOpen(false);
      } finally {
        setBusy(false);
      }
    }
  }

  return (
    <div className={`relative ${p.className ?? ""}`}>
      <input
        ref={ref}
        className="input"
        value={text}
        placeholder={p.placeholder}
        disabled={p.disabled || busy}
        autoFocus={p.autoFocus}
        aria-label={p.ariaLabel ?? p.placeholder}
        aria-autocomplete="list"
        aria-expanded={open}
        role="combobox"
        onFocus={() => {
          setOpen(true);
          search(text);
        }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onChange={(e) => {
          setText(e.target.value);
          p.onTextChange?.(e.target.value);
          setOpen(true);
          search(e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            setHi((h) => Math.min(h + 1, Math.max(total - 1, 0)));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHi((h) => Math.max(h - 1, 0));
          } else if (e.key === "Enter") {
            if (open && total > 0) {
              e.preventDefault();
              choose(hi);
            }
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && total > 0 && (
        <ul className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-md border border-line bg-white py-1 shadow-lg" role="listbox">
          {items.map((it, i) => (
            <li
              key={key(it)}
              role="option"
              aria-selected={i === hi}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
              onMouseEnter={() => setHi(i)}
              className={`cursor-pointer px-3 py-1.5 text-sm ${i === hi ? "bg-primary-soft" : ""}`}
            >
              {p.render ? p.render(it) : label(it)}
            </li>
          ))}
          {showAdd && (
            <li
              role="option"
              aria-selected={hi === items.length}
              onMouseDown={(e) => {
                e.preventDefault();
                choose(items.length);
              }}
              className={`cursor-pointer border-t border-line px-3 py-1.5 text-sm font-medium text-primary ${hi === items.length ? "bg-primary-soft" : ""}`}
            >
              + Add &lsquo;{text.trim()}&rsquo; as new
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
