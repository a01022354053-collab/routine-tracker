// 결제 문자(카드·은행 알림 SMS) 한 통을 가계부 지출 한 줄로 바꾼다.
// 아이폰 단축어가 문자 내용을 그대로 /api/expense로 보내면 여기서 읽는다.
// 은행·카드사마다 문장 모양이 달라서, 날짜·시각·금액·가맹점·납부한 통장을 차례로 뽑아낸다.

export type BankId = "nh" | "kakao" | "shinhan" | "toss" | "cash";

export type SmsExpense = {
  date: string; // YYYY-MM-DD (한국 시간)
  at: string; // ISO (한국 시간 오프셋)
  amount: number;
  title: string;
  bank?: BankId; // 잔액을 아는 통장일 때만 (nh·kakao·shinhan·toss)
  bankName: string; // 문자에 적힌 이름 (신한카드, KB국민카드 …)
  method?: "card" | "transfer" | "cash";
  cat?: string; // 화면 분류: food·snack·life·move·shop·phone·fun
  incoming: boolean; // 취소·환불·입금이면 들어온 돈으로 기록
  raw: string;
};

export class SmsError extends Error {}

const KST_OFFSET = 9 * 60 * 60 * 1000;
const kstToday = () => new Date(Date.now() + KST_OFFSET).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, "0");

// 은행·카드사. 앞에 있는 것부터 본다(신한체크·나라사랑카드는 신한 통장 돈)
const ISSUERS: { id?: BankId; re: RegExp }[] = [
  { id: "shinhan", re: /나라\s*사랑\s*(?:카드)?|신한\s*(?:카드|체크|은행)?|신한/ },
  { id: "kakao", re: /카카오\s*(?:뱅크|페이|카드)?/ },
  { id: "nh", re: /NH\s*농협|농협\s*(?:카드|은행|체크)?|NH\s*(?:카드|체크)?|채움|올원/ },
  { id: "toss", re: /토스\s*(?:뱅크|증권|카드)?/ },
  { re: /KB\s*국민\s*(?:카드|은행|체크)?|국민\s*(?:카드|은행|체크)?|KB\s*(?:카드|체크)?/ },
  { re: /우리\s*(?:카드|은행|체크)?/ },
  { re: /하나\s*(?:카드|은행|체크)?/ },
  { re: /삼성\s*카드/ },
  { re: /현대\s*카드/ },
  { re: /롯데\s*카드/ },
  { re: /BC\s*카드|비씨\s*카드/ },
  { re: /IBK|기업\s*은행/ },
  { re: /케이뱅크/ },
  { re: /우체국/ },
  { re: /씨티\s*(?:카드|은행)?/ },
  { re: /수협|새마을\s*금고|광주\s*은행|전북\s*은행|제주\s*은행/ },
  { re: /카카오\s*뱅크/ },
];

const BANK_LABEL: Record<BankId, string> = { nh: "농협", kakao: "카카오뱅크", shinhan: "신한", toss: "토스", cash: "현금" };

// 가맹점 이름에서 떼어 낼 말들(문장 어디에 붙어 있어도 공백으로 갈라 낸다)
const NOISE =
  /승인\s*취소|부분\s*취소|승인번호|일시불|할부|후불|체크|선불|간편\s*결제|정상|취소|환불|승인|결제|결재|출금|입금|이체|송금|잔액|누적|한도|포인트|적립|자동\s*납부|납부|사용|알림|안내|내역|안내문|web\s*발신|광고|수신/g;

const CAT_WORDS: { cat: string; re: RegExp }[] = [
  { cat: "snack", re: /카페|스타벅스|투썸|이디야|메가\s*커피|컴포즈|빽다방|커피|편의점|GS\s*25|CU|세븐일레븐|이마트\s*24|베이커리|파리바게|던킨|배스킨|아이스크림|빙수|디저트|요거트|도넛/ },
  { cat: "food", re: /식당|김밥|국밥|백반|치킨|피자|버거|맥도날드|롯데리아|맘스터치|서브웨이|분식|떡볶이|고기|삼겹|곱창|초밥|스시|라멘|우동|냉면|반점|중국집|한식|일식|양식|뷔페|학식|급식/ },
  { cat: "move", re: /택시|카카오\s*T|버스|지하철|티머니|SRT|KTX|주유|주차|교통|코레일|철도|하이패스/ },
  { cat: "shop", re: /쿠팡|무신사|유니클로|지그재그|네이버\s*페이|11번가|G\s*마켓|옥션|쇼핑|문구|교보|알라딘|예스\s*24|다이소/ },
  { cat: "life", re: /마트|이마트|홈플러스|롯데마트|코스트코|노브랜드|약국|세탁|생활|올리브영|병원|의원/ },
  { cat: "phone", re: /통신|SKT|KT|LG\s*U|U\+|알뜰폰|요금/ },
  { cat: "fun", re: /영화|CGV|메가박스|롯데시네마|PC\s*방|노래방|게임|넷플릭스|왓챠|티켓|공연|전시|숙박|호텔/ },
];

