import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/guard";
import { prisma } from "@/lib/prisma";
import { audit } from "@/lib/audit";
import { notify } from "@/services/notification.service";
import { emitRefresh } from "@/lib/realtime";

// POST /api/admin/kyc/direct
// Verify a client directly without any document upload (admin-vouched KYC).
export async function POST(req: Request) {
  const s = await requireAdmin();
  if (!s) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  try {
    const b = await req.json();
    const accountId = String(b.accountId || "");
    const login = String(b.login || "");
    const docType = String(b.docType || "Staff Verified");

    const account = accountId
      ? await prisma.account.findFirst({ where: { id: accountId, tenantId: s.tenantId! } })
      : login
      ? await prisma.account.findFirst({ where: { login, tenantId: s.tenantId! } })
      : null;
    if (!account) throw new Error("Client account not found");
    if ((account as any).kycStatus === "APPROVED") throw new Error("This client is already KYC verified");

    // Create a staff-verified KYC record (no document files)
    await prisma.kycDocument.create({
      data: { accountId: account.id, docType, fileUrl: "", backUrl: null, status: "APPROVED" },
    });
    await prisma.account.update({ where: { id: account.id }, data: { kycStatus: "APPROVED" } });

    await audit(s.tenantId!, "kyc.direct_verify", account.login + " (staff verified — no docs)", s.email || "admin");
    if (account.userId) {
      await notify(s.tenantId!, account.userId, "KYC Approved", "Your KYC has been verified ✓", "NOTICE").catch(() => {});
    }
    try { emitRefresh(); } catch {}
    return NextResponse.json({ ok: true });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e.message || "Failed" }, { status: 400 });
  }
}
