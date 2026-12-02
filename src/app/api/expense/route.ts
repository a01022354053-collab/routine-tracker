// 결제 문자 자동 연동. 아이폰 단축어가 카드·은행 결제 문자를 그대로 보내면 가계부에 한 줄로 넣는다.
//   POST /api/expense?token=<앱 비밀번호>            본문: 문자 내용 그대로(text/plain)
//   POST /api/expense?token=…                       본문: { "text": "…" }  또는  { "message": "…", "amount": 5500, "title": "스타벅스" }
//   POST /api/expense                               로그인한 브라우저(쿠키)에서 — 가계부 화면의 '시험 결제' 버튼이 이렇게 부른다
// 토큰은 Vercel 환경 변수 EXPENSE_TOKEN(없으면 APP_PASSWORD)과 맞으면 된다. 쿠키가 있으면 토큰 없이도 된다.
// 기록은 지우지 않는다: spend/<YYYY-MM>에 더하고, money/main 잔액이 있으면 그만큼 뺀다.
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { TABLE, db, signedIn } from "@/lib/server";
import { SmsError, parseSms, type SmsExpense } from "@/lib/sms";

const BANKS = ["nh", "kakao", "shinhan", "toss"] as const;
type Row = { data: Record<string, unknown> | null };

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "content-type, x-expense-token",
  "cache-control": "no-store",
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: CORS });

const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// 비밀번호 하나로 쓰는 사이트라, 단축어에는 앱 비밀번호를 그대로 넣어도 되게 한다.
// 따로 두고 싶으면 Vercel 환경 변수 EXPENSE_TOKEN을 넣으면 그 값만 통한다.
function tokenOk(given: string) {
  const want = (process.env.EXPENSE_TOKEN || process.env.APP_PASSWORD || "").trim();
  if (!want || !given) return false;
  const a = Buffer.from(given.trim());
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(request: NextRequest): Promise<Record<string, unknown>> {
  const raw = await request.text().catch(() => "");
  if (!raw.trim()) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : { text: raw };
  } catch {
    return { text: raw }; // 단축어가 문자 내용을 그냥 text/plain으로 보낸 경우
  }
}

