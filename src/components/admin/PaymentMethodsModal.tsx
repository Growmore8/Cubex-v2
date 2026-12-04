"use client";
import { useEffect, useState } from "react";
import Portal from "@/components/ui/Portal";

// In-desk Payment Methods manager (no page navigation). Shows ONLY the tenant's
// own deposit methods (add / edit / delete). When the tenant is allowed to add
// its own methods, the global platform-default list is hidden. Deposit/withdrawal
// requests are NOT shown here (those live in the desk Payments tab).
const NETS = ["BEP20", "ERC20", "TRC20"];

export default function PaymentMethodsModal({ onClose }: { onClose: () => void }) {
  const [allowed, setAllowed] = useState(false);
  const [paymentMethodSource, setPaymentMethodSource] = useState<string | null>(null);
  const [own, setOwn] = useState<any[]>([]);
  const [saOwn, setSaOwn] = useState<any[]>([]);
  const [globals, setGlobals] = useState<any[]>([]);
  const [edit, setEdit] = useState<any>(null);
  const [confirmDel, setConfirmDel] = useState<any>(null);
  const [err, setErr] = useState("");

  async function load() {
    const m = await fetch("/api/admin/payment-methods").then((r) => r.json()).catch(() => ({}));
    if (m.ok) { setAllowed(!!m.allowed); setPaymentMethodSource(m.paymentMethodSource || null); setOwn(m.own || []); setSaOwn(m.saOwn || []); setGlobals(m.globals || []); }
  }
  useEffect(() => { load(); }, []);

  async function post(body: any, after?: () => void) {
    setErr("");
    const r = await fetch("/api/admin/payment-methods", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json();
    if (!d.ok) { setErr(d.error || "Failed"); return; }
    if (after) after();
    load();
  }
  function saveMethod() {
    const e = edit; if (!e) return;
    if (e.type === "BANK") {
      const bk = e.bank || {};
      if (!bk.accountNumber || !bk.accountName || !bk.bankName) { setErr("Account number, account name and bank name are required"); return; }
      const payload = { type: "BANK", bank: bk, active: e.active !== false };
      post(e.id ? { ...payload, action: "update", id: e.id } : { ...payload, action: "add" }, () => setEdit(null));
      return;
    }
    if (e.type === "CRYPTO" && !e.address) { setErr("Address required"); return; }
    if (e.type === "UPI" && !e.address) { setErr("UPI id required"); return; }
    if (e.type === "LINK" && !e.url) { setErr("Link URL required"); return; }
    const payload = { type: e.type, network: e.network, asset: e.asset, address: e.address, label: e.label, url: e.url, active: e.active !== false };
    post(e.id ? { ...payload, action: "update", id: e.id } : { ...payload, action: "add" }, () => setEdit(null));
  }
  // Existing BANK rows store fields in details — surface them as edit.bank for the form.
  const openEdit = (w: any) => setEdit(w.type === "BANK" ? { ...w, bank: { ...(w.details || {}) } } : { ...w });
  function newMethod(type: string) {
    setEdit(type === "CRYPTO" ? { type, network: "BEP20", asset: "USDT", address: "", active: true }
      : type === "UPI" ? { type, asset: "UPI", address: "", label: "", active: true }
        : type === "BANK" ? { type, bank: { accountNumber: "", accountName: "", bankName: "", ifsc: "" }, active: true }
          : { type, label: "Local Payment", url: "", active: true });
  }

  const inp = "w-full rounded-lg border px-3 py-2 text-sm bg-[var(--bg)] text-[var(--text)] border-[var(--border)] outline-none focus:border-[var(--accent)]";
  const ovl = "fixed inset-0 z-[120] flex items-center justify-center p-6" as const;
  const ovlStyle = { background: "var(--bg)", transform: "translateZ(0)" } as const;
  const card = "ui-pop desk-modal rounded-2xl border p-5 shadow-2xl bg-[var(--panel)] text-[var(--text)] border-[var(--border)]";
  const typeBadge = (t: string) => t === "UPI" ? { bg: "rgba(14,116,144,.18)", c: "#22d3ee" } : t === "LINK" ? { bg: "rgba(217,119,6,.18)", c: "#f59e0b" } : { bg: "var(--soft)", c: "var(--muted)" };

  function MethodRow({ w, readOnly }: { w: any; readOnly?: boolean }) {
    const tb = typeBadge(w.type);
    const d: any = w.details || {};
    const label = w.type === "BANK" ? (d.accountName || w.label || "Bank") : (w.label || w.asset);
    const sub = w.type === "BANK"
      ? [d.accountNumber && `Acct: ${d.accountNumber}`, d.bankName].filter(Boolean).join(" · ")
      : w.type === "LINK" ? w.url : w.address;
    return (<div className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--soft)] p-2">
      <span className="rounded px-2 py-0.5 text-xs font-semibold" style={{ background: tb.bg, color: tb.c }}>{w.type === "CRYPTO" ? w.network : w.type}</span>
      <div className="min-w-0 flex-1"><div className="text-sm font-medium">{label}</div><div className="break-all text-xs text-[var(--muted)]">{sub}</div></div>
      <span className="text-xs" style={{ color: w.active ? "#16a34a" : "var(--muted)" }}>{w.active ? "Active" : "Off"}</span>
      {!readOnly && <>
        <button title="Edit" className="rounded px-2 py-1" style={{ background: "var(--soft)", color: "var(--accent)" }} onClick={() => openEdit(w)}><i className="fa-solid fa-pen" /></button>
        <button title="Delete" className="rounded px-2 py-1" style={{ background: "rgba(220,38,38,.15)", color: "#dc2626" }} onClick={() => setConfirmDel(w)}><i className="fa-solid fa-trash" /></button>
      </>}
    </div>);
  }

  return (
    <Portal>
    <div className={ovl} style={ovlStyle} onMouseDown={onClose}>
      <div className={card + " w-[560px] max-w-[95vw] max-h-[88vh] overflow-auto"} onMouseDown={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <div className="text-lg font-semibold">My Payment Methods</div>
            <div className="text-[11px] text-[var(--muted)]">Shown to your clients on the deposit page.</div>
          </div>
          <button onClick={onClose} className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--soft)]"><i className="fa-solid fa-xmark" /></button>
        </div>

        {allowed ? (
          /* Own methods — tenant can add / edit / delete */
          <>
            <div className="mb-3 flex justify-end gap-1.5">
              <button className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white" style={{ background: "var(--accent)" }} onClick={() => newMethod("CRYPTO")}>+ Crypto</button>
              <button className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]" onClick={() => newMethod("UPI")}>+ UPI</button>
              <button className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]" onClick={() => newMethod("BANK")}>+ Bank</button>
              <button className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-xs font-semibold text-[var(--text)]" onClick={() => newMethod("LINK")}>+ Local Link</button>
            </div>
            <div className="space-y-2">
              {own.map((w) => <MethodRow key={w.id} w={w} />)}
              {own.length === 0 && <div className="rounded-xl border border-dashed border-[var(--border)] py-6 text-center text-sm text-[var(--muted)]">No methods added yet. Add your payment methods above.</div>}
            </div>
          </>
        ) : (
          /* Read-only: show SA-custom or global methods with restriction note */
          <>
            <div className="space-y-2">
              {(paymentMethodSource === "sa_custom" ? saOwn : globals).map((w: any) => (
                <MethodRow key={w.id} w={w} readOnly />
              ))}
              {(paymentMethodSource === "sa_custom" ? saOwn : globals).length === 0 && (
                <div className="rounded-xl border border-dashed border-[var(--border)] py-6 text-center text-sm text-[var(--muted)]">
                  {paymentMethodSource === "sa_custom" ? "No methods configured yet. Contact your platform provider." : "No global methods configured yet."}
                </div>
              )}
            </div>
            <div className="mt-3 text-center text-[11px] text-[var(--muted)]">
              Your plan doesn&apos;t allow adding your own payment methods. Contact the platform owner to enable this.
            </div>
          </>
        )}

        {err && <div className="mt-3 text-sm text-red-500">{err}</div>}

        {/* Edit / Add */}
        {edit && (
          <div className={ovl} style={ovlStyle} onMouseDown={() => setEdit(null)}>
            <div className={card + " w-[420px]"} onMouseDown={(e) => e.stopPropagation()}>
              <div className="mb-3 text-base font-semibold">{edit.id ? "Edit" : "Add"} {edit.type === "CRYPTO" ? "Crypto Wallet" : edit.type === "UPI" ? "UPI" : edit.type === "BANK" ? "Bank Transfer" : "Local Link"}</div>
              <div className="space-y-2">
                {edit.type === "BANK" && (<>
                  <input className={inp} placeholder="Account number" value={edit.bank?.accountNumber || ""} onChange={(e) => setEdit({ ...edit, bank: { ...edit.bank, accountNumber: e.target.value } })} />
                  <input className={inp} placeholder="Account name" value={edit.bank?.accountName || ""} onChange={(e) => setEdit({ ...edit, bank: { ...edit.bank, accountName: e.target.value } })} />
                  <input className={inp} placeholder="Bank name" value={edit.bank?.bankName || ""} onChange={(e) => setEdit({ ...edit, bank: { ...edit.bank, bankName: e.target.value } })} />
                  <input className={inp} placeholder="IFSC code" value={edit.bank?.ifsc || ""} onChange={(e) => setEdit({ ...edit, bank: { ...edit.bank, ifsc: e.target.value.toUpperCase() } })} />
                </>)}
                {edit.type === "CRYPTO" && (<>
                  <select className={inp} value={edit.network} onChange={(e) => setEdit({ ...edit, network: e.target.value })}>{NETS.map((n) => <option key={n}>{n}</option>)}</select>
                  <input className={inp} placeholder="Asset (e.g. USDT)" value={edit.asset || ""} onChange={(e) => setEdit({ ...edit, asset: e.target.value })} />
                  <input className={inp} placeholder="Wallet address" value={edit.address || ""} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
                </>)}
                {edit.type === "UPI" && (<>
                  <input className={inp} placeholder="Label (e.g. GPay / PhonePe)" value={edit.label || ""} onChange={(e) => setEdit({ ...edit, label: e.target.value })} />
                  <input className={inp} placeholder="UPI id (name@bank)" value={edit.address || ""} onChange={(e) => setEdit({ ...edit, address: e.target.value })} />
                </>)}
                {edit.type === "LINK" && (<>
                  <input className={inp} placeholder="Label (e.g. Local Payment)" value={edit.label || ""} onChange={(e) => setEdit({ ...edit, label: e.target.value })} />
                  <input className={inp} placeholder="https://payment-partner.com/..." value={edit.url || ""} onChange={(e) => setEdit({ ...edit, url: e.target.value })} />
                </>)}
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Active</label>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted)]" onClick={() => setEdit(null)}>Cancel</button>
                <button className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ background: "var(--accent)" }} onClick={saveMethod}>Save</button>
              </div>
            </div>
          </div>
        )}

        {/* Delete confirm */}
        {confirmDel && (
          <div className={ovl} style={ovlStyle} onMouseDown={() => setConfirmDel(null)}>
            <div className={card + " w-[360px]"} onMouseDown={(e) => e.stopPropagation()}>
              <div className="mb-1 font-semibold text-red-500">Delete method?</div>
              <div className="mb-3 text-xs text-[var(--muted)]">{confirmDel.label || confirmDel.address || confirmDel.url}</div>
              <div className="flex justify-end gap-2">
                <button className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm text-[var(--muted)]" onClick={() => setConfirmDel(null)}>Cancel</button>
                <button className="rounded-lg px-4 py-2 text-sm font-medium text-white" style={{ background: "#dc2626" }} onClick={() => { post({ action: "delete", id: confirmDel.id }); setConfirmDel(null); }}>Delete</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
    </Portal>
  );
}
