"use client";
import { useRef, useState } from "react";
import Portal from "@/components/ui/Portal";

type ImportType = "deposit" | "withdrawal" | "pnl" | "open_trades" | "trades";

// Date format used in all templates: "30 Nov 2026, 07:35"
// Since this contains a comma, those cells are quoted in the CSV.
const TABS: { key: ImportType; label: string; cols: string[]; sample: string }[] = [
  {
    key: "deposit", label: "Deposit", cols: ["account_id", "amount", "note"],
    sample: "account_id,amount,note\n900001,500,Initial deposit\n900002,1200,Client deposit\n",
  },
  {
    key: "withdrawal", label: "Withdrawal", cols: ["account_id", "amount", "note"],
    sample: "account_id,amount,note\n900001,200,Client withdrawal\n900002,500,Withdrawal migration\n",
  },
  {
    key: "pnl", label: "PNL Adjust", cols: ["account_id", "amount", "note"],
    sample: "account_id,amount,note\n900001,150.50,Swap charges\n900002,-75.25,Commission adjustment\n",
  },
  {
    key: "open_trades",
    label: "Open Trades",
    cols: ["account_id", "symbol", "type", "lots", "open_price", "sl", "tp", "open_time", "commission", "swap", "note"],
    sample: `account_id,symbol,type,lots,open_price,sl,tp,open_time,commission,swap,note\n900001,XAUUSD,BUY,0.10,1920.50,1900.00,1950.00,"30 Nov 2026, 09:00",0,0,Migrated running trade\n900002,EURUSD,SELL,1.00,1.0850,1.0900,1.0800,"01 Dec 2026, 10:00",0,0,Migrated running trade\n`,
  },
  {
    key: "trades",
    label: "Closed Trades",
    cols: ["account_id", "symbol", "type", "lots", "open_price", "close_price", "sl", "tp", "open_time", "close_time", "profit", "commission", "swap", "note"],
    sample: `account_id,symbol,type,lots,open_price,close_price,sl,tp,open_time,close_time,profit,commission,swap,note\n900001,XAUUSD,BUY,0.10,1920.50,1935.00,0,0,"01 Nov 2026, 09:00","01 Nov 2026, 14:30",145.00,0,0,Migrated\n900002,EURUSD,SELL,1.00,1.0850,1.0820,0,0,"02 Nov 2026, 10:00","02 Nov 2026, 11:00",30.00,0,-1.50,Migrated\n`,
  },
];

