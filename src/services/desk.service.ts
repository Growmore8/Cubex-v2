import { prisma } from "@/lib/prisma";
import { assertTradingOpen, assertCan } from "@/lib/perms";
import { getPrice, getAsk, getBid, getAccountFxRate } from "@/lib/prices";
import instruments from "@/config/instruments";
import { Prisma } from "@prisma/client";
import { pnlFor } from "@/lib/trademath";
import { audit } from "@/lib/audit";
import { notifyStaff } from "@/services/notification.service";
import { nextTicket, assertMargin } from "@/services/trade.service";
import { gnum, gprice } from "@/lib/format";

function accountWhere(s: any) {
  if (s.role === "ADMIN" || s.role === "SUPERADMIN") return { tenantId: s.tenantId };
  if (s.role === "MANAGER") return { tenantId: s.tenantId, managerId: s.sub };
  return { id: "__none__" };
}

export async function listOpen(s: any) {
  const trades = await prisma.trade.findMany({
    where: { account: accountWhere(s) },
    orderBy: { openedAt: "desc" },
    take: 500,
    include: { account: { select: { login: true, name: true } } },
  });
  return trades.map((t) => ({
    id: t.id.toString(), ticket: t.ticket.toString(),
    accountLogin: t.account.login, accountName: t.account.name,
    symbol: t.symbol, type: t.type, lots: Number(t.lots),
    openPrice: Number(t.openPrice), sl: Number(t.sl), tp: Number(t.tp), openedAt: t.openedAt,
    commission: Number((t as any).commission ?? 0), swap: Number((t as any).swap ?? 0), comment: (t as any).comment || null,
    ip: (t as any).ip || null,
  }));
}

export async function listHistory(s: any, accountId?: string) {
  const baseWhere = accountWhere(s);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const accountFilter: any = accountId
    ? { account: { ...baseWhere, id: accountId } }
    : { account: baseWhere };
  const takeLimit = accountId ? 1000 : 200;
  const [rows, fins] = await Promise.all([
    prisma.tradeHistory.findMany({
      where: accountFilter,
      orderBy: { closedAt: "desc" }, take: takeLimit,
      include: { account: { select: { login: true, name: true } } },
    }),
    prisma.financialHistory.findMany({
      where: accountFilter,
      orderBy: { appliedAt: "desc" }, take: takeLimit,
      include: { account: { select: { login: true, name: true } } },
    }),
  ]);
  const tradeRows = rows.map((h: any) => ({
    id: "T" + h.id.toString(), kind: "TRADE",
    ticket: h.ticket.toString(), accountLogin: h.account.login,
    symbol: h.symbol, side: h.side, type: h.side, lots: Number(h.lots),
    openPrice: Number(h.openPrice), closePrice: Number(h.closePrice),
    sl: Number(h.sl), tp: Number(h.tp), pnl: Number(h.pnl),
    closeReason: h.closeReason, desc: h.closeReason,
    openedAt: h.openedAt, closedAt: h.closedAt, at: h.closedAt,
    commission: Number((h as any).commission ?? 0), swap: Number((h as any).swap ?? 0), comment: (h as any).comment || null,
  }));
  const NEG = new Set(["WITHDRAWAL", "CREDIT_OUT", "TRANSFER_OUT", "BONUS_OUT", "INSURANCE_OUT"]);
  const finRows = fins.map((f: any) => {
    const raw = Number(f.amount);
    const amt = Math.abs(raw);
    return {
      id: "F" + f.id.toString(), kind: "FIN",
      ticket: f.reference || "-", accountLogin: f.account.login,
      symbol: "-", side: f.type, type: f.type, lots: 0,
      openPrice: 0, closePrice: 0, sl: 0, tp: 0,
      // PNL_ADJUST keeps its real sign (can be + or -); others use the NEG set.
      pnl: f.type === "PNL_ADJUST" ? raw : (NEG.has(f.type) ? -amt : amt),
      closeReason: f.type, desc: f.description || f.type,
      openedAt: f.appliedAt, closedAt: f.appliedAt, at: f.appliedAt,
    };
  });
  const all = [...tradeRows, ...finRows].sort((a: any, b: any) => new Date(b.at).getTime() - new Date(a.at).getTime());
  return accountId ? all : all.slice(0, 300);
}

