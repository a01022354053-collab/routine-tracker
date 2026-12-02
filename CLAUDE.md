# 일상 매니저

사용자의 하루를 기록하는 개인 앱. Claude는 사용자의 **일상 매니저**다.

## 어디서 돌아가나
같은 화면 코드(`artifact/`)가 두 곳에서 돈다. 기록은 두 곳이 따로 가진다(구조는 같다).
- **웹** https://leeseung06.kro.kr — 사용자 한 사람만 쓰는 사이트(가입·이메일 없음). Vercel이 `main` 브랜치를 빌드한다(Next.js 16, `node_modules/next/dist/docs/`를 먼저 읽을 것). 들어가기 = 비밀번호 하나(Vercel 환경 변수 `APP_PASSWORD`), 맞추면 1년짜리 httpOnly 쿠키, 8번 틀리면 10분 잠김. 기록은 Supabase 표 `daily_docs`(`supabase/schema.sql`, RLS 켜고 정책 없음 → 브라우저는 못 붙고 서버만 비밀 키로). Vercel 환경 변수: `APP_PASSWORD`, `EXPENSE_TOKEN`(선택 — 결제 문자 웹훅 토큰, 없으면 `APP_PASSWORD`), `NEXT_PUBLIC_SUPABASE_URL`(또는 `SUPABASE_URL`), `SUPABASE_SECRET_KEY`(또는 `SUPABASE_SERVICE_ROLE_KEY`), 매니저용 AI 키 — 있는 것 중 이 순서로 쓴다: Gemini(`GEMINI_API_KEY`, 다른 이름이어도 값이 `AIza`로 시작하면 찾음, 모델 `GEMINI_MODEL` → gemini-3.8-flash → 3.5-flash → 3.7-flash → 3.1-flash-lite 순서로 바쁘면(503) 다음으로, 도구를 주고받는 중에는 앞 차례 모델(tool_use 블록 `via`)을 먼저, 무료 구간 — 사용자가 고른 것. 2.5-flash는 새 사용자에게 막힘. 들어온 상태에서 `/api/session?check=ai`로 키가 쓸 수 있는 모델과 모델별 시험 응답을 본다) → ChatGPT(`OPENAI_API_KEY` 또는 `sk-` 값, `OPENAI_MODEL` 기본 gpt-5.4-mini, 이 계정은 크레딧 없음) → Claude(`ANTHROPIC_API_KEY`). 키 찾기는 `src/lib/server.ts`의 `geminiKey`·`openaiKey`.
- **Claude 아티팩트**(비공개, 사용자만 열 수 있음): https://claude.ai/artifact/GAtreHbyjVG2J54DC15riv — 기록은 아티팩트 저장소(db). 직접 읽거나 고칠 때는 `ArtifactData` 도구(사용자가 부탁할 때만).
- 아티팩트 기록을 웹으로 옮길 때: 저장소 화면 '내려받기'(또는 `ArtifactData`로 모은 같은 모양 JSON) → 웹 저장소 화면 '백업 불러오기'. 같은 경로에 다른 기록이 있으면 덮어쓰기 전 내용을 `restored/<시각>`에 남긴다.
- 루트 `index.html`은 예전 GitHub Pages용으로 아티팩트로 넘겨주는 페이지다.
- 사용자는 앱에서 직접 체크하고, 감사한 점·운동·잔액을 적고, 앱 안의 매니저로 기록을 넣는다. 이 저장소에서는 코딩만 한다.