function downloadTemplate(tab: typeof TABS[0]) {
  const blob = new Blob([tab.sample], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `bulk-${tab.key}-template.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// RFC-4180 CSV parser — handles quoted fields that contain commas (e.g. "30 Nov 2026, 07:35")
function splitCSVLine(line: string): string[] {
  const result: string[] = [];
  let cur = "", inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
      else inQ = !inQ;
    } else if (c === ',' && !inQ) {
      result.push(cur.trim()); cur = "";
    } else {
      cur += c;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseCSV(text: string): Record<string, string>[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];
  const headers = splitCSVLine(lines[0]);
  return lines.slice(1).map((line) => {
    const vals = splitCSVLine(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, i) => { obj[h] = vals[i] ?? ""; });
    return obj;
  });
}

export default function BulkImportModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<ImportType>("deposit");
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [fileName, setFileName] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<{ row: number; ok: boolean; error?: string }[] | null>(null);
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  const tabCfg = TABS.find((t) => t.key === tab)!;

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setResults(null);
    setErr("");
    const reader = new FileReader();
    reader.onload = (ev) => {
      const parsed = parseCSV(ev.target?.result as string);
      setRows(parsed);
    };
    reader.readAsText(file);
  }

  async function doImport() {
    if (!rows.length) { setErr("No data to import"); return; }
    setLoading(true);
    setErr("");
    setResults(null);
    try {
      const r = await fetch("/api/admin/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: tab, rows }),
      });
      const d = await r.json();
      if (!d.ok) { setErr(d.error || "Failed"); return; }
      setResults(d.results);
    } catch {
      setErr("Network error");
    } finally {
      setLoading(false);
    }
  }

  function resetFile() {
    setRows([]);
    setFileName("");
    setResults(null);
    setErr("");
    if (fileRef.current) fileRef.current.value = "";
  }

  const succeeded = results?.filter((r) => r.ok).length ?? 0;
  const failed = results?.filter((r) => !r.ok).length ?? 0;

  const inp = "w-full rounded-lg border px-3 py-2 text-sm bg-[var(--bg)] text-[var(--text)] border-[var(--border)] outline-none";
  const ovl = "fixed inset-0 z-[120] flex items-center justify-center p-6";
  const card = "ui-pop rounded-2xl border p-5 shadow-2xl bg-[var(--panel)] text-[var(--text)] border-[var(--border)] w-[680px] max-w-[95vw] max-h-[88vh] overflow-auto";

  return (
    <Portal>
      <div className={ovl} style={{ background: "rgba(0,0,0,0.5)" }} onMouseDown={onClose}>
        <div className={card} onMouseDown={(e) => e.stopPropagation()}>
          {/* Header */}
          <div className="mb-4 flex items-center justify-between">
            <div>
              <div className="text-lg font-semibold">Bulk Import</div>
              <div className="text-[11px] text-[var(--muted)]">Upload a CSV to process multiple records at once.</div>
            </div>
            <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--soft)]">
              <i className="fa-solid fa-xmark" />
            </button>
          </div>

          {/* Tabs */}
          <div className="mb-4 flex gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => { setTab(t.key); resetFile(); }}
                className="flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors"
                style={{
                  background: tab === t.key ? "var(--accent)" : "transparent",
                  color: tab === t.key ? "#fff" : "var(--muted)",
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Expected columns hint + template download */}
          <div className="mb-3 flex items-start justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--soft)] px-3 py-2 text-[11px] text-[var(--muted)]">
            <div>
              <span className="font-semibold text-[var(--text)]">Required columns: </span>
              {tabCfg.cols.join(", ")}
            </div>
            <button
              onClick={() => downloadTemplate(tabCfg)}
              className="shrink-0 flex items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 py-1 text-[11px] font-semibold transition-colors hover:bg-[var(--bg)]"
              style={{ color: "var(--accent)" }}
            >
              <i className="fa-solid fa-download" /> Template
            </button>
          </div>

          {/* Date format hint (only for trade tabs) */}
          {(tab === "open_trades" || tab === "trades") && (
            <div className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--soft)] px-3 py-2 text-[11px] text-[var(--muted)]">
              <i className="fa-solid fa-clock mr-1" style={{ color: "var(--accent)" }} />
              <span className="font-semibold text-[var(--text)]">Date format: </span>
              30 Nov 2026, 07:35 &nbsp;—&nbsp; wrap in quotes in Excel if the cell contains a comma.
            </div>
          )}

          {/* File upload */}
          <div className="mb-3 flex items-center gap-3">
            <label
              className="flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--border)] px-4 py-2 text-sm font-medium text-[var(--text)] hover:bg-[var(--soft)] transition-colors"
              style={{ background: "var(--bg)" }}
            >
              <i className="fa-solid fa-file-arrow-up text-[var(--accent)]" />
              {fileName || "Choose CSV file"}
              <input ref={fileRef} type="file" accept=".csv" className="hidden" onChange={onFile} />
            </label>
            {fileName && (
              <button onClick={resetFile} className="text-xs text-[var(--muted)] hover:text-red-500">
                <i className="fa-solid fa-times mr-1" />Clear
              </button>
            )}
          </div>

          {/* Preview */}
          {rows.length > 0 && (
            <div className="mb-4">
              <div className="mb-1 text-xs text-[var(--muted)]">{rows.length} row{rows.length !== 1 ? "s" : ""} parsed — preview (first 5):</div>
              <div className="overflow-x-auto rounded-lg border border-[var(--border)]">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="border-b border-[var(--border)] bg-[var(--soft)]">
                      {Object.keys(rows[0]).map((h) => (
                        <th key={h} className="px-2 py-1.5 text-left font-semibold text-[var(--muted)]">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((row, i) => (
                      <tr key={i} className="border-b border-[var(--border)] last:border-0">
                        {Object.values(row).map((v, j) => (
                          <td key={j} className="px-2 py-1.5 text-[var(--text)]">{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {err && <div className="mb-3 text-sm text-red-500">{err}</div>}

          {/* Results */}
          {results && (
            <div className="mb-4 rounded-lg border border-[var(--border)] p-3">
              <div className="mb-2 flex gap-4 text-sm font-semibold">
                <span style={{ color: "#16a34a" }}><i className="fa-solid fa-check mr-1" />{succeeded} succeeded</span>
                {failed > 0 && <span style={{ color: "#dc2626" }}><i className="fa-solid fa-times mr-1" />{failed} failed</span>}
              </div>
              {results.filter((r) => !r.ok).length > 0 && (
                <div className="max-h-40 overflow-y-auto space-y-1">
                  {results.filter((r) => !r.ok).map((r) => (
                    <div key={r.row} className="text-[11px] text-red-400">
                      Row {r.row}: {r.error}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-2">
            <button
              className="rounded-lg border border-[var(--border)] px-4 py-2 text-sm text-[var(--muted)]"
              onClick={onClose}
            >
              {results ? "Close" : "Cancel"}
            </button>
            {!results && (
              <button
                className="rounded-lg px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
                style={{ background: "var(--accent)" }}
                disabled={!rows.length || loading}
                onClick={doImport}
              >
                {loading ? "Importing…" : `Import ${rows.length || ""} rows`}
              </button>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}
