import { NextRequest, NextResponse } from "next/server";

import {
  PROFILE_ID,
  getInvestorProfile,
  isProfileField,
  resetInvestorProfile,
  updateInvestorProfile,
  type ProfileUpdate,
} from "@/lib/investor-profile";
import { prisma } from "@/lib/prisma";
import { checkRequestOrigin } from "@/lib/request-origin";

// R22 / A6：全局个人档案 API
// GET  ：当前档案 + 最近变更历史 + 待确认建议
// PUT  ：修改白名单字段 / 确认或拒绝 pending 建议
// DELETE：恢复新手默认值（保留审计）
export const dynamic = "force-dynamic";

async function changes(limit = 50) {
  try {
    return await prisma.profileChange.findMany({
      where: { profileId: PROFILE_ID },
      orderBy: { createdAt: "desc" },
      take: limit,
    });
  } catch {
    return [];
  }
}

export async function GET() {
  const profile = await getInvestorProfile();
  const rows = await changes();
  return NextResponse.json({
    profile,
    changes: rows.map((r) => ({
      id: r.id,
      field: r.field,
      oldValue: r.oldValue,
      newValue: r.newValue,
      source: r.source,
      status: r.status,
      reason: r.reason,
      createdAt: r.createdAt.toISOString(),
      appliedAt: r.appliedAt?.toISOString() ?? null,
    })),
    pending: rows
      .filter((r) => r.status === "pending")
      .map((r) => ({ id: r.id, field: r.field, newValue: r.newValue, createdAt: r.createdAt.toISOString() })),
  });
}

type Body = {
  updates?: { field?: unknown; value?: unknown }[];
  applyPendingId?: string;
  rejectPendingId?: string;
};

export async function PUT(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }

  if (body.rejectPendingId) {
    const row = await prisma.profileChange.findUnique({ where: { id: String(body.rejectPendingId) } });
    if (!row || row.status !== "pending") {
      return NextResponse.json({ error: "待确认建议不存在" }, { status: 404 });
    }
    await prisma.profileChange.update({ where: { id: row.id }, data: { status: "rejected" } });
    return NextResponse.json({ ok: true, rejected: row.id });
  }

  if (body.applyPendingId) {
    const row = await prisma.profileChange.findUnique({ where: { id: String(body.applyPendingId) } });
    if (!row || row.status !== "pending" || !isProfileField(row.field)) {
      return NextResponse.json({ error: "待确认建议不存在或字段非法" }, { status: 404 });
    }
    let value: unknown = null;
    try {
      value = row.newValue ? (JSON.parse(row.newValue) as unknown) : null;
    } catch {
      value = row.newValue;
    }
    const r = await updateInvestorProfile([{ field: row.field, value }], {
      source: "web",
      reason: "用户确认模型建议",
    });
    await prisma.profileChange.update({
      where: { id: row.id },
      data: { status: r.applied.length ? "applied" : "rejected", appliedAt: new Date() },
    });
    return NextResponse.json({ ok: true, profile: r.profile, applied: r.applied });
  }

  const raw = Array.isArray(body.updates) ? body.updates : [];
  const updates: ProfileUpdate[] = [];
  for (const u of raw.slice(0, 20)) {
    const field = String(u?.field ?? "");
    if (!isProfileField(field)) {
      return NextResponse.json({ error: `不允许的字段：${field}` }, { status: 400 });
    }
    updates.push({ field, value: u.value });
  }
  if (updates.length === 0) {
    return NextResponse.json({ error: "updates is required" }, { status: 400 });
  }
  const r = await updateInvestorProfile(updates, { source: "web", reason: "设置页修改" });
  if (r.errors.length) {
    return NextResponse.json({ error: r.errors.join("；"), profile: r.profile }, { status: 400 });
  }
  return NextResponse.json({ ok: true, profile: r.profile, applied: r.applied });
}

export async function DELETE(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const profile = await resetInvestorProfile("web");
  return NextResponse.json({ ok: true, profile });
}
