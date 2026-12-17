"use client";

import { Calendar, Check, ChevronDown, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Children, isValidElement, useEffect, useMemo, useRef, useState } from "react";

export function Button({
  children,
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
}) {
  const variants = {
    primary: "bg-brand-600 text-white hover:bg-brand-700 disabled:bg-slate-300",
    secondary: "bg-white border border-slate-300 text-slate-700 hover:bg-slate-50",
    danger: "bg-red-600 text-white hover:bg-red-700",
    ghost: "text-slate-600 hover:bg-slate-100",
  };
  const sizes = { sm: "px-2 py-1 text-xs", md: "px-3.5 py-2 text-sm" };
  return (
    <button
      className={`rounded-md font-medium transition-colors disabled:cursor-not-allowed ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input({ className = "", ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand-500 ${className}`}
      {...props}
    />
  );
}

type SelectOptionNode = { value: string; label: React.ReactNode; disabled: boolean };
type SelectSection = { label: string | null; options: SelectOptionNode[] };

function optionFrom(el: React.ReactElement): SelectOptionNode {
  const p = el.props as { value?: string | number | boolean; disabled?: boolean | string; children?: React.ReactNode };
  return {
    // <option value={123}> or <option>text</option> (no value attr) behave like the DOM: value falls back to the text/label
    value: p.value === undefined || p.value === true ? "" : String(p.value),
    label: p.children,
    disabled: p.disabled === true || p.disabled === "" || p.disabled === "true",
  };
}

function optionText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(optionText).join("");
  return "";
}

function parseSelectChildren(children: React.ReactNode): SelectSection[] {
  const sections: SelectSection[] = [];
  const ensureUngrouped = () => {
    if (sections.length === 0 || sections[sections.length - 1].label !== null) {
      sections.push({ label: null, options: [] });
    }
    return sections[sections.length - 1];
  };
  Children.forEach(children, (child) => {
    if (!isValidElement(child)) return;
    if (child.type === "optgroup") {
      const group = child.props as { label?: string; children?: React.ReactNode };
      const section: SelectSection = { label: group.label ?? null, options: [] };
      Children.forEach(group.children, (sub) => {
        if (isValidElement(sub) && sub.type === "option") section.options.push(optionFrom(sub));
      });
      if (section.options.length > 0) sections.push(section);
    } else if (child.type === "option") {
      ensureUngrouped().options.push(optionFrom(child));
    }
  });
  return sections;
}