export async function reports(s: any) {
  const where = accountWhere(s);
  const [clients, openPositions, agg] = await Promise.all([
    prisma.account.count({ where }),
    prisma.trade.count({ where: { account: where } }),
    prisma.account.aggregate({ where, _sum: { pnl: true, deposit: true, withdrawal: true } }),
  ]);
  return {
    clients, openPositions,
    realizedPnl: Number(agg._sum.pnl || 0),
    deposits: Number(agg._sum.deposit || 0),
    withdrawals: Number(agg._sum.withdrawal || 0),
  };
}

export async function manualTrade(s: any, input: any) {
  const acc = await prisma.account.findFirst({ where: { id: input.accountId, ...accountWhere(s) } });
  if (!acc) throw new Error("Account not in your scope");
  // Admin staff can open trades on locked accounts (lock only restricts the client).
  // Deactivated accounts are fully suspended and block everyone including admin.
  if (acc.deactivated) throw new Error("Account is deactivated");
  // Run permission check, market open check, and all 3 price lookups in parallel
  const [, , liveAsk, liveBid, livePrice] = await Promise.all([
    assertTradingOpen(),
    assertCan(s, "manualTrade"),
    getAsk(input.symbol),    // ask:sym — TTL-protected real ask
    getBid(input.symbol),    // bid:sym — TTL-protected real bid
    getPrice(input.symbol),  // price:sym — display fallback
  ]);
  // BUY opens at ask, SELL opens at bid — same as client trade placement.
  // Stale guard: reject ask/bid if they deviate > 1% from display price
  // (same rule as resolvePrice — prevents stale Redis keys from setting wrong price).
  const manualThreshold = livePrice != null ? livePrice * 0.01 : 0;
  const safeManualAsk = (liveAsk != null && livePrice != null && Math.abs(liveAsk - livePrice) <= manualThreshold) ? liveAsk : null;
  const safeManualBid = (liveBid != null && livePrice != null && Math.abs(liveBid - livePrice) <= manualThreshold) ? liveBid : null;
  const defaultPx = input.type === "BUY" ? (safeManualAsk ?? livePrice) : (safeManualBid ?? livePrice);
  const openPrice = (input.openPrice != null && Number(input.openPrice) > 0) ? Number(input.openPrice) : defaultPx;
  const live = liveAsk ?? livePrice;
  if (openPrice == null) throw new Error("No price for " + input.symbol);
  // Same margin rule as the client but admin bypasses the credit-outstanding suspension.
  await assertMargin(acc, { symbol: input.symbol, type: input.type, lots: Number(input.lots) }, live ?? openPrice, undefined, undefined, true);
  const openedAt = input.openedAt ? new Date(input.openedAt) : undefined;
  let t: any;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ticket = await nextTicket(acc.tenantId);
    try {
      t = await prisma.trade.create({
        data: { ticket, accountId: acc.id, symbol: input.symbol, type: input.type,
          lots: new Prisma.Decimal(input.lots), openPrice: new Prisma.Decimal(openPrice),
          sl: new Prisma.Decimal(input.sl || 0), tp: new Prisma.Decimal(input.tp || 0),
          ...(input.trailingStop ? { trailingStop: new Prisma.Decimal(Number(input.trailingStop)) } : {}),
          ...(input.comment ? { comment: input.comment } : {}),
          ...(openedAt ? { openedAt } : {}) },
      });
      break;
    } catch (e: any) {
      if (attempt < 2 && e?.code === "P2002" && e?.meta?.target?.includes("ticket")) continue;
      throw e;
    }
  }
  const label = `${acc.login} ${input.type} ${input.symbol} ${input.lots}L @ ${openPrice} (manual)`;
  audit(acc.tenantId, "trade.manual", label, s.email || "staff", s.role);
  notifyStaff(acc.tenantId, { type: "TRADE", title: "Manual trade", body: label }, acc.managerId).catch(() => {});
  return { id: t.id.toString(), ticket: t.ticket.toString(), openPrice };
}