## 코드
- 화면(두 곳 공통): `artifact/index.html` 본문(doctype/head/body 없이 쓴다). `artifact/assets/app.js` 화면·저장·매니저 도구, `artifact/assets/fx.js` 배경 애니메이션, `artifact/assets/style.css`. 루트에 `app/` 폴더를 만들면 Next.js가 `src/app`을 무시하니 만들지 않는다.
- 웹 전용: `web/web.js`는 `window.claude`가 없을 때(웹) 같은 모양의 `window.claude`를 만든다 — db → `/api/db`(문서 경로 = `path`, 컬렉션 = `col`, 화면 복귀·30초마다 다시 읽기, 지우기 없음), sample → `/api/manager`(도구는 브라우저가 실행, 최대 8번 왕복, 사진은 줄여서 JPEG), downloads → 브라우저 내려받기. 비밀번호 화면(401이면 다시 묻고 이어서 함), 백업 불러오기(`window.__webRestore`), 로그아웃(`window.__webSignOut`)도 여기. `web/web.css`는 비밀번호 화면. app.js에서 웹에서만 할 일은 `window.__webMode`로 가른다(저장소 화면의 불러오기·로그아웃, 돈 관리 화면을 열면 `/api/quote`로 시세 갱신 10분에 한 번).
- 애니 썸네일: 마이애니리스트 사이트 검색 `myanimelist.net/search/prefix.json?type=anime&keyword=`(서버 `api/anime`이 대신 부름, 검색어는 영어·일본어 로마자, 썸네일은 `/r/116x180`을 뺀 원본 `cdn.myanimelist.net/images/anime/…`을 그대로 링크). Jikan API는 이 작업 환경에서 연결이 끊겨서 안 씀. 시리즈는 1기를 고른다. 처음 목록 79편은 2026-11-22 사용자가 보낸 것(사용자 표기는 `raw`).
- 서버(`src/lib/server.ts`에 쿠키 서명·Supabase 연결): `api/session`(들어와 있는지, 빠진 환경 변수 이름), `api/login`·`api/logout`, `api/db`(기록 읽기·쓰기, `_`로 시작하는 경로는 막음 — `_auth/login`은 틀린 횟수), `api/expense`(결제 문자 자동 연동 웹훅, 아래 '결제 문자 자동 연동'), `api/quote`(네이버 시세, `tools/stock-quote.sh`와 같은 규칙), `api/manager`(Gemini는 구글의 OpenAI 호환 주소 `generativelanguage.googleapis.com/v1beta/openai/`로, ChatGPT는 그대로 `openai` SDK로, Claude는 `@anthropic-ai/sdk`로. 브라우저와는 text·image·tool_use·tool_result 블록 모양으로 주고받고 서버에서 바꿔 준다. Gemini 3의 도구 호출 thought signature(`extra_content`)는 tool_use 블록의 `extra`에 담아 다음 요청에 그대로 돌려준다). 모두 쿠키가 있어야 한다.
- 홈 화면 앱(PWA): `public/manifest.webmanifest`(standalone, 세로), 아이콘 `public/icon-192.png`·`icon-512.png`·`icon-maskable-512.png`(둥글게 잘려도 되는 여백판)·`icon.png`(아이폰 180px)·`icon.svg`, 서비스 워커 `public/sw.js`(web.js가 등록, 늘 네트워크 먼저 받고 끊겼을 때만 마지막 화면, `/api/`·다른 사이트는 건드리지 않음 — 캐시 이름 바꿀 일이 생기면 `CACHE` 올리기). 들어오면 아래쪽에 '홈 화면에 앱으로 두기' 버튼이 뜬다(web.js, 홈 화면 앱으로 열었거나 '✕'로 닫으면 사흘 안 뜸, 저장소 화면에도 버튼): 안드로이드 크롬·삼성 인터넷은 설치 창을 바로 띄우고(beforeinstallprompt), 아이폰은 공유 → 홈 화면에 추가를 그림으로 안내, 카카오톡·네이버 등 앱 안 브라우저는 크롬(intent)·Safari(kakaotalk openExternal)로 열기. 아이폰 홈 화면 앱은 Safari와 쿠키를 따로 써서 처음 한 번 비밀번호를 다시 친다.
- 웹 빌드: `npm run build`/`npm run dev` 전에 `tools/build-web.mjs`가 `artifact/`를 `public/`(index.html·assets·private·web·vendor, .gitignore)로 옮기고 본문을 완전한 HTML로 감싼다. `/`는 `next.config.ts` rewrite로 `public/index.html`. 글꼴은 `artifact/fonts/`가 있으면 그것, 없으면(Vercel) CDN(Pretendard·Tossface jsDelivr).
- 글꼴은 `tools/fetch-fonts.sh`로 `artifact/fonts/`에 받는다(저장소에 넣지 않음). 아티팩트에는 이미 올라가 있어서, 코드만 고쳤으면 바뀐 파일만 `files`로 다시 올리면 된다.
- 아티팩트 다시 올리기: Artifact 도구로 `file_path: artifact/index.html`, `url`은 위 주소, 바뀐 파일만 `files`에 (예: `{"assets/app.js": "artifact/assets/app.js"}`). `capabilities`는 생략해서 그대로 둔다(지금: db 규칙 소유자만 읽기·쓰기, sample(사진 포함), downloads). 웹은 `main`에 올리면 Vercel이 다시 배포한다.
- 화면: `#week` 일정표(첫 화면) · `#today` 오늘 루틴(숨김)(달력 + 고른 날의 할 일 카드, 가로로 넘김) · `#archive` 저장소(달별 달성률, 날짜별 기록) · `#money` 가계부(2026-12-02 사용자 요청으로 메뉴에 켬) · `#fixed` 고정 지출(군적금은 적금 설정에서 저절로 + 직접 넣은 것, 이번 달 나갔어요/예정) · `#items` 내 물건(자주 쓰는 물건, 하나 가격, 가진 개수·단위, 사진 있는 건 입체 카드, '다 떨어졌어요'로 사고 싶은 것에 넣기) · `#shopping` 사고 싶은 것(예전 이름 '필요한 물건'·'살 것', 묶음별, 사진 있는 건 입체 카드, 가격 미정 가능, 체크하면 산 것) · `#anime` 애니 저장소(본 애니, 한 줄에 다섯 개 네모 박스, 마이애니리스트 썸네일 + 사용자 표기 제목, 누르면 크게·제목 고치기·다른 작품으로 바꾸기·빼기, '추가'는 MAL 검색). 컴퓨터(960px 이상)에서는 두 칸으로 넓게.
- **숨긴 화면**(2026-11-30 사용자 요청, 가계부는 2026-12-02에 다시 켬): 오늘 루틴·고정 지출·내 물건·사고 싶은 것은 `MENU`에 `hidden: true`로 메뉴·주소에서 빼고, 그 매니저 도구는 `HIDDEN_TOOLS`로 뺐다(코드·기록은 그대로, `hidden`을 지우면 다시 켜짐). 위쪽 레벨·XP·🔥도 HTML `hidden`으로 숨겼다. 아래 할 일·물건 설명은 다시 켜 둘 때를 위한 것.
- **결제 문자 자동 연동**(2026-12-02): 아이폰 단축어(자동화 → 메시지 수신 → 즉시 실행)가 결제 문자를 `POST /api/expense?token=앱비밀번호`로 보내면 가계부에 저절로 들어간다. 본문은 문자 내용 그대로(text/plain)나 `{ text }`/`{ message, amount, title }`. 토큰은 Vercel 환경 변수 `EXPENSE_TOKEN`(없으면 `APP_PASSWORD`)과 맞으면 되고, 로그인 쿠키가 있으면 토큰 없이도 된다. 문자를 읽는 규칙은 `src/lib/sms.ts`(신한·토스·카카오뱅크·농협·KB국민 등, 금액·상호명·날짜·은행, 취소·환불은 입금으로). 같은 문자를 2분 안에 두 번 보내면(문자 원문까지 같으면) 한 번만 남긴다. 넣을 때 그 통장 잔액이 있으면 그만큼 빼고 `applied`·`balhist`·`log/`에도 남긴다. 가계부 화면 맨 위 '📱 아이폰 문자 자동 연동' 카드가 설정 안내와 시험 결제(스타벅스 5,500원) 버튼을 연다.
- 일정표(`viewWeek`, `schedSheet`): 시간표가 아니라 하루 단위. 월~일 요일마다 카드 하나, 카드 안에 그날 할 것들(매주 반복). 시간·메모는 넣고 싶을 때만, 시간 있는 것이 시각 순으로 먼저. 오늘 요일 카드는 노란 글씨, 고른 요일 카드는 하늘색 테두리. 맨 위 '내가 하는 일' 패널(내려가도 위에 붙어 있음): 요일 버튼으로 고르고(요일 카드를 눌러도 됨) 일을 누르면 그 요일에 쏙 들어감(이미 있으면 안 넣음, 그 요일에 있는 일은 흐리게). 일 목록은 가로로 넘기고, '+ 새 일'로 추가, '편집'에서 눌러 빼기. 카드의 '+'는 직접 넣기(요일 여러 개·평일·주말·매일, 시간·메모), 줄을 누르면 고치기·빼기(시간 칸에 바로 커서). 시간은 타자로 한 칸에(`parseTimeText`: '19:00~21:00', '오후 2시-4시', '7시 반', '1930', 끝이 시작보다 이르면 오후로). 꾸밈 없이 일정표만.
- 할 일 정하기: 오늘을 보고 있으면 '내일 할 일' 칸이 늘 보인다(폰이 없는 날을 위해 전날 미리 정함). '+ 할 일 추가' 카드(날짜·종류·이름·아이콘·시간·양, 자주 하는 할 일, '넣고 하나 더'), '오늘 목록 그대로 가져오기', '고치기' 모드(눌러서 이름·시간 고치기, 빼기 = 숨김). 고친 할 일은 예전 값을 `history`에 남긴다.
- 돈 관리는 이 화면만 토스 다크 모드 디자인(납작한 카드 `--t-*` 색, 토스 파랑, Pretendard 큰 숫자, '~했어요' 문장). 입력은 수동이나, 카드·은행 결제 문자는 아이폰 단축어로 저절로 들어온다('결제 문자 자동 연동'). 내 자산(잔액 입력·내역 추가) → 계좌(누르면 토스식 계좌 상세: 잔액, 이 통장 내역, 잔액 기록) → 월급날 → 이번 달 소비(지난달 같은 기간과 비교, 예산 65만원 대비, 분류별) → 그 달 입출금 내역. 은행 자동 연결은 불가(오픈뱅킹·마이데이터는 허가받은 사업자 전용)라서, '은행 앱 캡처로 넣기'로 사진을 매니저에게 보내면 잔액·거래를 읽어 넣는다.
- 이번 달 관리(돈 관리 두 번째 카드, `monthPlan(mk)`): 한 달 = 월급날부터 다음 월급날 전날까지(`cycleRange`, 지금 달은 `curCycle()`). 들어온 돈(그 기간 '월급·급여·봉급' 입금, 휴일 대비 사흘 앞당겨 봄, 없으면 예상 월급 `money.salary` — 없으면 적금+65만) + 그 밖의 입금 − 고정 지출(`fixedRows()`) = 쓸 수 있는 돈 → 관리 목록 칸들 → **남은 돈: 지금 달은 계산이 아니라 '쓸 수 있는 돈' 통장(농협+신한) 실제 잔액**(사용자가 매니저에게 남은 돈을 말하면 잔액을 맞추고, 그 숫자가 그대로 보임), 지난 달은 기록으로 계산, 다음 달은 쓸 수 있는 돈. 하루에 쓸 수 있는 돈 = 남은 돈 ÷ 월급날까지 남은 날.
- 관리 목록(`budget/main`): 쓸 수 있는 돈을 칸으로 나눔(사용자 목록: 12월부터 클로드·애플뮤직 4.2만(구독·고정), 옷 7.2만, 출타 저축 20만, 저축 10만, 운동 10만, PX 10만, 비상금 3만). 칸 종류 spend(쓰는 돈)·save(모으는 돈)·fixed(구독·고정). 그 달 쓸 수 있는 돈이 base와 다르면 fixed 말고 나머지 칸을 같은 비율로(천 원 단위) 맞춘다. 칸별 쓴 돈 = 지출의 `budget`(칸 id)이나 내용에 칸 이름이 들어간 것, 모으는 칸은 이체 memo에 칸 이름이 들어간 것도. 돈 관리 '관리 목록' 버튼으로 고치고, 매니저는 `set_budget`.
- 잔액 반영: 내역을 기록할 때 '○○ 잔액에서 빼기/더하기'(기본 켜짐)면 그 통장 잔액을 바꾸고 기록에 `applied: { bank, delta }`를 남긴다. 숨기거나 고치면 되돌린다. 나라사랑카드(`method: 'card'`)는 신한 통장 돈이라 신한 잔액이 같이 줄고, 카드 칸에도 신한 잔액이 보인다. 매니저는 말로 들은 건 `apply_to_balance` true, 은행 앱 캡처에서 읽은 건 false.
- 통장 묶음: 쓸 수 있는 돈(농협·신한) · 따로 모으는 돈(카카오뱅크) · 그 밖의 통장(토스, 아직 안 정함). 통장 화면에서 바꾸면 `money/main.groups`에 남는다. 토스 아이콘은 `artifact/private/bank-toss.png`.
- 돈 관리 구성: 내 자산(묶음별 합계, 군적금, 주식) → 이번 달 관리 → 계좌 → 군적금 저금통(병 두 개가 차오름, 매달 10일 IBK 30만·신한 25만 자동 입금 기록, 만기=넣은 돈×2 정부 100% 매칭·이자 별도) → 주식 표(산 가격·지금 가격·전일 대비·손익, 한국식으로 이익 빨강·손실 파랑) → 나라사랑카드(입체 카드 `artifact/private/card-narasarang.png`, 카드 사용 = `method: 'card'` 지출, 이번 달 정리) → 월급날 → 소비 → 내역.
- 계좌 이체: 내 통장끼리 실제로 옮긴 돈을 숫자만 옮긴다(소비·수입 아님). 계좌 줄의 '이체' 버튼이나 내 자산의 '이체'. 이체 기록을 누르면 취소(잔액 원상복구, 기록은 removed로 남김).
- 주식 시세(웹): 돈 관리 화면을 열면 `/api/quote`로 받아 `stocks/main`을 갱신한다(10분에 한 번, 가격이 바뀔 때만 history에 쌓음).
- 주식 시세(아티팩트): 아티팩트는 바깥에 접속할 수 없어서, 예약 작업 '일상 매니저 주식 시세 갱신'(trig_01Kr3EFGi9EueK6q3P2RtCWL, 평일 KST 9:47·11:47·13:47·15:47)이 새 세션에서 시세를 받아 `ArtifactData`로 `stocks/main`의 holdings[].price·priceAt·quote·history를 갱신한다. 손으로 할 때는 `bash tools/stock-quote.sh 005930`. 토스증권과 같은 거래소 가격으로, 정규장과 넥스트레이드 시간외 중 더 최근 체결가를 쓴다(토스증권 내부 API는 로그인 브라우저 전용이라 못 씀). history는 지우지 않는다.
- 이미지: `artifact/private/card-narasarang.png`(나라사랑카드 견본 디자인), `bank-{nh,kakao,shinhan}.png`(은행 아이콘, 동그랗게 표시), `item-*.png`(상품 사진). 개인 정보가 없는 공개 이미지라 웹 배포를 위해 저장소에 넣었다. 사용자 개인 사진이나 개인 정보가 담긴 이미지는 저장소에 넣지 않는다.
- 매니저: 오른쪽 아래 동그라미(✦)를 누르면 지금 화면 위로 대화창이 열린다(휴대폰은 아래에서 올라오고, 컴퓨터는 오른쪽 아래에 뜬다). 메뉴의 '매니저와 대화'도 같은 창을 연다.
- 매니저 도구(`makeTools`, 32개 중 숨긴 화면 것 빼고 21개): 사이트에 보이는 기록은 전부 말로 바꿀 수 있어야 한다. 새 화면·기록을 만들면 그걸 바꾸는 도구도 같이 만들고, 매니저 지시문(`instructions()`)에 무엇을 할 수 있는지 적는다. 지금: 일정표(get_schedule·set_my_tasks·add_schedule·update_schedule·remove_schedule), 할 일(get_day·add/update/remove_todo·set_thanks·set_workout·set_weekly_split), 돈(set_balance·add_expense·add_income·update_expense·remove_expense·transfer·cancel_transfer·set_account_group·set_money_plan·set_fixed·set_budget·set_savings·set_stock), 물건(add_item·update_item·add_shopping·update_shopping), 애니(add_anime·update_anime), 찾아보기(get_data). 매니저가 바꾼 것은 대화창에서 되돌리기(`undoTurn`) — 새 컬렉션을 만들면 거기에도 넣는다. 못 하는 건 코딩뿐.
- 디자인: 밤하늘 게임 월드. 남색 배경, 팝 네온, 유리 패널, 숫자는 Unbounded, 한글은 Pretendard, 이모지는 Tossface. 군더더기 문구를 넣지 않는다.

