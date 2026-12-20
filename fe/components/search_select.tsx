"use client";

// Lazy master-data picker. Big lists (items/customers/vendors/warehouses/GL
// accounts...) must never be preloaded whole: opening fetches only a handful of
// rows, and typing hits the server with a debounced q1 (ILIKE on id OR name).
// Trigger is styled exactly like the custom Select in ui.tsx; the panel adds a
// sticky search box on top.
//
// Backend contract (masters.py / setup.py / doc_crud.py list endpoints):
//   q1 = ILIKE over the id column + the name column
//   field2 = "AllAktif" (default) filters to active/authorized rows; callers
//            can override it through extraQuery, e.g. { field2: "All" }.

import { Check, ChevronDown, Loader2, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { Input } from "@/components/ui";

interface RowOption {
  value: string;
  label: string;
}

export function SearchSelect({
  fetchPath,
  valueKey,
  labelKey,
  extraQuery,
  value,
  onChange,
  placeholder = "— cari —",
  initialLabel,
  disabled = false,
  filter,
  pageSize = 25,
  debounceMs = 300,
  className = "",
}: {
  fetchPath: string; // API path without /api, e.g. "/items"
  valueKey: string; // row field used as the stored value (e.g. id_item)
  labelKey: string; // row field used as the display label (e.g. nama_item)
  extraQuery?: Record<string, string>; // forwarded into every list query
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  initialLabel?: string; // prefill when the caller's row already has the name
  disabled?: boolean;
  filter?: (row: any) => boolean; // drop fetched rows client-side (e.g. GL header accounts)
  pageSize?: number; // rows per fetch AND rows displayed
  debounceMs?: number; // keystroke pause before hitting the server
  className?: string;
}) {
  const [mounted, setMounted] = useState(false); // panel in the DOM (animating in or out)
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false); // drives enter/exit animation
  const [term, setTerm] = useState("");
  const [options, setOptions] = useState<RowOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false); // distinguishes "hint" from "Tidak ditemukan"
  const [fetchError, setFetchError] = useState(""); // fetch failure != empty result (QA2: 403 looked like "Tidak ditemukan")
  const [highlight, setHighlight] = useState(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0); // request sequence — late/out-of-order responses are dropped
  const resolveSeq = useRef(0);
  const labelCache = useRef(new Map<string, string>()); // value -> label, shared by list + resolve

  // Label provenance for the trigger: user pick > caller hint > value-resolve.
  // All keyed by value so a label can never leak onto a different value's row.
  const [picked, setPicked] = useState<{ value: string; label: string } | null>(null);
  const [resolved, setResolved] = useState<{ value: string; label: string } | null>(null);
  const initialLabelRef = useRef<string | undefined>(initialLabel);
  initialLabelRef.current = initialLabel;

  // ORM rows use lowercase column names; legacy page configs sometimes name them
  // PascalCase (old SP display keys, e.g. "Kode"). Resolve case-insensitively and
  // drop rows whose value key is missing entirely — an empty option value silently
  // "selects nothing" and looks like the picker is broken (item Unit bug 2026-11-10).
  const pick = (r: any, key: string): any => {
    if (r == null) return undefined;
    if (r[key] !== undefined) return r[key];
    const lower = key.toLowerCase();
    const actual = Object.keys(r).find((k) => k.toLowerCase() === lower);
    return actual ? r[actual] : undefined;
  };

  const mapRows = (rows: any[]): RowOption[] =>
    (rows || [])
      .filter(filter ?? (() => true))
      .map((r: any) => {
        const raw = pick(r, valueKey);
        if (raw === undefined || raw === null || raw === "") return null;
        const opt: RowOption = { value: String(raw), label: String(pick(r, labelKey) ?? raw) };
        labelCache.current.set(opt.value, opt.label);
        return opt;
      })
      .filter((o): o is RowOption => o !== null);

  const doFetch = async (q: string) => {
    const my = ++seq.current;
    setLoading(true);
    setFetchError("");
    try {
      const data = await api(fetchPath, {
        query: { field2: "AllAktif", ...extraQuery, q1: q, page: 1, page_size: pageSize },
      });
      if (my !== seq.current) return; // a newer keystroke already won
      setOptions(mapRows(data.rows));
      setSearched(true);
      setHighlight(0);
    } catch (e: any) {
      if (my === seq.current) {
        setOptions([]);
        setSearched(true);
        // surface WHY the list is empty (403 module ACL, network, ...) instead
        // of a bare "Tidak ditemukan" that reads like "no such master data"
        setFetchError(e?.message || "Gagal memuat daftar");
      }
    } finally {
      if (my === seq.current) setLoading(false);
    }
  };

  // Prefill: value isn't among fetched rows -> resolve its label once (q1=value),
  // cache it, show raw value if nothing matches.
  useEffect(() => {
    if (!value) {
      setResolved(null);
      return;
    }
    if (picked && picked.value === value) return;
    const cached = labelCache.current.get(value);
    if (cached !== undefined) {
      setResolved({ value, label: cached });
      return;
    }
    setResolved(null); // no stale label while the resolve is in flight
    const my = ++resolveSeq.current;
    let cancelled = false;
    (async () => {
      try {
        const data = await api(fetchPath, {
          query: { field2: "AllAktif", ...extraQuery, q1: value, page: 1, page_size: pageSize },
        });
        if (cancelled || my !== resolveSeq.current) return;
        const hit = (data.rows || []).find((r: any) => String(pick(r, valueKey)) === value);
        const hint = initialLabelRef.current != null && String(initialLabelRef.current) !== ""
          ? String(initialLabelRef.current)
          : undefined;
        const label = hit
          ? String(pick(hit, labelKey) ?? pick(hit, valueKey) ?? "")
          : hint;
        if (label !== undefined) {
          labelCache.current.set(value, label);
          setResolved({ value, label });
        }
        // else: trigger falls back to the raw value
      } catch {
        // network hiccup: keep showing the raw value
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, fetchPath]);

  const openPanel = () => {
    if (disabled || open) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setTerm("");
    setSearched(false);
    setMounted(true);
    setOpen(true);
    doFetch(""); // top-N of the source, before any typing
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
  };

  const closePanel = () => {
    if (!open) return;
    setOpen(false);
    setVisible(false);
    if (debounceTimer.current) {
      clearTimeout(debounceTimer.current);
      debounceTimer.current = null;
    }
    seq.current++; // drop any in-flight response for this closed panel
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setMounted(false);
    }, 150);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) closePanel();
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-opt-index="${highlight}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [open, highlight]);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
      if (debounceTimer.current) clearTimeout(debounceTimer.current);
    },
    []
  );

  const commit = (opt: RowOption) => {
    setPicked({ value: opt.value, label: opt.label });
    labelCache.current.set(opt.value, opt.label);
    onChange(opt.value);
    closePanel();
    triggerRef.current?.focus(); // keep focus in the control after picking
  };

  const onSearchKeyDown = (e: React.KeyboardEvent) => {
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (options.length) setHighlight((h) => (h + 1) % options.length);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (options.length) setHighlight((h) => (h - 1 + options.length) % options.length);
        break;
      case "Enter":
        e.preventDefault();
        if (options[highlight]) commit(options[highlight]);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation(); // don't let an enclosing Dialog close too
        closePanel();
        triggerRef.current?.focus();
        break;
      case "Tab":
        closePanel();
        break;
    }
  };

  const onSearchChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const q = e.target.value;
    setTerm(q);
    if (debounceTimer.current) clearTimeout(debounceTimer.current); // latest keystroke wins
    debounceTimer.current = setTimeout(() => doFetch(q), debounceMs);
  };

  const labelOf = (v: string): string | undefined =>
    (picked && picked.value === v ? picked.label : undefined) ??
    (resolved && resolved.value === v ? resolved.label : undefined) ??
    options.find((o) => o.value === v)?.label ??
    (initialLabel && String(initialLabel) !== "" ? String(initialLabel) : undefined) ??
    (labelCache.current.has(v) ? labelCache.current.get(v) : undefined);

  const label = value ? labelOf(value) : undefined;
  const triggerText = value ? (label ? `${label} (${value})` : value) : "";

  const onTriggerKeyDown = (e: React.KeyboardEvent) => {
    if (disabled || open) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPanel();
    }
  };

  return (
    <div ref={rootRef} className={`relative inline-block align-top ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        onClick={() => (open ? closePanel() : openPanel())}
        onKeyDown={onTriggerKeyDown}
        className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${open ? "ring-2 ring-brand-500" : ""}`}
      >
        <span className={`truncate ${triggerText ? "" : "text-slate-400"}`}>{triggerText || placeholder}</span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>

      {mounted && (
        <div
          ref={listRef}
          role="listbox"
          className={`absolute left-0 top-full z-[70] mt-1 max-h-80 min-w-full overflow-auto rounded-lg border border-slate-200 bg-white pb-1 shadow-lg transition duration-150 ease-out ${
            visible ? "translate-y-0 scale-100 opacity-100" : "-translate-y-1 scale-95 opacity-0"
          }`}
        >
          <div className="sticky top-0 z-10 border-b border-slate-100 bg-white p-2">
            <div className="relative">
              <Search size={14} className="absolute left-2.5 top-2.5 text-slate-400" />
              <Input
                autoFocus
                value={term}
                onChange={onSearchChange}
                onKeyDown={onSearchKeyDown}
                placeholder="Ketik untuk mencari…"
                className="w-full py-1.5 pl-8"
              />
            </div>
          </div>

          {loading && (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-slate-400">
              <Loader2 size={14} className="animate-spin" /> Memuat…
            </div>
          )}
          {!loading && options.length === 0 && (
            <div className={`px-3 py-3 text-sm ${fetchError ? "text-red-600" : "text-slate-400"}`}>
              {fetchError || (searched ? "Tidak ditemukan" : "Ketik untuk mencari…")}
            </div>
          )}
          {options.map((opt, i) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={`${opt.value}-${i}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                data-opt-index={i}
                onMouseEnter={() => setHighlight(i)}
                onClick={() => commit(opt)}
                className={`flex w-full items-center justify-between gap-2 whitespace-nowrap px-3 py-2 text-left text-sm ${
                  highlight === i ? "bg-slate-50 text-slate-900" : "text-slate-700"
                }`}
              >
                <span className="truncate">
                  {opt.label}
                  {opt.label !== opt.value && <span className="text-slate-400"> ({opt.value})</span>}
                </span>
                {isSelected && <Check size={14} className="shrink-0 text-brand-600" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