const lookalikeDate = (a: number, b: number) => a >= 1 && a <= 12 && b >= 1 && b <= 31 && !(a > 12);

// 오늘(한국) 기준으로 연도를 정한다: 두 달 넘게 앞선 날짜면 작년으로 본다
function fixYear(y: number | null, m: number, d: number): string {
  const today = kstToday();
  if (y != null) return `${y}-${pad(m)}-${pad(d)}`;
  const [ty, tm, td] = today.split("-").map(Number);
  const guess = new Date(Date.UTC(ty, m - 1, d));
  if (guess.getTime() > new Date(Date.UTC(ty, tm - 1, td)).getTime() + 2 * 86400000) {
    return `${ty - 1}-${pad(m)}-${pad(d)}`;
  }
  return `${ty}-${pad(m)}-${pad(d)}`;
}

function readDate(text: string): string | null {
  let m = text.match(/(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/);
  if (m) return fixYear(Number(m[1]), Number(m[2]), Number(m[3]));
  m = text.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/);
  if (m && lookalikeDate(Number(m[1]), Number(m[2]))) return fixYear(null, Number(m[1]), Number(m[2]));
  // 12/02, 12.02, 12-02 (카드번호 1234-**** 같은 건 뒤에서 걸러진다)
  m = text.match(/(?:^|[^\d])(\d{1,2})\s*[\/.\-]\s*(\d{1,2})(?![\d])/);
  if (m && lookalikeDate(Number(m[1]), Number(m[2]))) return fixYear(null, Number(m[1]), Number(m[2]));
  return null;
}

function readTime(text: string): string | null {
  let m = text.match(/(오전|오후)?\s*(\d{1,2}):(\d{2})/);
  if (m) {
    let h = Number(m[2]);
    const mi = Number(m[3]);
    if (m[1] === "오후" && h < 12) h += 12;
    if (m[1] === "오전" && h === 12) h = 0;
    if (h > 23 || mi > 59) return null;
    return `${pad(h)}:${pad(mi)}`;
  }
  m = text.match(/(오전|오후)?\s*(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분)?/);
  if (m) {
    let h = Number(m[2]);
    const mi = Number(m[3] || 0);
    if (m[1] === "오후" && h < 12) h += 12;
    if (m[1] === "오전" && h === 12) h = 0;
    if (h > 23 || mi > 59) return null;
    return `${pad(h)}:${pad(mi)}`;
  }
  return null;
}

// 금액: '5,500원'처럼 원이 붙은 숫자 중, 잔액·누적·한도·포인트가 아닌 첫 번째
function readAmount(text: string): number | null {
  const re = /(-?\s*[\d,]{1,15})\s*원/g;
  let m: RegExpExecArray | null;
  const found: { value: number; at: number; tail: string }[] = [];
  while ((m = re.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 8), m.index);
    if (/잔액|누적|한도|잔여|포인트|적립|할인|캐시백/.test(before)) continue;
    const value = Number(m[1].replace(/[\s,]/g, ""));
    if (!Number.isFinite(value) || value <= 0) continue;
    found.push({ value, at: m.index, tail: text.slice(m.index + m[0].length, m.index + m[0].length + 6) });
  }
  if (found.length) {
    // '원' 앞에 붙은 숫자가 여러 개면 취소·잔액 같은 말이 가까운 것을 피하고 첫 번째를 쓴다
    return Math.abs(found[0].value);
  }
  // '원'이 없는 문자: 1,000 이상 쉼표 숫자나 네 자리 이상 수(날짜·시각·카드번호는 뺀다)
  const nums = [...text.matchAll(/(?:^|[^\d])(\d{1,3}(?:,\d{3})+|\d{4,9})(?![\d:\-/월일시분])/g)]
    .map((x) => Number(x[1].replace(/,/g, "")))
    .filter((n) => Number.isFinite(n) && n >= 100);
  return nums.length ? nums[0] : null;
}

function readIssuer(text: string): { id?: BankId; name: string } {
  for (const it of ISSUERS) {
    const m = text.match(it.re);
    if (m) return { id: it.id, name: m[0].replace(/\s+/g, "") };
  }
  return { name: "" };
}

const hangul = (t: string) => (t.match(/[가-힣]/g) || []).length;

