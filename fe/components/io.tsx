"use client";

// Import/Export toolbar for every registered list (be/app/routers/io.py).
// Import = dry-run first: upload xlsx -> "Validasi" shows per-row verdicts
// (BARU / UPDATE / ERROR + pesan) BEFORE anything is written; the insert vs
// update behavior is the checklist here, the file never touches the DB until
// "Import" commits the preview token.

import { Download, FileUp, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { api, apiBlob, apiUpload, saveBlob } from "@/lib/api";
import { Badge, Button, Dialog, formatCell } from "@/components/ui";

function slug(s: string) {
  return s.replace(/^\/+/, "").replace(/[^a-zA-Z0-9]+/g, "_");
}

async function downloadXlsx(path: string, query: Record<string, string | undefined>, name: string) {
  const blob = await apiBlob(path, { query });
  saveBlob(blob, `${name}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

const ACTION_LABEL: Record<string, { text: string; tone: "green" | "amber" | "red" | "slate" }> = {
  insert: { text: "BARU", tone: "green" },
  update: { text: "UPDATE", tone: "amber" },
  skip: { text: "LEWAT", tone: "slate" },
  error: { text: "ERROR", tone: "red" },
};

export function ImportPreviewTable({ rows }: { rows: any[] }) {
  return (
    <div className="max-h-72 overflow-y-auto border border-slate-200 rounded">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-slate-50">
          <tr className="text-left text-xs uppercase text-slate-500 border-b border-slate-200">
            <th className="px-2 py-2">Baris</th>
            <th className="px-2 py-2">ID</th>
            <th className="px-2 py-2">Aksi</th>
            <th className="px-2 py-2">Pesan</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.n} className="border-b border-slate-100">
              <td className="px-2 py-1.5 text-slate-500">{r.n}</td>
              <td className="px-2 py-1.5 font-mono">{formatCell(r.id)}</td>
              <td className="px-2 py-1.5">
                <Badge tone={ACTION_LABEL[r.action]?.tone ?? "slate"}>
                  {ACTION_LABEL[r.action]?.text ?? r.action}
                </Badge>
              </td>
              <td className="px-2 py-1.5 text-xs text-red-600">{(r.messages || []).join("; ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ImportDialog({
  open,
  onClose,
  apiPath,
  label,
  onImported,
  previewPath = "/io/preview",
  commitPath = "/io/commit",
  modesEnabled = true, // checklist insert/update — journals hide this (insert-only + skip guard)
  templatePath, // GET-blob template download; undefined = no button
}: {
  open: boolean;
  onClose: () => void;
  apiPath: string;
  label: string;
  onImported: () => void;
  previewPath?: string;
  commitPath?: string;
  modesEnabled?: boolean;
  templatePath?: string;
}) {
  const [insertMode, setInsertMode] = useState(true);
  const [updateMode, setUpdateMode] = useState(false);
  const [fileName, setFileName] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [commitMsg, setCommitMsg] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setFile(null);
    setFileName("");
    setPreview(null);
    setError("");
    setCommitMsg("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const template = async () => {
    if (!templatePath) return;
    setError("");
    try {
      const blob = await apiBlob(templatePath, { query: { path: apiPath } });
      saveBlob(blob, `template_${slug(apiPath)}.xlsx`);
    } catch (e: any) {
      setError(e.message);
    }
  };

  const validate = async () => {
    if (!file) return setError("Pilih file (.xlsx atau .csv) dulu.");
    if (!insertMode && !updateMode) return setError("Centang minimal satu mode: tambah baru / perbarui.");
    setBusy(true);
    setError("");
    setPreview(null);
    setCommitMsg("");
    try {
      const form = new FormData();
      form.set("path", apiPath);
      form.set("mode_insert", insertMode ? "1" : "0");
      form.set("mode_update", updateMode ? "1" : "0");
      form.set("file", file, file.name);
      setPreview(await apiUpload(previewPath, form));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const commit = async () => {
    if (!preview?.token) return;
    setBusy(true);
    setError("");
    try {
      const res = await api(commitPath, { method: "POST", body: { token: preview.token } });
      const bad = (res.rows || []).filter((r: any) => !r.ok);
      setCommitMsg(`${res.message}${bad.length
        ? ` — ${bad.map((r: any) => `${r.entry ? `entri ${r.entry}` : `baris ${r.n}`}: ${r.pesan}`).join(" | ")}`
        : ""}`);
      setPreview(null);
      onImported();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const okCount = preview
    ? (preview.summary.insert ?? 0) + (preview.summary.update ?? 0)
    : 0;

  return (
    <Dialog open={open} onClose={() => { reset(); onClose(); }} title={`Import ${label}`} wide>
      <div className="flex flex-wrap items-center gap-4 mb-4">
        {modesEnabled ? (
          <>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={insertMode} onChange={(e) => { setInsertMode(e.target.checked); setPreview(null); }} />
              Tambah baru (insert)
            </label>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" checked={updateMode} onChange={(e) => { setUpdateMode(e.target.checked); setPreview(null); }} />
              Perbarui yang sudah ada (update)
            </label>
          </>
        ) : (
          <p className="text-sm text-slate-500">
            Jurnal hanya insert + guard anti dobel-posting: baris yang sudah pernah diposting otomatis
            <b> dilewati</b>, jurnal posted tidak pernah diubah lewat import.
          </p>
        )}
        {templatePath && (
          <Button size="sm" variant="secondary" onClick={template}>
            <Download size={13} className="inline -mt-0.5 mr-1" /> Template Excel
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.csv"
          className="text-sm"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setFileName(e.target.files?.[0]?.name ?? "");
            setPreview(null);
            setError("");
            setCommitMsg("");
          }}
        />
        <Button onClick={validate} disabled={busy || !file}>
          <Upload size={14} className="inline -mt-0.5 mr-1" />
          {busy ? "Memproses..." : "Validasi Dulu (belum disimpan)"}
        </Button>
      </div>
      <p className="text-xs text-slate-400 mb-3 -mt-1">
        Format .xlsx atau .csv. CSV: pemisah koma atau titik-koma (export Excel Indonesia),
        baris 1 wajib header kolom.
      </p>

      {preview && (
        <>
          <p className="text-sm text-slate-600 mb-2">
            Hasil validasi: <b>{preview.summary.insert ?? 0}</b> baru
            {(preview.summary.update ?? 0) > 0 && <> , <b>{preview.summary.update}</b> update</>}
            {(preview.summary.skip ?? 0) > 0 && <> , <b>{preview.summary.skip}</b> dilewati</>} ,{" "}
            <b className="text-red-600">{preview.summary.error ?? 0}</b> error.
            {preview.unknown_columns?.length ? ` Kolom tak dikenal diabaikan: ${preview.unknown_columns.join(", ")}.` : ""}
            {preview.ignored_columns?.length ? ` Kolom sistem dari file tidak diimpor: ${preview.ignored_columns.join(", ")}.` : ""}
            {" "}Data belum masuk — klik Import untuk menyimpan.
          </p>
          <ImportPreviewTable rows={preview.rows} />
        </>
      )}

      {commitMsg && (
        <p className="text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded p-2 mt-3">{commitMsg}</p>
      )}
      {error && <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-2 mt-3">{error}</p>}

      <div className="flex justify-end gap-2 mt-4">
        <Button variant="secondary" onClick={() => { reset(); onClose(); }}>Tutup</Button>
        <Button onClick={commit} disabled={busy || okCount === 0}>
          <FileUp size={14} className="inline -mt-0.5 mr-1" /> Import {okCount || ""} baris
        </Button>
      </div>
    </Dialog>
  );
}

export function IoButtons({
  apiPath,
  label,
  query = {},
  allowImport = true,
  onImported,
}: {
  apiPath: string; // list API path, e.g. "/items" — same key as the BE registry
  label: string;
  query?: Record<string, string | undefined>; // extra filters forwarded to export
  allowImport?: boolean;
  onImported: () => void;
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [err, setErr] = useState("");
  return (
    <>
      {err && <span className="text-xs text-red-600">{err}</span>}
      <Button
        variant="secondary"
        onClick={async () => {
          setErr("");
          try {
            await downloadXlsx("/io/export", { path: apiPath, ...query }, slug(apiPath));
          } catch (e: any) {
            setErr(e.message);
          }
        }}
      >
        <Download size={14} className="inline -mt-0.5 mr-1" /> Export
      </Button>
      {allowImport && (
        <Button variant="secondary" onClick={() => setImportOpen(true)}>
          <FileUp size={14} className="inline -mt-0.5 mr-1" /> Import
        </Button>
      )}
      {allowImport && (
        <ImportDialog
          open={importOpen}
          onClose={() => setImportOpen(false)}
          apiPath={apiPath}
          label={label}
          onImported={onImported}
        />
      )}
    </>
  );
}
