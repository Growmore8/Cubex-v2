"use client";
import { useEffect, useRef, useState } from "react";
import { BUY, SELL, GOLD } from "@/config/theme";
import { useDialog } from "@/components/ui/ConfirmDialog";
import Portal from "@/components/ui/Portal";

export default function KycPanel() {
  const [list, setList] = useState<any[]>([]);
  const [status, setStatus] = useState("ALL");
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [view, setView] = useState("");
  const [canVerify, setCanVerify] = useState(true);
  // context menu
  const [menu, setMenu] = useState<{ p: any; x: number; y: number } | null>(null);
  // upload dialog
  const [uploadFor, setUploadFor] = useState<{ accountId: string; login: string } | null>(null);
  const [uploadFront, setUploadFront] = useState<File | null>(null);
  const [uploadBack, setUploadBack] = useState<File | null>(null);
  const [uploadType, setUploadType] = useState("Passport");
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadErr, setUploadErr] = useState("");
  // direct verify dialog
  const [verifyFor, setVerifyFor] = useState<{ accountId: string; login: string; name: string } | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifyErr, setVerifyErr] = useState("");
  const { prompt, confirm, node } = useDialog();
  const menuRef = useRef<HTMLDivElement>(null);

  async function load() {
    const r = await fetch("/api/admin/kyc").then((x) => x.json()).catch(() => ({ ok: false }));
    if (r.ok) { setList(r.docs || r.documents || r.kyc || []); setCanVerify(r.canVerify !== false); }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (!menu) return;
    const handler = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null); };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menu]);

  function g(p: any, keys: string[], d: any) { for (const k of keys) { if (p[k] != null && p[k] !== "") return p[k]; } return d; }
  function name(p: any) { return g(p, ["name", "clientName", "accountName"], (p.account && p.account.name) || "-"); }
  function login(p: any) { return (p.account && p.account.login) || g(p, ["accountLogin", "login"], ""); }
  function email(p: any) { return g(p, ["email"], (p.account && p.account.email) || ""); }
  function docType(p: any) { return g(p, ["docType", "type", "documentType"], "ID"); }
  function st(p: any) { return String(g(p, ["status", "state"], "PENDING")).toUpperCase(); }
  function front(p: any) { return g(p, ["frontUrl", "front", "fileFront", "documentFront", "fileUrl", "url", "imageUrl"], ""); }
  function back(p: any) { return g(p, ["backUrl", "back", "fileBack", "documentBack"], ""); }
  function when(p: any) { const v = g(p, ["createdAt", "date", "submittedAt", "created"], null); return v ? new Date(v).toLocaleString() : ""; }
  function reviewed(p: any) { const v = g(p, ["reviewedAt", "updatedAt"], null); return v ? new Date(v).toLocaleDateString() : ""; }

  async function act(p: any, action: string, note?: string) {
    setBusy(p.id + action); setErr("");
    const r = await fetch("/api/admin/kyc/" + p.id, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, note }) }).then((x) => x.json()).catch(() => ({ ok: false }));
    setBusy("");
    if (!r.ok) { setErr(r.error || "Failed"); return; }
    load();
  }
  async function doReject(p: any) {
    setMenu(null);
    const reason = await prompt({ title: "Reject KYC", message: "Reason for rejection (shown to the client)", placeholder: "e.g. document blurry / expired", confirmLabel: "Reject" });
    if (reason) act(p, "reject", reason);
  }
  async function doDelete(p: any) {
    setMenu(null);
    if (!(await confirm({ title: "Delete KYC", message: "Delete this KYC submission? The client can upload again.", danger: true }))) return;
    setErr("");
    const r = await fetch("/api/admin/kyc/" + p.id, { method: "DELETE" }).then((x) => x.json()).catch(() => ({ ok: false }));
    if (!r.ok) { setErr(r.error || "Delete failed"); return; }
    load();
  }

  function openMenu(e: React.MouseEvent, p: any) {
    e.preventDefault();
    setMenu({ p, x: e.clientX, y: e.clientY });
  }
  function openUpload(p: any) {
    setMenu(null);
    setUploadFront(null); setUploadBack(null); setUploadType("Passport"); setUploadErr("");
    setUploadFor({ accountId: p.accountId || p.id, login: login(p) });
  }
  function openDirectVerify(p: any) {
    setMenu(null);
    setVerifyErr("");
    setVerifyFor({ accountId: p.accountId || p.id, login: login(p), name: name(p) });
  }

  async function doUpload() {
    if (!uploadFor || !uploadFront) { setUploadErr("Front side is required"); return; }
    if (!uploadBack) { setUploadErr("Back side is required"); return; }
    setUploadBusy(true); setUploadErr("");
    const fd = new FormData();
    fd.append("accountId", uploadFor.accountId);
    fd.append("login", uploadFor.login);
    fd.append("docType", uploadType);
    fd.append("file", uploadFront);
    fd.append("back", uploadBack);
    const r = await fetch("/api/admin/kyc/upload", { method: "POST", body: fd }).then((x) => x.json()).catch(() => ({ ok: false }));
    setUploadBusy(false);
    if (!r.ok) { setUploadErr(r.error || "Upload failed"); return; }
    setUploadFor(null);
    load();
  }

  async function doDirectVerify() {
    if (!verifyFor) return;
    setVerifyBusy(true); setVerifyErr("");
    const r = await fetch("/api/admin/kyc/direct", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accountId: verifyFor.accountId }) }).then((x) => x.json()).catch(() => ({ ok: false }));
    setVerifyBusy(false);
    if (!r.ok) { setVerifyErr(r.error || "Failed"); return; }
    setVerifyFor(null);
    load();
  }

  const tabs = ["PENDING", "APPROVED", "REJECTED", "ALL"];
  const rows = list.filter((p) => (status === "ALL" || st(p) === status)).filter((p) => (name(p) + " " + login(p) + " " + email(p)).toLowerCase().includes(q.toLowerCase()));
  const chip = (active: boolean) => "ui-transition rounded-md px-2.5 py-1 text-[10px] " + (active ? "" : "text-[var(--muted)]");
  const th = "px-2 py-1 text-left font-normal text-[var(--muted)]";
  const td = "px-2 py-1";
  const eye = "ui-btn px-2 py-0.5 text-[9px]";
  const inp = "w-full rounded-lg border px-3 py-2 text-sm bg-[var(--bg)] text-[var(--text)] border-[var(--border)] outline-none focus:border-[var(--accent)]";

  return (
    <div className="flex h-full flex-col text-[10px]">
      {node}
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--border)] px-1 py-1">
        {tabs.map((t) => <button key={t} onClick={() => setStatus(t)} className={chip(status === t)} style={status === t ? { background: "var(--accent)", color: "#fff" } : { border: "1px solid var(--border)" }}>{t[0] + t.slice(1).toLowerCase()}</button>)}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name / email / account" className="ui-input !rounded-md ml-auto w-44 bg-[var(--bg)] px-2 py-1 text-[var(--text)]" />
        <button onClick={load} className="ui-btn !rounded-md px-2.5 py-1">Refresh</button>
      </div>
      {err && <div className="px-2 py-1" style={{ color: SELL }}>{err}</div>}
      <div className="flex-1 overflow-auto">
        <table className="w-full">
          <thead><tr className="border-b border-[var(--border)]">
            <th className={th}>#</th><th className={th}>Date</th><th className={th}>Account ID</th><th className={th}>Name</th>
            <th className={th}>Email</th><th className={th}>Doc Type</th><th className={th}>Front</th><th className={th}>Back</th>
            <th className={th}>Status</th><th className={th + " text-right"}>Action</th>
          </tr></thead>
          <tbody>
            {rows.length === 0 ? <tr><td className="px-2 py-3 text-[var(--muted)]" colSpan={10}>No KYC submissions.</td></tr> : rows.map((p, i) => (
              <tr key={p.id} className="ui-row border-b border-[var(--border)]" onContextMenu={(e) => canVerify && openMenu(e, p)}>
                <td className={td + " text-[var(--muted)]"}>{i + 1}</td>
                <td className={td + " text-[var(--muted)]"}>{when(p)}</td>
                <td className={td + " font-medium"}>{login(p)}</td>
                <td className={td}>{name(p)}</td>
                <td className={td + " text-[var(--muted)]"}>{email(p)}</td>
                <td className={td}>{docType(p)}</td>
                <td className={td}>{front(p) ? <button onClick={() => setView("/api/files/kyc/" + p.id)} className={eye}>View</button> : <span className="text-[var(--muted)]">-</span>}</td>
                <td className={td}>{back(p) ? <button onClick={() => setView("/api/files/kyc/" + p.id + "?side=back")} className={eye}>View</button> : <span className="text-amber-600">no back</span>}</td>
                <td className={td}><span className="text-[10px] font-bold" style={{ color: st(p) === "APPROVED" ? BUY : st(p) === "REJECTED" ? SELL : GOLD }}>{st(p)}</span></td>
                <td className={td}>
                  <div className="flex items-center justify-end gap-1">
                    {!canVerify ? (
                      <span className="text-[var(--muted)]">{st(p) === "PENDING" ? "Awaiting admin" : reviewed(p)}</span>
                    ) : (<>
                      {st(p) === "PENDING" && (
                        <button disabled={!!busy} onClick={() => act(p, "approve")} className="ui-btn px-2 py-0.5 text-[9px]" style={{ background: BUY, color: "#04140e" }}>Approve</button>
                      )}
                      {st(p) !== "PENDING" && <span className="text-[var(--muted)]">{reviewed(p)}</span>}
                      {/* ⋮ context menu button */}
                      <button
                        title="More options"
                        onClick={(e) => openMenu(e, p)}
                        className="ui-btn px-1.5 py-0.5 text-[11px]"
                        style={{ color: "var(--muted)" }}
                      ><i className="fa-solid fa-ellipsis-vertical" /></button>
                    </>)}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Context menu */}
      {menu && (
        <Portal>
          <div
            ref={menuRef}
            className="fixed z-[500] min-w-[160px] rounded-xl border py-1 shadow-2xl"
            style={{ top: menu.y, left: menu.x, background: "var(--panel)", borderColor: "var(--border)", color: "var(--text)" }}
          >
            <button
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-[var(--soft)]"
              onClick={() => openDirectVerify(menu.p)}
            >
              <i className="fa-solid fa-check-circle w-4 text-center" style={{ color: BUY }} />
              Verify (no docs)
            </button>
            <button
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-[var(--soft)]"
              onClick={() => openUpload(menu.p)}
            >
              <i className="fa-solid fa-upload w-4 text-center" style={{ color: "var(--accent)" }} />
              Upload docs
            </button>
            {st(menu.p) === "PENDING" && (
              <button
                className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-[var(--soft)]"
                onClick={() => { act(menu.p, "approve"); setMenu(null); }}
              >
                <i className="fa-solid fa-thumbs-up w-4 text-center" style={{ color: BUY }} />
                Approve
              </button>
            )}
            <button
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-[var(--soft)]"
              onClick={() => doReject(menu.p)}
            >
              <i className="fa-solid fa-thumbs-down w-4 text-center" style={{ color: SELL }} />
              Reject
            </button>
            <div className="my-1 border-t border-[var(--border)]" />
            <button
              className="flex w-full items-center gap-2 px-3 py-1.5 text-xs hover:bg-[var(--soft)]"
              onClick={() => doDelete(menu.p)}
            >
              <i className="fa-solid fa-trash w-4 text-center" style={{ color: SELL }} />
              Delete
            </button>
          </div>
        </Portal>
      )}

      {/* Upload on behalf dialog */}
      {uploadFor && (
        <Portal>
          <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/50 p-4">
            <div className="ui-pop w-[420px] rounded-2xl border p-5 shadow-2xl" style={{ background: "var(--panel)", borderColor: "var(--border)", color: "var(--text)" }} onClick={(e) => e.stopPropagation()}>
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <div className="font-semibold">Upload KYC Documents</div>
                  <div className="text-[11px] text-[var(--muted)]">On behalf of account {uploadFor.login}</div>
                </div>
                <button onClick={() => setUploadFor(null)} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--soft)]"><i className="fa-solid fa-xmark text-sm" /></button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--muted)]">Document Type</label>
                  <select value={uploadType} onChange={(e) => setUploadType(e.target.value)} className={inp + " text-sm"}>
                    {["Passport", "National ID", "Driver's License", "Residence Permit", "Other"].map((t) => <option key={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--muted)]">Front Side *</label>
                  <input type="file" accept="image/*,.pdf" onChange={(e) => setUploadFront(e.target.files?.[0] || null)} className="w-full text-xs text-[var(--text)]" />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-[var(--muted)]">Back Side *</label>
                  <input type="file" accept="image/*,.pdf" onChange={(e) => setUploadBack(e.target.files?.[0] || null)} className="w-full text-xs text-[var(--text)]" />
                </div>
                {uploadErr && <div className="text-xs" style={{ color: SELL }}>{uploadErr}</div>}
                <div className="flex justify-end gap-2 pt-1">
                  <button onClick={() => setUploadFor(null)} className="ui-btn ui-btn-ghost px-4 py-2 text-sm">Cancel</button>
                  <button disabled={uploadBusy} onClick={doUpload} className="ui-btn px-4 py-2 text-sm text-white" style={{ background: "var(--accent)" }}>
                    {uploadBusy ? "Uploading…" : "Upload & Verify"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Direct verify dialog */}
      {verifyFor && (
        <Portal>
          <div className="fixed inset-0 z-[400] flex items-center justify-center bg-black/50 p-4">
            <div className="ui-pop w-[380px] rounded-2xl border p-5 shadow-2xl" style={{ background: "var(--panel)", borderColor: "var(--border)", color: "var(--text)" }} onClick={(e) => e.stopPropagation()}>
              <div className="mb-3 font-semibold">Verify Without Documents</div>
              <div className="mb-4 text-xs text-[var(--muted)]">
                You are manually verifying <span className="font-semibold text-[var(--text)]">{verifyFor.name} ({verifyFor.login})</span> without any uploaded documents.<br /><br />
                This marks the client as KYC approved in the system. Use only when you have verified their identity through other means.
              </div>
              {verifyErr && <div className="mb-2 text-xs" style={{ color: SELL }}>{verifyErr}</div>}
              <div className="flex justify-end gap-2">
                <button onClick={() => setVerifyFor(null)} className="ui-btn ui-btn-ghost px-4 py-2 text-sm">Cancel</button>
                <button disabled={verifyBusy} onClick={doDirectVerify} className="ui-btn px-4 py-2 text-sm text-white" style={{ background: BUY }}>
                  {verifyBusy ? "Verifying…" : "Verify Now"}
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* Document viewer */}
      {view && (
        <Portal>
          <div className="fixed inset-0 z-[70] flex items-center justify-center p-4 backdrop-blur-sm" style={{ background: "rgba(0,0,0,0.8)" }}>
            <button onClick={() => setView("")} className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/15 text-lg text-white transition-colors duration-200 hover:bg-white/30"><i className="fa-solid fa-xmark" /></button>
            <img src={view} alt="document" className="ui-pop max-h-full max-w-full rounded-xl" />
          </div>
        </Portal>
      )}
    </div>
  );
}
