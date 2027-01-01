import { NextRequest, NextResponse } from "next/server";

import {
  createSubscription,
  deleteSubscription,
  listSubscriptions,
  seedFiveDomainSubscriptions,
  updateSubscription,
} from "@/lib/news-subscriptions";
import { checkRequestOrigin } from "@/lib/request-origin";
import { logApiError } from "@/app/api/_lib/safe-error";

// R23 / B3：订阅 CRUD。浏览器只访问 Web BFF；写入带同源守卫。
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ subscriptions: await listSubscriptions() });
  } catch (e) {
    logApiError("news-subscriptions-get", e);
    return NextResponse.json(
      { error: "订阅列表读取失败，请稍后重试" },
      { status: 500 },
    );
  }
}

type Body = {
  id?: string;
  name?: string;
  tags?: unknown;
  enabled?: boolean;
  frequency?: string;
  seedDomains?: boolean;
  action?: "enable" | "disable";
};

function parseBody(raw: unknown): Body {
  return raw && typeof raw === "object" ? (raw as Body) : {};
}

export async function POST(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  let body: Body;
  try {
    body = parseBody(await req.json());
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  try {
    if (body.seedDomains) {
      return NextResponse.json(await seedFiveDomainSubscriptions());
    }
    const r = await createSubscription(body);
    return r.ok
      ? NextResponse.json({ ok: true, subscription: r.subscription })
      : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    logApiError("news-subscriptions-post", e);
    return NextResponse.json(
      { error: "订阅创建失败，请稍后重试" },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  let body: Body;
  try {
    body = parseBody(await req.json());
  } catch {
    return NextResponse.json({ error: "invalid JSON body" }, { status: 400 });
  }
  const id = String(body.id ?? "").trim();
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  if (body.action === "enable" || body.action === "disable") {
    body.enabled = body.action === "enable";
  }
  try {
    const r = await updateSubscription(id, body);
    return r.ok
      ? NextResponse.json({ ok: true, subscription: r.subscription })
      : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    logApiError("news-subscriptions-patch", e);
    return NextResponse.json(
      { error: "订阅更新失败，请稍后重试" },
      { status: 500 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  const blocked = checkRequestOrigin(req);
  if (blocked) return NextResponse.json({ error: blocked }, { status: 403 });
  const id = String(req.nextUrl.searchParams.get("id") ?? "").trim();
  if (!id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  try {
    const r = await deleteSubscription(id);
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
  } catch (e) {
    logApiError("news-subscriptions-delete", e);
    return NextResponse.json(
      { error: "订阅删除失败，请稍后重试" },
      { status: 500 },
    );
  }
}
