import { NextResponse } from "next/server";
import { requireAdminOrManager } from "@/lib/guard";
import { assertCan } from "@/lib/perms";
import { adjustBalance, manualPnl } from "@/services/account.service";
import { nextTicket } from "@/services/trade.service";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";

export async function POST(req: Request) {
  const s = await requireAdminOrManager();
  if (!s) return NextResponse.json({ ok: false, error: "Forbidden" }, { status: 403 });
  try {
    await assertCan(s, "editFinancial");
  } catch {
    return NextResponse.json({ ok: false, error: "No permission" }, { status: 403 });
  }

  const { type, rows } = await req.json();
  const tenantId = s.tenantId!;
  const by = s.email;
  const results: { row: number; ok: boolean; error?: string }[] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const rowNum = i + 1;
    try {
      // Resolve account by login
      const acc = await prisma.account.findFirst({
        where: { tenantId, login: String(row.account_id) },
        select: { id: true },
      });
      if (!acc) { results.push({ row: rowNum, ok: false, error: `Account ${row.account_id} not found` }); continue; }

      if (type === "deposit") {
        await adjustBalance(tenantId, acc.id, "DEPOSIT", Number(row.amount), row.note || "Bulk deposit", by);
      } else if (type === "withdrawal") {
        await adjustBalance(tenantId, acc.id, "WITHDRAWAL", Number(row.amount), row.note || "Bulk withdrawal", by);
      } else if (type === "pnl") {
        await manualPnl(tenantId, acc.id, Number(row.amount), row.note || "Bulk PNL adjust", by);
      } else if (type === "trades") {
        const ticket = await nextTicket(tenantId);
        await prisma.tradeHistory.create({
          data: {
            ticket,
            accountId: acc.id,
            symbol: String(row.symbol).toUpperCase(),
            side: row.type === "SELL" ? "SELL" : "BUY",
            lots: new Prisma.Decimal(row.lots),
            openPrice: new Prisma.Decimal(row.open_price),
            closePrice: new Prisma.Decimal(row.close_price),
            sl: new Prisma.Decimal(row.sl ?? 0),
            tp: new Prisma.Decimal(row.tp ?? 0),
            pnl: new Prisma.Decimal(row.profit),
            commission: new Prisma.Decimal(row.commission ?? 0),
            swap: new Prisma.Decimal(row.swap ?? 0),
            comment: row.note || "Bulk import",
            closeReason: "MANUAL",
            openedAt: new Date(row.open_time),
            closedAt: new Date(row.close_time),
          },
        });
      } else if (type === "open_trades") {
        const ticket = await nextTicket(tenantId);
        await prisma.trade.create({
          data: {
            ticket,
            accountId: acc.id,
            symbol: String(row.symbol).toUpperCase(),
            type: row.type === "SELL" ? "SELL" : "BUY",
            lots: new Prisma.Decimal(row.lots),
            openPrice: new Prisma.Decimal(row.open_price),
            sl: new Prisma.Decimal(row.sl ?? 0),
            tp: new Prisma.Decimal(row.tp ?? 0),
            commission: new Prisma.Decimal(row.commission ?? 0),
            swap: new Prisma.Decimal(row.swap ?? 0),
            comment: row.note || "Bulk import",
            openedAt: row.open_time ? new Date(row.open_time) : new Date(),
          },
        });
      } else {
        results.push({ row: rowNum, ok: false, error: "Unknown type" }); continue;
      }
      results.push({ row: rowNum, ok: true });
    } catch (e: any) {
      results.push({ row: rowNum, ok: false, error: e.message || "Failed" });
    }
  }

  return NextResponse.json({ ok: true, results });
}