## 저장소(db) 구조 — 규칙: 소유자만 읽고 쓴다
**기록은 절대 지우지 않는다.** 지울 때는 `removed: true`, `removedAt`을 붙여 숨기고, 고칠 때는 예전 값을 `history`에 남긴다. 문서도 지우지 않는다.
- `schedule/main`: `{ tasks: [{ id, title, emoji, at, removed? }](내가 하는 일, 없으면 app.js `DEFAULT_TASKS` = 사용자가 알려 준 전기·전기수학·경제 공부·심리학 공부·사이트 개발·사이트 이야기 제작·일본 브이로그 시청·운동, 저장된 목록에 없는 기본 일은 붙여 보임), blocks: [{ id, dow(0=일), title, emoji, memo?, start? 'HH:MM', end?, at, history?, removed? }] }` — 주간 일정표
- `days/<YYYY-MM-DD>`: `{ date, todos: [{ id, emoji, title, minutes?, amount?, done, kind?, note?, items?, removed? }] }`
  - `kind`: 없음(일반) · `dev`(사이트 개발, `note`=무엇을 할지) · `workout`(운동, 부위는 `workout/`에서) · `thanks`(감사한 점 3개, `items`)
- `workout/<YYYY-MM-DD>`: `{ date, part, plan }` — 없으면 주간 루틴의 그 요일 부위
- `settings/main`: `{ split: { "0": "하체", "1": "등", "2": "가슴", "3": "하체", "4": "휴식", "5": "등", "6": "가슴" } }` (0=일요일)
- `money/main`: `{ payday: 10, savings: 550000, spend: 650000, salary?, groups?: { toss: 'use'|'save'|'' }, balances: { nh, kakao, shinhan, toss }, balanceAt: { nh, ... } }` — 지금 잔액과 넣은 시각. salary = 예상 월급
- `fixed/main`: `{ list: [{ id, name, emoji, amount, day, bank, at, history?, removed? }] }` — 직접 넣은 고정 지출(군적금은 savings에서)
- `budget/main`: `{ from: 'YYYY-MM', base, at, items: [{ id, name, amount, kind: 'spend'|'save'|'fixed', emoji, at, history?, removed? }] }` — 관리 목록
- `balhist/<YYYY-MM>`: `{ month, items: [{ at, bank, amount }] }` — 잔액이 바뀔 때마다 쌓임
- `spend/<YYYY-MM>`: `{ month, items: [{ id, date, amount, title, type?, cat?, bank?, method?, applied?, budget?(관리 목록 칸 id), at, history?, removed? }] }` — 입출금 내역. `type: 'in'`이면 들어온 돈, 없으면 나간 돈. `cat`: food·snack·life·move·shop·phone·fun·etc. bank: nh·kakao·shinhan·cash
- `chatlog/<YYYY-MM-DD>`: `{ date, messages: [{ role, content, at, actions? }] }` — 매니저와 나눈 대화 전부
- `log/<YYYY-MM-DD>`: `{ date, entries: [{ at, text }] }` — 체크, 감사한 점, 메모, 운동, 잔액, 지출, 매니저가 한 일까지 바꾼 것 전부
- `savings/main`: `{ payday, lastMonth: 'YYYY-MM'(마지막 입금 달), lastMonthGuess?, match: 1, accounts: [{ id, name, short, color, monthly, initial, asOf, deposits: [{ month, date, amount, auto, at }], history? }] }` — 잔액 = initial + deposits. 앱을 열면 지난 월급날 입금을 달마다 한 번씩 저절로 기록한다
- `stocks/main`: `{ holdings: [{ id, name, code?, qty, avg, price, priceAt, quote?: { price, change, rate, open, high, low, status, tradedAt, fetchedAt }, history: [{ at, price }], changes? }] }`
- `transfers/<YYYY-MM>`: `{ month, items: [{ id, date, at, from, to, amount, memo?, removed? }] }` — 통장끼리 옮긴 기록
- `items/main`: `{ list: [{ id, name, sub, price(하나에), qty?(가진 개수), unit?(개·통·장·병), image?, emoji?, at, history?, removed? }] }` — 내 물건. 사진은 `artifact/private/item-*.png`
- `shopping/main`: `{ list: [{ id, name, option, price(null이면 가격 미정), qty, group, image?, done, doneAt?, fromItem?, at, history?, removed? }] }` — 사고 싶은 것
- `anime/main`: `{ list: [{ id, title(화면에 보일 제목), raw?(사용자가 보낸 그대로), malId, malTitle, year, type, image(MAL 썸네일 주소), url, at, history?, removed? }] }` — 애니 저장소
- `chat/log`: 예전 대화 문서(날짜별 `chatlog`로 옮겨졌고 `migrated: true`). 지우지 않고 둔다
- 저장소 화면의 '전체 기록 내려받기'는 위 전부를 JSON 한 파일로 준다(`downloads` 기능)
- 처음 넣은 기록은 `tools/seed.json`

## 규칙
- 감사한 점은 그날 자정 전까지만 적을 수 있고, 지나면 '탈락'으로 보인다. 다른 할 일은 지난 날도 체크할 수 있다(금요일은 폰을 내서 다음 날 체크).
- 달성률: 하루는 완료 비율, 한 달은 오늘까지 할 일이 있던 날들의 평균.
- XP: 끝낸 할 일은 걸린 분만큼(시간 없으면 30). 500 XP마다 레벨 업. 🔥는 연속 ALL CLEAR 일수.
- 돈: 월급날 매달 10일, 적금 55만원 자동이체, 실제로 쓰는 돈은 한 달 65만원. 통장은 농협, 카카오뱅크, 신한.
- 운동 루틴(체단): 금 등, 토 가슴, 일 하체, 월 등, 화 가슴, 수 하체, 목 휴식.