export function Select({
  className = "",
  children,
  value,
  defaultValue,
  onChange,
  name,
  disabled = false,
}: React.SelectHTMLAttributes<HTMLSelectElement>) {
  const sections = useMemo(() => parseSelectChildren(children), [children]);
  const options = useMemo(() => sections.flatMap((s) => s.options), [sections]);

  const isControlled = value !== undefined && value !== null;
  const [internalValue, setInternalValue] = useState<string>(() => (defaultValue !== undefined ? String(defaultValue) : ""));
  const current = String(isControlled ? value : internalValue);

  const [mounted, setMounted] = useState(false); // panel is in the DOM (animating in or out)
  const [open, setOpen] = useState(false); // interactive (not closing)
  const [visible, setVisible] = useState(false); // drives enter/exit animation
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flatIndex = (v: string) => {
    let i = 0;
    for (const s of sections) {
      for (const o of s.options) {
        if (o.value === v) return i;
        i++;
      }
    }
    return -1;
  };

  const openPanel = () => {
    if (disabled || open) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    const sel = flatIndex(current);
    setHighlight(sel >= 0 ? sel : 0);
    setMounted(true);
    setOpen(true);
    // animate in on the next frame so the panel first paints at scale-95/opacity-0
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
  };

  const closePanel = () => {
    if (!open) return;
    setOpen(false);
    setVisible(false);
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

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  const commit = (opt: SelectOptionNode) => {
    if (opt.disabled) return;
    if (!isControlled) setInternalValue(opt.value);
    const synthetic = {
      target: { value: opt.value, name: name ?? "" },
      currentTarget: { value: opt.value, name: name ?? "" },
    };
    onChange?.(synthetic as unknown as React.ChangeEvent<HTMLSelectElement>);
    closePanel();
  };

  const moveHighlight = (delta: number) => {
    if (options.length === 0) return;
    let i = highlight;
    for (let step = 0; step < options.length; step++) {
      i = (i + delta + options.length) % options.length;
      if (!options[i].disabled) break;
    }
    setHighlight(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openPanel();
      }
      return;
    }
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        moveHighlight(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        moveHighlight(-1);
        break;
      case "Home":
        e.preventDefault();
        setHighlight(Math.max(0, options.findIndex((o) => !o.disabled)));
        break;
      case "End": {
        e.preventDefault();
        for (let i = options.length - 1; i >= 0; i--) if (!options[i].disabled) { setHighlight(i); break; }
        break;
      }
      case "Enter":
      case " ":
        e.preventDefault();
        if (options[highlight]) commit(options[highlight]);
        break;
      case "Escape":
        e.preventDefault();
        e.stopPropagation(); // don't let an enclosing Dialog close too
        closePanel();
        break;
      case "Tab":
        closePanel();
        break;
    }
  };

  const selectedOption = options.find((o) => o.value === current) ?? null;
  const triggerLabel = selectedOption
    ? selectedOption.label
    : options.find((o) => o.value === "")?.label ?? "";

  let idx = -1;

  return (
    <div ref={rootRef} className={`relative inline-block align-top ${className}`}>
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        onClick={() => (open ? closePanel() : openPanel())}
        onKeyDown={onKeyDown}
        className={`flex w-full items-center justify-between gap-2 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${open ? "ring-2 ring-brand-500" : ""}`}
      >
        <span className="truncate">{triggerLabel}</span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform duration-150 ${open ? "rotate-180" : ""}`} />
      </button>

      {mounted && (
        <div
          ref={listRef}
          role="listbox"
          className={`absolute left-0 top-full z-[70] mt-1 max-h-60 min-w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg transition duration-150 ease-out ${
            visible ? "translate-y-0 scale-100 opacity-100" : "-translate-y-1 scale-95 opacity-0"
          }`}
        >
          {sections.map((section, si) => (
            <div key={si}>
              {section.label !== null && (
                <div className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-slate-400">{section.label}</div>
              )}
              {section.options.map((opt) => {
                idx++;
                const myIdx = idx;
                const isSelected = opt.value === current;
                return (
                  <button
                    key={`${myIdx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-opt-index={myIdx}
                    disabled={opt.disabled}
                    onMouseEnter={() => !opt.disabled && setHighlight(myIdx)}
                    onClick={() => commit(opt)}
                    className={`flex w-full items-center justify-between gap-2 whitespace-nowrap px-3 py-2 text-left text-sm ${
                      opt.disabled
                        ? "cursor-not-allowed text-slate-300"
                        : highlight === myIdx
                          ? "bg-slate-50 text-slate-900"
                          : "text-slate-700"
                    }`}
                  >
                    <span className="truncate">{opt.label || optionText(opt.label)}</span>
                    {isSelected && <Check size={14} className="shrink-0 text-brand-600" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---- DatePicker ----
// Replaces <Input type="date">: trigger looks like Input, value/onChange speak
// ISO "yyyy-mm-dd" strings ("" = unset) so it is a drop-in swap at every call
// site. Panel uses the same fade/scale animation, z-[70], outside-click and Esc
// close behavior as the custom Select above. Formatting is done by hand (id-ID
// short month names) so SSR markup and client render can never diverge.

const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const WEEKDAYS_ID = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

function parseISODate(s: string): { y: number; m: number; d: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

function isoOf(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function shiftMonth(y: number, m: number, delta: number): { y: number; m: number } {
  const t = y * 12 + (m - 1) + delta;
  return { y: Math.floor(t / 12), m: (t % 12) + 1 };
}

function fmtDateID(p: { y: number; m: number; d: number }): string {
  return `${p.d} ${MONTHS_ID[p.m - 1]} ${p.y}`; // e.g. "8 Nov 2026"
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Pilih tanggal",
  disabled = false,
  min,
  max,
  allowClear = true,
  className = "",
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  disabled?: boolean;
  min?: string; // inclusive ISO lower bound
  max?: string; // inclusive ISO upper bound
  allowClear?: boolean;
  className?: string;
}) {
  const [mounted, setMounted] = useState(false); // panel in the DOM (animating in or out)
  const [open, setOpen] = useState(false);
  const [visible, setVisible] = useState(false); // drives enter/exit animation
  const [view, setView] = useState(() => {
    const p = parseISODate(value ?? "");
    const t = new Date();
    return { y: p?.y ?? t.getFullYear(), m: p?.m ?? t.getMonth() + 1 };
  });
  const rootRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Panel is wider than the trigger on purpose (Odoo behaviour — the month
  // grid shouldn't be squeezed to the field's width). It anchors left-0 /
  // top-full by default, but flips to right-0 near the right viewport edge
  // and opens upward near the bottom edge, so it is never clipped (the
  // 2026-11-21 complaint: calendar cut off at the screen edge).
  const [place, setPlace] = useState<{ side: "left" | "right"; up: boolean }>({
    side: "left",
    up: false,
  });

  // Re-center the panel when the form prefill changes the value from outside
  useEffect(() => {
    const p = parseISODate(value ?? "");
    if (p) setView({ y: p.y, m: p.m });
  }, [value]);

  const openPanel = () => {
    if (disabled || open) return;
    if (closeTimer.current) clearTimeout(closeTimer.current);
    const p = parseISODate(value ?? "");
    if (p) setView({ y: p.y, m: p.m });
    const el = rootRef.current;
    if (el) {
      const r = el.getBoundingClientRect();
      const PANEL_W = 330, PANEL_H = 330, EDGE = 8;
      const overflowsRight = r.right + PANEL_W > window.innerWidth - EDGE;
      const fitsLeft = r.left - PANEL_W >= EDGE;
      const up =
        r.bottom + PANEL_H > window.innerHeight - EDGE && r.top - PANEL_H >= EDGE;
      setPlace({ side: overflowsRight && fitsLeft ? "right" : "left", up });
    }
    setMounted(true);
    setOpen(true);
    requestAnimationFrame(() => requestAnimationFrame(() => setVisible(true)));
  };

  const closePanel = () => {
    if (!open) return;
    setOpen(false);
    setVisible(false);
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
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); // don't let an enclosing Dialog close too
      closePanel();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => { if (closeTimer.current) clearTimeout(closeTimer.current); }, []);

  const pick = (iso: string) => {
    onChange(iso);
    closePanel();
  };

  // Invalid min/max bounds are ignored rather than breaking the grid
  const minISO = min && parseISODate(min) ? min : undefined;
  const maxISO = max && parseISODate(max) ? max : undefined;

  const today = new Date();
  const todayISO = isoOf(today.getFullYear(), today.getMonth() + 1, today.getDate());

  // 6x7 grid, Sunday-first, days of neighbouring months shown but dimmed
  const firstDow = new Date(view.y, view.m - 1, 1).getDay();
  const cells: { y: number; m: number; d: number; dim: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const dt = new Date(view.y, view.m - 1, 1 - firstDow + i); // JS Date normalizes across months
    cells.push({
      y: dt.getFullYear(),
      m: dt.getMonth() + 1,
      d: dt.getDate(),
      dim: dt.getMonth() !== view.m - 1,
    });
  }

  const parsed = parseISODate(value ?? "");
  const triggerText = parsed ? fmtDateID(parsed) : value; // unparseable value shows raw

  const iconBtn = "rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700";

  return (
    <div ref={rootRef} className={`relative inline-block align-top ${className}`}>
      <button
        type="button"
        aria-disabled={disabled || undefined}
        disabled={disabled}
        onClick={() => (open ? closePanel() : openPanel())}
        className={`flex w-full items-center gap-2 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 py-2 text-left text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-brand-500 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400 ${open ? "ring-2 ring-brand-500" : ""}`}
      >
        <Calendar size={15} className="shrink-0 text-slate-400" />
        {triggerText ? (
          <span className="truncate">{triggerText}</span>
        ) : (
          <span className="truncate text-slate-400">{placeholder}</span>
        )}
      </button>

      {mounted && (
        <div
          className={`absolute z-[70] w-max min-w-full overflow-hidden rounded-lg border border-slate-200 bg-white px-1 py-1 shadow-lg transition duration-150 ease-out ${
            place.side === "right" ? "right-0" : "left-0"
          } ${place.up ? "bottom-full mb-1" : "top-full mt-1"} ${
            visible
              ? "translate-y-0 scale-100 opacity-100"
              : place.up
                ? "translate-y-1 scale-95 opacity-0"
                : "-translate-y-1 scale-95 opacity-0"
          }`}
        >
          <div className="flex items-center justify-between px-1.5 pb-1">
            <div className="flex items-center">
              <button type="button" aria-label="Tahun sebelumnya" className={iconBtn} onClick={() => setView(shiftMonth(view.y, view.m, -12))}>
                <ChevronFirst size={15} />
              </button>
              <button type="button" aria-label="Bulan sebelumnya" className={iconBtn} onClick={() => setView(shiftMonth(view.y, view.m, -1))}>
                <ChevronLeft size={15} />
              </button>
            </div>
            <div className="text-sm font-semibold text-slate-700">
              {MONTHS_ID[view.m - 1]} {view.y}
            </div>
            <div className="flex items-center">
              <button type="button" aria-label="Bulan berikutnya" className={iconBtn} onClick={() => setView(shiftMonth(view.y, view.m, 1))}>
                <ChevronRight size={15} />
              </button>
              <button type="button" aria-label="Tahun berikutnya" className={iconBtn} onClick={() => setView(shiftMonth(view.y, view.m, 12))}>
                <ChevronLast size={15} />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 px-1">
            {WEEKDAYS_ID.map((w) => (
              <div key={w} className="py-1 text-center text-[11px] font-medium text-slate-400">{w}</div>
            ))}
          </div>

          <div className="grid grid-cols-7 p-1">
            {cells.map((c) => {
              const iso = isoOf(c.y, c.m, c.d);
              const out = (minISO !== undefined && iso < minISO) || (maxISO !== undefined && iso > maxISO);
              const sel = !!value && iso === value;
              const isToday = iso === todayISO;
              const tone = sel
                ? "bg-brand-600 font-medium text-white"
                : out
                  ? "cursor-not-allowed text-slate-300"
                  : c.dim
                    ? "text-slate-400 hover:bg-slate-100"
                    : "text-slate-700 hover:bg-brand-50 hover:text-brand-700";
              return (
                <button
                  key={iso}
                  type="button"
                  disabled={out}
                  onClick={() => pick(iso)}
                  className={`m-0.5 flex h-8 w-10 items-center justify-center rounded-md text-sm transition-colors ${tone} ${
                    isToday && !sel ? "ring-1 ring-brand-500" : ""
                  }`}
                >
                  {c.d}
                </button>
              );
            })}
          </div>

          {allowClear && value && (
            <div className="border-t border-slate-100 px-2 pb-0.5 pt-1.5">
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  closePanel();
                }}
                className="text-xs text-slate-500 hover:text-slate-700"
              >
                Kosongkan
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function Field({ label, required, children }: { label: string; required?: boolean; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="block text-xs font-medium text-slate-600 mb-1">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
    </label>
  );
}

export function Badge({ tone, children }: { tone: "green" | "red" | "amber" | "slate"; children: React.ReactNode }) {
  const tones = {
    green: "bg-green-100 text-green-700",
    red: "bg-red-100 text-red-700",
    amber: "bg-amber-100 text-amber-700",
    slate: "bg-slate-100 text-slate-600",
  };
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${tones[tone]}`}>{children}</span>;
}

export function StatusBadges({ row }: { row: Record<string, any> }) {
  const otor = Number(row.status_otorisasi ?? 0);
  const aktif = Number(row.status_aktif ?? 1);
  return (
    <div className="flex gap-1">
      {otor === 1 ? <Badge tone="green">Otorisasi</Badge> : <Badge tone="amber">Belum Otorisasi</Badge>}
      {aktif === 0 && <Badge tone="red">Nonaktif</Badge>}
    </div>
  );
}

export function Dialog({
  open,
  onClose,
  title,
  children,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-slate-900/40 p-4 overflow-y-auto" onClick={onClose}>
      <div
        className={`bg-white rounded-xl shadow-xl w-full ${wide ? "max-w-3xl" : "max-w-lg"} my-8`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <h2 className="font-semibold text-slate-800">{title}</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// IDR currency display, e.g. -1234567.5 -> "-Rp 1.234.567,5".
export function formatIDR(value: any): string {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return String(value);
  const abs = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(Math.abs(n));
  return `${n < 0 ? "-" : ""}Rp ${abs}`;
}

// Kolom bernilai uang berdasarkan nama kolomnya (snake_case dari SP display).
// Sengaja tidak memasukkan "discount_percent"/"vat" (%) dan "balance_qty" (qty).
const MONEY_KEY =
  /(?:^|_)(?:price|amount|nominal|nilai|saldo|biaya|ongkir|ongkos|harga|tarif|cost|debit|credit|paid|payment|outstanding|budget|grand_total|subtotal|sub_total|total_vat|vat_total|ppn)(?:_|$)|(?:^|_)(?:balance|value)$/;

function isMoneyKey(key?: string): boolean {
  return !!key && MONEY_KEY.test(key.toLowerCase());
}

export function formatCell(value: any, key?: string): string {
  if (value === null || value === undefined || value === "") return "";
  if (isMoneyKey(key) && (typeof value === "number" || (typeof value === "string" && /^-?\d+(\.\d+)?$/.test(value)))) {
    return formatIDR(value);
  }
  if (typeof value === "number") {
    if (!Number.isInteger(value)) return value.toLocaleString("id-ID", { maximumFractionDigits: 2 });
    return value.toLocaleString("id-ID");
  }
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value)) return value.slice(0, 10);
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return value.slice(0, 16);
  return String(value);
}
