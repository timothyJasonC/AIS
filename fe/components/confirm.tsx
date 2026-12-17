"use client";

// In-app confirmation modal — replaces the ugly native window.confirm()
// everywhere. Usage: `await confirmAction({ title, message, confirmLabel,
// danger })` from any async handler; <GlobalConfirm/> is mounted once in
// app/(app)/layout.tsx and owns the dialog. If no provider is mounted (e.g.
// the login screen) we fall back to native confirm so nothing silently no-ops.

import { useEffect, useState } from "react";
import { AlertTriangle, HelpCircle } from "lucide-react";
import { Button, Dialog } from "./ui";

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean; // destructive action -> red confirm button
}

type Listener = (opts: ConfirmOptions, resolve: (v: boolean) => void) => void;

let listener: Listener | null = null;

export function confirmAction(opts: ConfirmOptions): Promise<boolean> {
  if (!listener) return Promise.resolve(window.confirm(opts.message));
  return new Promise((resolve) => listener?.(opts, resolve));
}

export function GlobalConfirm() {
  const [state, setState] = useState<{ opts: ConfirmOptions; resolve: (v: boolean) => void } | null>(null);

  useEffect(() => {
    listener = (opts, resolve) => setState({ opts, resolve });
    return () => {
      listener = null;
    };
  }, []);

  // Esc / backdrop / close all answer "Batal"
  const close = (v: boolean) => {
    const s = state;
    setState(null);
    s?.resolve(v);
  };

  const opts = state?.opts;
  return (
    <Dialog open={state !== null} onClose={() => close(false)} title={opts?.title ?? "Konfirmasi"}>
      <div className="flex gap-3">
        <span
          className={`mt-0.5 shrink-0 ${opts?.danger ? "text-red-500" : "text-brand-600"}`}
        >
          {opts?.danger ? <AlertTriangle size={20} /> : <HelpCircle size={20} />}
        </span>
        <p className="text-sm text-slate-700 whitespace-pre-line">{opts?.message}</p>
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => close(false)}>
          Batal
        </Button>
        <Button variant={opts?.danger ? "danger" : "primary"} onClick={() => close(true)}>
          {opts?.confirmLabel ?? "Ya, lanjutkan"}
        </Button>
      </div>
    </Dialog>
  );
}