/** 문자에서 읽은 것을 가계부 한 줄로 만든다 */
function toItem(p: SmsExpense) {
  const item: Record<string, unknown> = {
    id: newId(),
    date: p.date,
    amount: p.amount,
    title: p.title,
    at: p.at,
    source: "sms",
  };
  if (p.incoming) item.type = "in";
  if (p.bank) item.bank = p.bank;
  if (p.bankName) item.issuer = p.bankName;
  if (p.method) item.method = p.method;
  if (p.cat) item.cat = p.cat;
  if (p.raw) item.sms = p.raw.slice(0, 200);
  return item;
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const signed = await signedIn();
  if (!signed && !tokenOk(token)) {
    return json(
      {
        ok: false,
        error: "토큰이 필요해요",
        usage: "POST /api/expense?token=<앱 비밀번호> 에 문자 내용을 담아 보내면 가계부에 들어가요",
      },
      401
    );
  }
  // 토큰이 맞으면 지금 이번 달에 몇 줄 있는지 알려 준다(단축어에서 확인용)
  const month = kstToday().slice(0, 7);
  const { data } = await db().from(TABLE).select("data").eq("path", `spend/${month}`).maybeSingle();
  const items = ((data?.data as { items?: unknown[] } | undefined)?.items ?? []) as { removed?: boolean }[];
  return json({ ok: true, month, count: items.filter((x) => !x.removed).length });
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const body = await readBody(request);
  const token = q.get("token") ?? request.headers.get("x-expense-token") ?? String(body.token ?? "");

  if (!(await signedIn()) && !tokenOk(token)) {
    return json({ ok: false, error: "토큰이 맞지 않아요", message: "주소 뒤에 ?token=앱비밀번호를 붙여 주세요" }, 401);
  }

  const text = String(q.get("text") ?? body.text ?? body.message ?? "").slice(0, 1000);
  let parsed: SmsExpense;
  try {
    if (body.amount != null && body.title != null) {
      // 문자를 읽지 않고 금액·이름을 바로 보내는 경우
      const amount = Math.round(Number(body.amount));
      if (!(amount > 0)) throw new SmsError("amount는 0보다 큰 원 단위 숫자예요");
      const bank = BANKS.find((b) => b === String(body.bank ?? "").toLowerCase());
      parsed = {
        date: /^\d{4}-\d{2}-\d{2}$/.test(String(body.date ?? "")) ? String(body.date) : kstToday(),
        at: new Date().toISOString(),
        amount,
        title: String(body.title).trim().slice(0, 40) || "카드 결제",
        bank,
        bankName: String(body.bankName ?? ""),
        cat: typeof body.cat === "string" ? body.cat : undefined,
        incoming: !!body.incoming,
        raw: text,
      };
    } else if (text.trim()) {
      parsed = parseSms(text);
    } else {
      return json({ ok: false, error: "문자 내용(text)이나 amount·title을 보내 주세요" }, 400);
    }
  } catch (e) {
    const msg = e instanceof SmsError ? e.message : "문자를 읽지 못했어요";
    return json({ ok: false, error: msg, message: msg, text: text.slice(0, 120) }, 422);
  }

  const sb = db();
  const mk = parsed.date.slice(0, 7);

  // 이번 달 지출 문서를 읽어 한 줄 더한다(기록은 지우지 않는다)
  const { data: spendRow, error: readErr } = await sb.from(TABLE).select("data").eq("path", `spend/${mk}`).maybeSingle();
  if (readErr) return json({ ok: false, error: `저장소를 읽지 못했어요: ${readErr.message}` }, 502);
  const spend = ((spendRow as Row | null)?.data ?? {}) as { month?: string; items?: Record<string, unknown>[] };
  const items = Array.isArray(spend.items) ? spend.items : [];

  // 같은 문자를 두 번 보낸 경우(단축어가 두 번 돈 경우) 한 번만 남긴다.
  // 같은 가게·같은 금액이라도 취소 문자처럼 내용이 다르면 따로 넣는다(문자 원문까지 같아야 중복)
  const sameRaw = (parsed.raw || "").trim();
  const dup = items.find(
    (x) =>
      !x.removed &&
      x.title === parsed.title &&
      Number(x.amount) === parsed.amount &&
      (sameRaw ? x.sms === sameRaw : (x.bank ?? "") === (parsed.bank ?? "") && (x.type === "in") === parsed.incoming) &&
      Math.abs(new Date(String(x.createdAt ?? x.at ?? 0)).getTime() - Date.now()) < 120_000
  );
  if (dup) {
    return json({
      ok: true,
      duplicate: true,
      item: dup,
      message: "이미 가계부에 있는 결제예요",
    });
  }

  const item = toItem(parsed);
  item.createdAt = new Date().toISOString();

  // 통장 잔액을 알고 있으면 그만큼 뺀다(나라사랑카드는 신한 통장 돈이라 신한에서 빠진다)
  let balance: number | undefined;
  let money: Record<string, unknown> | null = null;
  const useBalance = !parsed.incoming && parsed.bank && parsed.bank !== "cash" && parsed.method !== "cash";
  if (useBalance) {
    const { data: moneyRow } = await sb.from(TABLE).select("data").eq("path", "money/main").maybeSingle();
    const m = ((moneyRow as Row | null)?.data ?? null) as { balances?: Record<string, number | null> } | null;
    const cur = m?.balances?.[parsed.bank as string];
    if (m && cur != null && Number.isFinite(Number(cur))) {
      const next = Number(cur) - parsed.amount;
      money = {
        ...m,
        balances: { ...(m.balances || {}), [parsed.bank as string]: next },
        balanceAt: { ...((m as { balanceAt?: Record<string, string> }).balanceAt || {}), [parsed.bank as string]: new Date().toISOString() },
      };
      item.applied = { bank: parsed.bank, delta: -parsed.amount };
      balance = next;
    }
  } else if (parsed.incoming && parsed.bank && parsed.bank !== "cash") {
    const { data: moneyRow } = await sb.from(TABLE).select("data").eq("path", "money/main").maybeSingle();
    const m = ((moneyRow as Row | null)?.data ?? null) as { balances?: Record<string, number | null> } | null;
    const cur = m?.balances?.[parsed.bank as string];
    if (m && cur != null) {
      const next = Number(cur) + parsed.amount;
      money = {
        ...m,
        balances: { ...(m.balances || {}), [parsed.bank as string]: next },
        balanceAt: { ...((m as { balanceAt?: Record<string, string> }).balanceAt || {}), [parsed.bank as string]: new Date().toISOString() },
      };
      item.applied = { bank: parsed.bank, delta: parsed.amount };
      balance = next;
    }
  }

  const now = new Date().toISOString();
  const rows: { path: string; col: string; data: Record<string, unknown>; updated_at: string }[] = [
    { path: `spend/${mk}`, col: "spend", data: { month: mk, items: [...items, item] }, updated_at: now },
  ];
  if (money) rows.push({ path: "money/main", col: "money", data: money, updated_at: now });

  // 잔액이 바뀐 것도 따로 쌓아 둔다(balhist)
  if (money && balance != null && parsed.bank) {
    const { data: bhRow } = await sb.from(TABLE).select("data").eq("path", `balhist/${mk}`).maybeSingle();
    const bh = ((bhRow as Row | null)?.data ?? {}) as { items?: Record<string, unknown>[] };
    rows.push({
      path: `balhist/${mk}`,
      col: "balhist",
      data: { month: mk, items: [...(bh.items || []), { at: now, bank: parsed.bank, amount: balance }] },
      updated_at: now,
    });
  }

  // 그날 바꾼 것 기록에도 한 줄
  const day = kstToday();
  const { data: logRow } = await sb.from(TABLE).select("data").eq("path", `log/${day}`).maybeSingle();
  const log = ((logRow as Row | null)?.data ?? {}) as { entries?: Record<string, unknown>[] };
  rows.push({
    path: `log/${day}`,
    col: "log",
    data: {
      date: day,
      entries: [...(log.entries || []), { at: now, text: `${parsed.incoming ? "입금" : "지출"} ${parsed.title} ${parsed.amount.toLocaleString("ko-KR")}원 (문자)` }],
    },
    updated_at: now,
  });

  const { error: writeErr } = await sb.from(TABLE).upsert(rows, { onConflict: "path" });
  if (writeErr) return json({ ok: false, error: `저장하지 못했어요: ${writeErr.message}` }, 502);

  const monthTotal = [...items, item]
    .filter((x) => !x.removed && x.type !== "in")
    .reduce((s, x) => s + (Number(x.amount) || 0), 0);

  return json({
    ok: true,
    item: {
      id: item.id,
      date: item.date,
      amount: item.amount,
      title: item.title,
      bank: item.bank,
      bankName: parsed.bankName,
      cat: item.cat,
      type: item.type,
      at: item.at,
      source: "sms",
    },
    balance,
    month: mk,
    monthTotal,
    message: parsed.incoming ? "가계부에 입금으로 넣었어요" : "가계부에 등록되었어요",
  });
}