// Delete an OPEN position outright (as if it never happened). Floating P/L is
// not realized into the balance, so removing it needs no balance change — the
// client's open positions / equity simply update. No client notification.
export async function deleteOpen(s: any, tradeId: string) {
  const trade = await prisma.trade.findFirst({ where: { id: BigInt(tradeId), account: accountWhere(s) }, include: { account: { select: { login: true, tenantId: true, managerId: true } } } });
  if (!trade) throw new Error("Position not found");
  await prisma.trade.delete({ where: { id: trade.id } });
  const label = `${trade.account.login} ${trade.symbol} ${trade.type} ${Number(trade.lots)}L deleted (by staff)`;
  audit(trade.account.tenantId, "trade.delete", label, s.email || "staff", s.role);
  notifyStaff(trade.account.tenantId, { type: "TRADE", title: "Trade deleted", body: label }, trade.account.managerId).catch(() => {});
  return { tenantId: trade.account.tenantId };
}

export async function forceClose(s: any, tradeId: string, opts?: { price?: number; closedAt?: Date }) {
  const trade = await prisma.trade.findFirst({ where: { id: BigInt(tradeId), account: accountWhere(s) }, include: { account: true } });
  if (!trade) throw new Error("Position not found");
  // Manual close: use the supplied price, else correct side price (BUY closes at bid, SELL closes at ask)
  // BUY closes at bid (real LP bid > display price > real ask as last resort).
  // SELL closes at ask (real LP ask > display price > real bid as last resort).
  const fcBid = await getBid(trade.symbol);      // bid:sym — TTL-protected
  const fcAsk = await getAsk(trade.symbol);      // ask:sym — TTL-protected
  const fcPrice = await getPrice(trade.symbol);  // price:sym — display fallback
  // Stale guard: if ask/bid deviates > 1% from display, treat as stale and
  // fall back to display price. Mirrors the resolvePrice() deviation check.
  const fcThreshold = fcPrice != null ? fcPrice * 0.01 : 0;
  const safeFcAsk = (fcAsk != null && fcPrice != null && Math.abs(fcAsk - fcPrice) <= fcThreshold) ? fcAsk : null;
  const safeFcBid = (fcBid != null && fcPrice != null && Math.abs(fcBid - fcPrice) <= fcThreshold) ? fcBid : null;
  const price = (opts?.price != null && opts.price > 0)
    ? opts.price
    : (trade.type === "BUY" ? (safeFcBid ?? fcPrice ?? safeFcAsk) : (safeFcAsk ?? fcPrice ?? safeFcBid));
  if (price == null) throw new Error("No price");
  const pnl = pnlFor(trade.symbol, trade.type as any, Number(trade.openPrice), price, Number(trade.lots));
  // Convert USD P&L to the account's currency before crediting (mirrors closeOrder behaviour)
  const closeFxRate = await getAccountFxRate(trade.account.currency as string);
  const pnlAcc = pnl / closeFxRate;
  await prisma.$transaction(async (tx) => {
    await tx.tradeHistory.create({
      data: { ticket: trade.ticket, accountId: trade.accountId, symbol: trade.symbol, side: trade.type, lots: trade.lots, openPrice: trade.openPrice, closePrice: new Prisma.Decimal(price), sl: trade.sl, tp: trade.tp, pnl: new Prisma.Decimal(pnlAcc), openedAt: trade.openedAt, ...(opts?.closedAt ? { closedAt: opts.closedAt } : {}) },
    });
    await tx.account.update({ where: { id: trade.accountId }, data: { pnl: { increment: new Prisma.Decimal(pnlAcc) } } });
    await tx.trade.delete({ where: { id: trade.id } });
  });
  const label = `${trade.account.login} ${trade.symbol} closed @ ${gprice(price)} | PnL ${gnum(pnl, 2)} (by staff)`;
  audit(trade.account.tenantId, "trade.close", label, s.email || "staff", s.role);
  notifyStaff(trade.account.tenantId, { type: "TRADE", title: "Trade closed", body: label }, trade.account.managerId).catch(() => {});
  return { pnl, userId: trade.account.userId, tenantId: trade.account.tenantId };
}