// 가맹점 이름: 은행·날짜·금액·결제 같은 말을 떼고 남은 말 중 가장 그럴듯한 것
function readTitle(raw: string, amount: number | null): string {
  let s = raw.replace(/\u00a0/g, " ");
  s = s.replace(/[[(]\s*(?:web\s*발신|광고|국외|해외|SMS|MMS|자동|안내)\s*[\])]/gi, " ");
  s = s.replace(/[[(]\s*\d{2,4}\s*[\])]/g, " "); // 카드 끝 네 자리
  s = s.replace(/\d{4,}\s*[-*]\s*\*{2,}\s*\d*/g, " "); // 1234-****
  s = s.replace(/\*{2,}\d*/g, " ");
  s = s.replace(/(20\d{2})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}\s*일?/g, " ");
  s = s.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, " ");
  s = s.replace(/(?:^|[^\d])\d{1,2}\s*[\/.\-]\s*\d{1,2}(?![\d])/g, " ");
  s = s.replace(/(?:오전|오후)?\s*\d{1,2}\s*:\s*\d{2}(?::\d{2})?/g, " ");
  s = s.replace(/(?:오전|오후)\s*\d{1,2}\s*시(?:\s*\d{1,2}\s*분)?/g, " ");
  s = s.replace(/\d{1,2}\s*시\s*\d{1,2}\s*분/g, " ");
  s = s.replace(/-?\s*[\d,]{1,15}\s*원/g, " ");
  s = s.replace(/\d{4,}/g, " ");
  s = s.replace(/\S+님/g, " "); // 홍길동님
  s = s.replace(/0\d{1,2}[-)\s]?\d{3,4}[-\s]?\d{4}/g, " "); // 전화번호
  // [신한카드]처럼 대괄호에 든 은행 이름도 뺀다
  s = s.replace(/[[(][^\])]{0,12}[\])]/g, " ");
  s = s.replace(NOISE, " ");
  s = s.replace(/[|·•▶▷>~^_=+,;:!?"'`]/g, " ");

  const tokens = s
    .split(/\s+/)
    .map((t) => t.replace(/^[-.]+|[-.]+$/g, ""))
    .filter((t) => t.length >= 2 && !/^[\d,.\-*#%]+$/.test(t))
    .filter((t) => hangul(t) > 0 || /[a-zA-Z]/.test(t))
    .filter((t) => !ISSUERS.some((it) => it.re.test(t)));

  if (!tokens.length) return "";
  let best = 0;
  tokens.forEach((t, i) => {
    const score = hangul(t) * 2 + (t.length - hangul(t)) + (/\d/.test(t) ? 1 : 0);
    const bestScore = hangul(tokens[best]) * 2 + (tokens[best].length - hangul(tokens[best])) + (/\d/.test(tokens[best]) ? 1 : 0);
    if (score > bestScore) best = i;
  });
  // 붙어 있는 말은 가맹점 이름의 일부일 수 있어 두 개까지 이어 붙인다(스타벅스 강남점)
  const parts = [tokens[best]];
  for (const j of [best - 1, best + 1]) {
    const t = tokens[j];
    if (!t || t === parts[0]) continue;
    if (hangul(t) < 1) continue;
    if (parts.join(" ").length + t.length > 24) continue;
    if (parts.length >= 2) break;
    parts.unshift(t);
  }
  const title = parts.join(" ").trim();
  if (amount == null) return title;
  return title;
}

function readCat(title: string): string | undefined {
  return CAT_WORDS.find((c) => c.re.test(title))?.cat;
}

export function parseSms(input: string): SmsExpense {
  const raw = String(input || "").replace(/\r/g, " ").replace(/\n+/g, " ").trim();
  if (raw.length < 4) throw new SmsError("문자 내용이 비어 있어요");

  const amount = readAmount(raw);
  if (!amount) throw new SmsError("금액을 찾지 못했어요 (예: 스타벅스 5,500원)");

  const date = readDate(raw) ?? kstToday();
  const time = readTime(raw);
  const at = time ? new Date(`${date}T${time}:00+09:00`).toISOString() : new Date().toISOString();

  const incoming = /취소|환불/.test(raw) || (!/승인|결제|출금/.test(raw) && /입금/.test(raw));
  const issuer = readIssuer(raw);
  const title = readTitle(raw, amount).slice(0, 40) || (incoming ? "입금" : "카드 결제");

  const cardish = /승인|일시불|할부|카드|체크/.test(raw) && !/출금|이체|송금/.test(raw);
  let method: SmsExpense["method"];
  if (/현금/.test(raw)) method = "cash";
  else if (issuer.id === "shinhan" && (cardish || /나라\s*사랑/.test(raw))) method = "card";
  else if (/출금|이체|송금/.test(raw)) method = "transfer";

  return {
    date,
    at,
    amount,
    title,
    bank: method === "cash" ? "cash" : issuer.id,
    bankName: issuer.name || (issuer.id ? BANK_LABEL[issuer.id] : ""),
    method,
    cat: readCat(`${title} ${raw}`),
    incoming,
    raw,
  };
}
