# 미배포 기능 대장

마지막 정기 배포 이후의 기능 기대치와 열린 worktree를 기록한다.
작성·관리 규칙: [../RELEASE_PROCESS.md](../RELEASE_PROCESS.md).

기준점: 마지막 성공 프로덕션 실행 `438e5e86`(2026-11-09). 범위는 `438e5e86..main`.

## 2026-11-30 정기 배포 직전 정상 버전 (롤백용)

- main `scare-the-spire`: `408a0d47-3d5d-490b-9987-4db061b527f1` (2026-11-27 04:31Z)
- patch `scare-the-spire-patches`: `5cfceb94-c64a-4364-bf73-af336b7518aa` (2026-11-27 04:14Z)
- STS1 `scare-the-spire-sts1`: `8123902b-a62f-4650-b568-03764dfe9852` (2026-11-27 04:31Z)
- QA: CI 게이트(pre-push, patch:test, codex:validate, test:version-api, cf:build, cf:size 114 KiB gzip), testbed `cf:smoke --scope all` 258/258, `qa:cf:testbed` 16/16(첫 실행은 배포 직후 시간 초과 7건, 재실행 통과), 범위 spec 10종, mobile-viewport-qa(잉크투성이 ko·en·ja·달력·만들기, 짜퍼 허브·커넥션스·순위, 섀소식 ko·en, 메뉴, 풀·다브·밴텀·신비의 형상, 8개 프리셋). 320px 잉크투성이 카드 넘침은 `85b7bd45`로 고침. 다브 상세의 대사 탭 가림은 운영에도 있는 문제라 tasks/010 #81로 남김.

## 열린 worktree

| 이름 | 브랜치 | 목적 | 상태 |
|---|---|---|---|
| domain-migration-c54d7b | claude/domain-migration-c54d7b | 도메인 이전(레거시 호스트 안내, 리다이렉트, robots/sitemap) | 11커밋, main보다 332 뒤처짐. 2026-10-26 정기 배포에서 제외 |
| step3-reads | step3/reads | Supabase 이관 3단계: 읽기를 D1으로(`read.<group>` 플래그, 역사 강의서 요약 목록·R3r 원문) | testbed 확인 끝(모든 그룹 `read.<group>` = d1로 둠). `refactor/supabase-exit`에 병합 대기 |
| supabase-exit | refactor/supabase-exit | Supabase → D1 이관. 계획은 [SUPABASE_EXIT_PLAN.md](../SUPABASE_EXIT_PLAN.md) 7절 | 2~5단계 코드를 2026-11-09 운영에 냈다(`438e5e86`). 운영은 5단계(모든 `source.<group>` = d1, 동기화 꺼짐, 쿠키 신원, 직접 쓰기 닫힘)다. 6단계 클라이언트 정리는 작업 묶음 WP0~WP-W가 병합됐고 WP-Z(WP-B 패치 릴 포함)는 병합 대기, 배포 전 |
| step6-* | step6/<묶음> | 6단계 작업 묶음([STEP6_PLAN.md](../supabase-exit/STEP6_PLAN.md) 3절). 묶음마다 `.claude/worktrees/step6-<묶음>` | `step6/wp-z`가 마지막(`step6/patch-reels` 병합). `refactor/supabase-exit`에 병합한 뒤 worktree와 브랜치를 지운다 |
| supabase-exit | refactor/supabase-exit | Supabase → D1 이관. 계획은 [SUPABASE_EXIT_PLAN.md](../SUPABASE_EXIT_PLAN.md) 7절 | 2~5단계 코드를 2026-11-09 운영에 냈다(`438e5e86`). 운영은 1단계 화면 전환(전 그룹 api)과 2단계 동기화·그림자가 켜져 있다. 3단계부터 계속한다 |

## Supabase 마이그레이션

| 파일 | Rollout | Order | 적용 | 확인 |
|---|---|---|---|---|
| `20261115000000_drop_favorite_tournament_plays_read.sql`(tasks/010 #67: 이아저? 월드컵 플레이 기록 `favorite_tournament_plays`의 anon 읽기 정책과 select 권한 삭제. 읽는 클라이언트 없음, 되돌리기 `favorite-plays-read/rollback_favorite_tournament_plays_read.sql`) | contract-cleanup | later-release(읽는 앱이 없어 순서와 무관하게 안전하다. 사용자 승인 때 앞당길 수 있다) | 적용 안 함 | 로컬 PGlite `pnpm test:write-gate` 통과 |
| `20261109150000_worker_read_actor.sql`(4단계 쿠키만 있는 신원의 개인 읽기: 프로필·퍼즐상자 읽기 RPC 넷의 `worker_*` 래퍼, service_role만. 되돌리기 `worker-read-actor/rollback_worker_read_actor.sql`) | db-first-additive | before-push(어느 env든 `identity.mode = cookie` 전. testbed는 이미 cookie라 그 전까지 프로필 통계·활동과 퍼즐상자 `me` 읽기가 실패) | 적용 안 함(`step4/prereqs`) | 로컬 PGlite `pnpm test:write-gate` 통과(개인 읽기 22가지 동등, 되돌리기 두 번) |

## D1 마이그레이션

`d1/migrations/`. 운영 DB는 그 표를 쓰는 코드가 나가기 전에 적용한다(`npx wrangler d1 migrations apply slseoun-prod --remote`,
사용자 승인).

| 파일 | testbed(`slseoun-testbed`) | 운영(`slseoun-prod`) |
|---|---|---|
| 0007(4단계 전제: 토큰 서명 키 목록과 폐기 `api_verification_keys`, Worker 소유라 첫 복사의 다시 채우기가 건드리지 않음) | testbed 배포 때 적용(`step4/prereqs`) | 적용 안 함. 표가 없어도 지금과 같다(고정 키만, 1분에 한 번 읽기 실패) |
| 0008(작은 우편함 스레드 `contact_inquiry_messages`, 기존 운영자 답변을 첫 답글로 옮김. Worker 소유) | 2026-11-30 18:24 KST 적용(문의 답글 표 생김) | 2026-11-30 18:24 KST 적용(사용자 승인, 0009와 함께). `migrations list` 대기 없음. push 전까지 옛 코드로 단 운영자 답변은 스레드에 안 들어간다 |
| 0009(잉크투성이 순위: `puzzlebox_runs`·`puzzlebox_best`·`puzzlebox_board_stats`의 game CHECK에 `inky`, 표를 같은 이름으로 다시 만들고 행·인덱스 유지. db-first-additive, before-push) | 2026-11-30 18:24 KST 적용(행 수 유지, inky CHECK 확인) | 2026-11-30 18:24 KST 적용(사용자 승인). 전 runs 926·best 658·stats 74·players 111 → 후 927·659·74·111(그 사이 플레이 1판), inky CHECK·인덱스 3·FK 문제 0, 운영 커넥션스 순위 API 정상 |

## 긴급 배포로 QA 없이 나간 범위

- 2026-11-13 v0.113.0 패치노트 긴급 배포(작업 도구 `7d2f9a2a`)에 다른 세션 커밋이 같이 나감: `88fcf932`·`e9cec30e`(문의함 화면, dev 전용), `f2abe1a4`(`pnpm cf:limits` 스크립트), `97ec500b`·`d00b2be3`(/dev/admin CF 한도 탭, dev 전용), `7bdd202b`(문서). 운영 화면 영향 없음.
- 2026-11-25 v0.114.0 패치노트 긴급 배포(`618880a5`~`e4abb706`)에 `f820e6e4..618880a5`의 다른 세션 커밋 약 90개가 같이 나감. 운영 화면에 보이는 것: `nav-story-redesign`(상단바·메뉴·검색·이야기 /stories/<id>·인덱스 /compendium·/toybox·/vexing-puzzlebox·/menu, 커넥션스 /vexing-puzzlebox/connections 이동), `sts1-compendium-remaining-types`와 STS1 관련 레일·조우·의도·점수 페이지, STS2 점수 페이지(`c9442d74`~`a932b362`), 역사 강의 점수 화면(`581ef148`), 몬스터·이벤트 갤러리/목록 토글(`0e46481c`, `50b16da8`), NEW 표시 14일 만료(`1aebb756`). dev 전용: 게임 문구 카탈로그, OG 감사, 우편함 표시. 마이그레이션 없음. 스모크는 위 인덱스·이야기·/patches/0.114.0 응답 200만 봤다. 장소 등록부가 생성 JSON(`borrowed-game-copy`)을 import하는 순환 때문에 깨끗한 체크아웃 CI가 실패해 `2012aa7b`에서 빈 JSON을 먼저 깔고 생성하게 고쳤다.

## 기능 기대치

### inky
- Feature: 짜퍼에 잉크투성이(`/vexing-puzzlebox/inky`) 메뉴·허브 타일 추가. 잉클릿이 지운 카드를 문구·힌트로 되찾아 맞히는 일일 문제. 2026-11-29 오픈(`INKY_LAUNCH`): 오픈일엔 #1~#8(전 7일 + 당일)이 같이 열리고, 매일 0시(KST)에 하나씩 쌓인다. 첫 화면은 그날 문제, 지난 문제는 목록(`?list`)·`?p=`·←→로 푼다. 답 순서는 `data/vexing-puzzlebox/inky-schedule.json`(추가만, `scripts/generate-inky-schedule.ts`), 페이지에는 카드 이름이 아닌 24비트 키만 실린다. 진행은 브라우저(`sts-vexing-puzzlebox-v1`의 `inky`)에 제안·정답 제출·힌트만 저장하고 다시 계산한다. 목록·머리말은 번호 없이 날짜만("11월 29일"). 문제 만들기(`?make`, 목록·판 위 버튼, 끝난 판의 "이 카드로 문제 만들기"): 카드를 이름으로 찾거나 무작위로 고르고, 카드 문구를 드래그하거나 무작위로 시작 조각(2글자 이상, 40자 이내)을 정해 `?s=`(12자) 링크 복사. 받은 쪽은 "공유된 문제 · 시각"으로 그 카드를 그 조각부터 푼다(순위 없음). 일일 문제는 끝나는 순간 한 번 순위에 올라간다(`game=inky`, 보드 = 문제 번호, 서버가 힌트·문구 수·놓친 문구·정답 제출 수로 다시 채점, 최고 1300점). 끝난 판 아래 "N명 중 M위"·순위 보기, 순위 페이지에 잉크투성이 탭(날짜 보드, 참가·통과율·평균 점수·힌트도 실수도 없이 푼 비율·평균 실수·평균 힌트). 힌트 점수는 고정값(에너지 90·캐릭터 140·희귀도 95·유형 75). 튜토리얼은 실제 판 위에서 진행: 설명 → 문구(추천 문구 버튼, 제안하면 다음) → 힌트(목록을 펼치고, 하나 쓰면 다음) → 정답 칸, 대상 밖은 어둡게 막고 문구·힌트 단계는 건너뛸 수 있다. 첫 방문 한 번, `?`로 다시. 말풍선·진 판 배너·조각 이름은 게임 문구(`borrowed-game-copy`의 `inky`). 짜퍼 하위 페이지(커넥션스·베타 아트·잉크투성이·순위)는 탭 줄을 없애고 자기 토큰·이름·배경 아트·소개 문구로 머리말을 단다. 짜퍼 이름은 위 작은 링크(허브로). 커넥션스 보드 위 안내 줄은 머리말로 옮김.
- Expect: /vexing-puzzlebox에 잉크투성이 타일. /vexing-puzzlebox/inky 머리말 "잉클릿이 카드의 색과 문구를 지워버렸습니다. 잉크투성이를 벗겨내세요!", 첫 방문에 튜토리얼, 그날 문제 "11월 29일"(오픈일), 목록에 11월 22일~29일. 판을 끝내면 "N명 중 M위", /vexing-puzzlebox/rankings?game=inky&board=8에 그 기록. /vexing-puzzlebox/inky?make에서 카드·조각을 고른 링크가 그 조각부터 열림. /vexing-puzzlebox/connections 머리말이 속박의 사슬·커넥션스·"공통점이 있는 4개씩 4묶음을 만드세요!", 탭 없음.
- QA: `scripts/blank-card.selfcheck.ts`(일정, 공유 코드 왕복·키 충돌 없음, 저장 판 재생), tsc·eslint. dev 1024px: 튜토리얼 네 단계(추천 문구 제안 → 힌트 하나 → 정답 칸), 새로고침 뒤 진행 유지·튜토리얼 안 뜸, 세 번 틀려 실패 → 배너·공유 패널 → 복사한 `?s=` 링크로 공유 문제 열림. 375px: 목록·#7 화면, 가로 넘침 없음. `scripts/vexing-puzzlebox-score.spec.ts`(판 점수표·순위 점수·Worker 채점 164가지 일치, 불가능한 판 거절), `d1-write.spec.ts`, d1-schema check.py 0 실패 + 데이터 있는 DB에 0009 적용(행·FK·인덱스 유지). dev: 문제 만들기(이름 검색·드래그 "이번 턴에"·무작위·375px), 그 링크로 공유 문제, 11월 28일 실패 → 제출 200 "1명 중 1위" → 순위 탭·통계. 확인 못 함: `pnpm cf:build`·smoke, 이긴 판 화면, 운영·testbed D1 0009.
- Feature (영어판): 한국어가 아닌 모든 로케일(`/en/vexing-puzzlebox/inky` 등)은 영어 카드로 같은 일일 문제를 푼다(같은 카드, 같은 날짜, 매일 0시 KST, 순위 보드도 하나). 시작 조각은 두 언어 문구에 함께 있는 기준점(숫자, 카드 키워드, 같은 게임 팁을 가리키는 금색 단어, 에너지·별 아이콘 옆)을 문제 시드로 골라 그것을 담은 2~3음절/2~3단어로 정한다(656문제 중 634문제, 나머지는 언어별 무작위). 영어 문구는 단어 단위·대소문자 무시·3글자 이상, 숫자는 더 긴 숫자 안에서 안 맞는다(한국어도). 진행 저장은 언어별(`inky`/`inkyEng`), 순위 기록 `run`에 `lang`, 공유 코드 버전 필드가 언어(1 한국어, 2 영어)이고 다른 언어 페이지에서 열면 그 언어 페이지로 넘어간다. 화면 문구는 `serviceMessages.*.vexingPuzzlebox.inky`, 말풍선은 그 언어의 게임 문구. "한국어 전용" 표시는 없앴다.
- Expect (영어판): /en/vexing-puzzlebox/inky 목록 "Nov 30 … Nov 22", 11월 30일 문제가 영어 "Exhaust", 한국어 "소멸"로 시작. "DRAW PILE"은 맞고 "dr"는 막히고 "dra"는 놓침. 끝나면 "#1 of 1".
- QA (영어판): `scripts/inky-anchors.selfcheck.ts`(두 언어 기준점 일치), blank-card selfcheck 영어 매칭·공유 코드, vexing-puzzlebox-score spec(`lang` 저장·검증), d1-write spec. dev: 영어 판 실패 → 로컬 D1 `run.lang = "eng"`, 영어 문제 만들기 링크를 한국어 주소로 열면 /en으로 이동.
- Feature (닦기): 문구 버튼 "제안/Propose" → "닦기/Wipe". 맞힌 자리는 금색 필기 대신 잉크 얼룩이 한꺼번에 덮였다가 걸레가 위아래로 문지르며 왼쪽부터 차례로 닦여 드러난다(dev "닦기 연출" 패널로 조정, "날아오기"는 그대로).
- Feature (집중 화면·결과 창): 게임 화면 머리말은 날짜와 튜토리얼(이야기책 아이콘)만 남긴다. 판이 끝나면 결과가 창으로 뜨고(점수판·순위·문제 목록·문제 만들기·공유), 닫은 뒤 "결과 보기"로 다시 연다. 공유는 "잉크투성이 날짜 · 점수" + 문구 🟩🟥 + 링크(휴대폰은 공유 시트, 아니면 복사). PC에서 잉클릿은 카드 아래 왼쪽에 서고 말풍선은 그 오른쪽에 떠서 문구 목록이 펼쳐져도 움직이지 않는다. 시작 조각은 한국어 3음절·영어 한 단어. 문제 만들기: 카드 문구 위에서 드래그(더블클릭은 띄어쓰기 사이 한 단어), 고른 곳 밖은 흐리게, 옆에 실제 문제 미리보기, 규칙(2~3글자 / One word)을 어기면 미리보기에 빨간 광택 테두리.
- Feature (dev): 빈 카드 dev에 한국어/English 전환, 다시 하기(같은 카드·같은 시작 조각), 일일 문제 고르기(`?p=`: 운영과 같은 카드·시작 조각·점수표), 튜토리얼 실행·튜토리얼 문구 편집(두 언어 나란히, 고친 줄 복사).
- Feature (잉클릿 자리·문구): 1280px 이상에서는 잉클릿이 입력란 오른쪽 세 번째 칸(몬스터 자리)에 서서 왼쪽을 보고, 말풍선은 그 위 빈 곳에 뜬다(768~1279px는 카드 아래 왼쪽). 영어 시작 조각의 숫자 기준점은 옆 단어 하나를 함께("deal 5", "2 cards"), 문제 만들기 영어 규칙도 "한 단어, 또는 숫자와 그 단어". 튜토리얼 문구·문구 칸 안내(두 글자 이상으로 예측 / Guess a word) 수정.
- Feature (경로·달력): 잉크투성이 화면마다 경로가 있다. `/vexing-puzzlebox/inky/<YYYY-MM-DD>`(문제), `/calendar`(목록, 달력), `/make`·`/make-<카드 id>`(문제 만들기), `/<공유 코드 12자>`(공유 문제). 모두 셸 하나(`vexing-puzzlebox/inky/__id__`, Worker `staticServiceDetailShellAssetPath`, copy·check·smoke·testbed 등록). 루트와 머리말 토큰·제목은 오늘 문제를 이 기기에서 끝내지 않았으면 오늘 문제, 끝냈으면 달력으로. `?p`·`?list`·`?make`·`?s`는 없앴다(배포 전). 목록은 월별 달력(일요일 시작, 오늘 테두리, 날짜 칸에 상태 토큰). 끝낸 문제에 들어오면 결과 창이 바로 뜬다. 정답을 맞히면 잉클릿이 die 클립으로 쓰러진다. 문제 만들기 미리보기 카드가 규칙을 어기면 게임의 `NCardHighlight.red` 띠가 번쩍이며 켜진다. 복사 버튼은 누르면 버튼 글자가 "복사되었습니다"로 바뀐다. 확인 못 함: `pnpm cf:build`, check-cloudflare-static-assets, smoke. 순위 보기 링크는 아직 `?game=inky&board=` 쿼리.
- Feature (만들기·버튼): 문제 만들기는 카드를 고정해 들어오지 않는다(`/make-<카드>` 없음). 카드는 장난감 상자 카드 고르기(`DecisionsDecisionsPoolPicker`, `majors={["card"]}` 추가: 종류 줄 없이 카드만, 필터 없으면 전체 목록)로 고르거나 무작위. "무작위 문구" 버튼. 규칙 문구가 무엇이 부족한지 말한다(1글자: 너무 짧습니다, 4글자: 너무 깁니다, 영어 N words: too long). 미리보기는 게임과 같은 회전하는 빈 카드(`InkyBlankTile`, `blank-tile.tsx`로 게임과 공유). 튜토리얼 버튼은 게임 튜토리얼 팝업(`ftue_popup.png`)의 전구, 테두리 없음. 첫 방문자는 처음 여는 풀 문제(또는 공유 문제)에서 튜토리얼이 자동으로 뜬다. 공유 문구는 "잉크투성이 날짜 · 점수: N" + 링크(🟩🟥 없앰). 달력 위 "문제 목록" 제목 삭제. 버튼은 커넥션스 모양으로 통일(`buttons.ts`: 채운 금색 CTA 하나 + 테두리 보조). `pnpm dev`에서는 결과 창에 "다시 하기 (dev)"(그 문제 진행 지우고 처음부터). OG는 모든 하위 경로가 잉크투성이 기본 제목·설명·이미지(blade_of_ink), canonical은 루트.
- Feature (순위 언어): 잉크투성이 순위는 두 언어를 한 보드로 집계한다. `puzzlebox_best`는 잉크투성이만 "언어마다 첫 완료, 그중 낮은 점수"(같은 언어 다시 하기는 반영 안 됨, Worker X1c `inkyBestStatement`). run에 페이지의 게임 로케일(`locale`, 한국어 페이지만 kor, 나머지는 eng 카드)을 저장하고, 리더보드 X2가 `locales`(그 보드, 합계면 전체에서 푼 로케일)를 돌려준다. 순위 줄에는 로케일마다 국기 이모지(`GAME_LOCALE_FLAGS`, eng 🇺🇸, esp 🇲🇽). `queries.sql` X2 동기화, check.py 0 실패. 정답 검색 목록은 아트가 없는 카드(풀 카드 대부분)에 베타 아트를 보인다. 튜토리얼 전구는 팝업에서 따낸 `ui/ftue_bulb.webp`(석판 없음)이고, 끝난 판에서는 숨는다.
- QA (집중 화면): dev 1280px ?p=8 "2장 뽑"·영어 "2", 문구 목록 펼쳐도 잉클릿 그대로, 세 번 놓쳐 결과 창, 튜토리얼 문구 고쳐 실행. 운영 페이지 ?p=2 실패 → 결과 창(1명 중 1위·문제 목록·문제 만들기·공유 문구 확인) → 닫기 → 결과 보기 → 문제 만들기. 문제 만들기 강탈 드래그 "피해를" 통과·6글자 막힘·더블클릭 단어, 영어 Reave "Deal" 통과·두 단어 막힘. 확인 못 함: 캡처(브라우저 창이 가려짐), 375px, 휴대폰 공유 시트.
- Commits: `475e83d4`부터.
### contact-threads
- Feature: 작은 우편함 문의가 질답 스레드가 된다. 문의자는 프로필 "내 1:1 문의"의 각 문의 아래에서 답글을 여러 번 달고(한 시간 10번, 본인 문의만), 운영자는 /dev/admin 문의함에서 답글을 덧붙인다(덮어쓰기 없음, 빈 답글은 상태만 바꿈). 문의자 답글은 확인 중·답변 완료 문의를 접수로 되돌려 dev 우편함 표시가 켜진다(스팸은 그대로). 스레드는 D1 `contact_inquiry_messages`(0008)에만 있고, `admin_response`는 마지막 운영자 답글로 남아 우편함 점·읽음 처리는 그대로. 새 라우트 `POST /api/write/contact-inquiries/reply`(D1 소스만, Supabase면 503).
- Expect: /profile 문의 카드에 원문 → 운영자 답변·내 답글이 시간순, 그 아래 답글 칸. 답글을 보내면 바로 목록에 붙고, /dev/admin 문의함에서 그 문의가 접수로 보이며 "문의자" 답글이 스레드에 뜬다. 운영자 답글을 저장하면 기존 답변 아래에 하나 더 붙고 문의자 우편함 점이 켜진다.
- QA: `scripts/d1-write.spec.ts`(본인만·재접수·시간당 10번·시간순 읽기), `admin-d1-writes.spec.ts`(덧붙이기·상태만 변경), `pnpm test:api`·`pnpm test:d1-sync` 통과, d1-schema check.py 0 실패. 확인 못 함: 브라우저 화면(떠 있는 pnpm dev가 11:36 포트 변경 전 프로세스라 로컬 API Worker가 없음).
- Commits: 이 항목을 추가한 커밋.

### own-domain-move
- Feature: workers.dev → 자체 도메인 이전(크롤러로 계정 일일 10만 한도가 터진 2026-11-25·26 대응). main Worker가 맨 앞에서 옛 호스트 `scare-the-spire.flavono123.workers.dev`를 `LEGACY_HOST_REDIRECT`(wrangler.jsonc vars, 비우면 꺼짐) origin으로 같은 경로·쿼리 301(GET·HEAD)·308(그 밖). 기본은 `slseoun_idm` 쿠키 없는 요청(크롤러·첫 방문)만 보내고, 쿠키가 있는 기존 사용자는 옛 호스트에 남긴다(신원 쿠키·localStorage·IndexedDB가 호스트별). `LEGACY_HOST_REDIRECT_SCOPE=all`이면 전부. testbed·버전 미리보기 호스트는 안 건드린다. 배포 smoke는 `scripts/ci-smoke.sh` 하나로 모았고 1027(계정 일일 한도)은 경고 후 통과, 저장소 변수 `CF_SMOKE=off`면 smoke 단계를 모두 건너뛴다. 예전 휴면 설계 `claude/domain-migration-c54d7b`(공지·일정)는 쓰지 않았다.
- Domain: `scare-the-spire.com`(Cloudflare Registrar, 같은 계정 Free zone). Cloudflare 인프라(zone, DNS, Challenge Passage, Bot Fight Mode 꺼짐, apex·www Workers 커스텀 도메인, D1 두 개, Web Analytics 사이트)는 `infra/cloudflare`(OpenTofu, `bin/cf-tofu`, 토큰은 `.env.local`의 `CLOUDFLARE_ZONE_API_TOKEN`)가 import 블록으로 관리하고, `wrangler.jsonc`에는 custom_domain route가 없다(있으면 wrangler가 override_scope로 도메인을 덮어씀). Worker 코드·바인딩·vars·cron·workers.dev는 wrangler, `workers_dev: true`는 명시. 옛 workers.dev는 모두 새 도메인으로 간다(`workers/legacy-host-move.ts`). 검색엔진(UA)은 301, 브라우저 문서 요청은 링크 없는 넘기기 페이지: 그 호스트의 localStorage와 내 런(IndexedDB `scare-the-spire`/`runs`, 남의 공유 캐시 제외), `/api/auth/handoff`가 주는 2분짜리 신원 토큰을 text/plain 폼으로 새 도메인 `/__handoff`에 POST(Origin이 옛 호스트일 때만 받음) → 새 도메인이 `slseoun_id`를 새로 심고 저장소를 덮어쓴 뒤 요청한 페이지로 이동. 옛 호스트에 `slseoun-handoff-done`을 남겨 다음 방문은 바로 이동(새 데이터를 덮지 않음). 넘길 게 없으면 바로 이동. 안내 문구 없음. 쿠키 없는 API는 301·308, 신원 쿠키가 있는 API는 열린 탭을 위해 통과. www는 쿠키와 상관없이 apex로 301. `DEFAULT_SITE_ORIGIN`·`bin/ssy` prod·환경 `cloudflare-production`의 `NEXT_PUBLIC_SITE_ORIGIN`이 새 도메인. 섀소식(byrdispatch)의 workers.dev 이전 공지는 새 도메인에서도 숨김. Registrar(도메인 등록)는 provider에 리소스가 없어 대시보드에서만 관리.
- Expect: workers.dev를 쓰던 브라우저로 https://scare-the-spire.flavono123.workers.dev/ 를 열면 https://scare-the-spire.com/ 으로 넘어가고 프로필(닉네임·내 런·설정)이 그대로. Googlebot UA로 `curl -sI https://scare-the-spire.flavono123.workers.dev/compendium/cards` → 301. `curl -sI https://www.scare-the-spire.com/en` → 301 apex. `https://scare-the-spire.com/sitemap.xml`·canonical·`og:url`이 새 도메인.
- QA: `scripts/worker-routing.spec.ts`(301·308·쿠키 유지·all·꺼짐·다른 호스트), `scripts/ci-smoke.sh`를 1027 중인 운영·testbed에 실행(경고 후 통과). 도메인 붙인 직후 apex TLS·Worker 연결 확인(1027 응답). 확인 못 함: 한도 풀린 뒤 실제 응답.
- Commits: 이 항목을 추가한 커밋부터.

### game-text-tips
- Feature: 게임 문구의 금색 단어는 "팁 있음/없음" 둘 중 하나이고, 게임 코드에서 뽑은 데이터로 정한다(`scripts/generate-game-tips.py` → `data/sts2/game-tips.json`·`data/sts2/gold-tips/<로케일>.json`). 카드·유물·포션·파워·인챈트·고통의 옆 툴팁은 그 요소의 게임 팁 목록 그대로(카드는 금색 단어 이름 매칭 제거, 몬스터 팁 제거). 유물·인챈트·고통·도미니언 설명의 금색 단어는 데이터가 짝지은 팁에만 링크, 나머지 금색·색 글자는 강조만. 백과사전 키워드는 게임 문구가 쓰는 팁 28개(UI 팁 25개 제외, 옛 주소는 키워드 목록으로 308). 지어낸 금색 단어 툴팁 문구 삭제. `/dev/gold-words`는 팁 없는 금색 단어 목록(로케일별). 전수 감사 `pnpm game-tips:audit`는 커밋된 데이터만 읽고 배포 경로에 없다. 한국어 패치 노트의 리젠트 별 7곳은 `[gold:keyword]`로 강조만.
- Expect: /compendium/cards/coda 옆 툴팁에 와·초·키 선율, /compendium/cards/charge는 하수인 투하 카드 팁만, /compendium/cards/bone_shards는 방어도. /compendium/relics/bag_of_marbles의 "취약"은 취약 파워 링크, /compendium/relics/fishing_rod의 "덱"·"강화"는 강조만. /compendium/keywords 28개, /compendium/keywords/deck → /compendium/keywords 308. /patches/0.100.0의 덱·별은 강조만.
- QA: `pnpm game-tips:audit`(15개 로케일, 키워드 문구 대조·옆 툴팁 1412목록·금색 단어 전수), 자체 검사 5종, `patch:test`, `bin/ssy tags`(불일치 0), 워크트리 dev 1440에서 위 Expect 화면. 확인 못 함: 메인 사이트 전체 빌드와 Worker 308 실제 응답, 게임 화면과 나란히 놓은 캡처.
- Commits: `002b46ed`부터, 병합 커밋.

### hover-overlap
- Feature: 호버 팁이 설명하는 대상을 가리지 않는다. 카드는 테두리·배너·에너지 구슬을 상자 밖에 그려서(`b437d24e` 이후) 상자 기준으로 놓던 옆 카드 팁이 본체를 최대 74px 덮었다. 이제 모든 팁(옆 팁 묶음, 포털 키워드 팁, 패치 Worker 정적 카드 미리보기, 사이트 UI 팁)을 그려진 영역(`drawnRect`) 기준으로 트리거 옆에 놓는다(`placeBesideTrigger`, 화면에 맞는 첫 방향, 맞는 곳이 없으면 가장 많이 보이는 방향, 겹치는 자리는 고르지 않음). 옆 팁을 이미 띄우는 요소(유물·포션 등 히어로) 안의 금색 단어는 자기 팁을 또 띄우지 않고 링크·색만 남긴다(넓고 호버 가능한 화면, 폰은 탭 그대로).
- Expect: /compendium/cards/charge 하수인 투하 팁이 카드 왼쪽에 간격을 두고 뜬다. /compendium/relics/conductors_baton 히어로 호버에 와·초·키 선율 세 팁. /compendium/relics/kunai "민첩"에 마우스를 올려도 유물 위에 팁이 겹쳐 뜨지 않는다.
- QA: `pnpm hover:audit`(dev 1440, 카드·유물·포션·파워·인챈트·키워드·패치 1486쪽, 호버 12813번, 팁 11149개, 상시 묶음 239개: 겹침 0, 트리거를 감싼 트리거까지 검사), `hover-tip-layer`·`card-keyword-tips` 자체 검사. 확인 못 함: 1440 외 폭, 패치 Worker 빌드 산출물(정적 미리보기는 dev 패치 페이지로만 확인).
- Commits: `2f0477ef`부터, 병합 커밋.

### patch-deploy-speed
- Feature: 패치 Worker 배포 가속. patch:html을 코어 수만큼 프로세스로 나눠 렌더(결과물 동일), 매니페스트는 빌드당 한 번 읽음. CI는 scope·patch·main 세 job으로 나뉘고 패치 배포는 자기 대기열(`cloudflare-patch`)이라 다른 push의 main 빌드 뒤에서 기다리지 않는다. main 뒤 패치 재배포는 이 실행의 패치가 live이고 매니페스트가 같으면 건너뛴다. `scripts/patch-worker-deploy.sh`가 버전 메시지에 커밋을 남겨 옛 실행이 새 패치를 덮지 않게 한다. `/patches/latest`(언어별 포함)는 최신 패치로 302.
- Expect: 패치 push 뒤 Actions의 "Deploy patch Worker before main" job이 바로 시작, /patches/latest → /patches/0.114.0.
- QA: CI step 시간, prod /patches/latest·/en/patches/latest·/ja/patches/latest, 패치 상세 ko·en·ja, STS1 상세.
- Commits: `ce245aa4`부터.

### sts1-compendium-remaining-types
- Feature: STS1 백과사전 새 분류 8개([tasks/012](../../tasks/012-sts1-compendium-remaining-types.md)). 이벤트 52종(목록은 막·공용·사당, 상세는 게임 이벤트 화면: 패널·배너 제목·액자 그림·리본 선택지, 장면 이동, 무작위 결과 탭, 캐릭터별 본문, 승천 조절기, 선택지·결과에 마우스를 올리면 얻고 잃는 카드·유물·포션·저주와 싸울 몬스터 팝업, 선택지 아래 토큰 줄은 없음), 키워드(게임 키워드 47 + 구체 5 + 경지 3, STS1 툴팁 모양, 상세에 쓰는 카드·유물·포션·파워), 승천 1~20(단계마다 상세 페이지, 그 단계가 바꾸는 몬스터·이벤트·캐릭터·카드를 관련 레일에), 모드 43(커스텀 모드 화면 순서와 색, 일일 도전 표시, 게임에서 쓸 수 없는 6종은 "폐기됨"으로 따로, 게임에 아이콘이 없는 9종은 아이콘 없이, 같이 못 쓰는 모드는 관련 레일 줄로), 역병 13(유물 팝업 모양 상세, 쌓일 때 문구), 니오우(대기 동작 스파인, 버튼 위치별 섹션과 왼쪽 필터, 첫 보스 미도달 축복은 필터로, 선택지에 마우스를 올리면 주는 유물 팝업), 도전 과제 46(달성 아이콘 격자, 호버는 게임 툴팁만, 과제마다 상세 페이지), 점수 31줄(사망·승리 화면 줄 모양, 쓰지 않는 3종 따로, 맨 위 점수 계산기: 실제 시드에서 나올 수 있는 범위로 값이 맞춰짐 — 막별 엘리트 최대 8, 보스 수는 층·결과로 고정, A20 이중 보스와 심장 +1, 완벽함 ≤ 보스, 영웅 ≤ 엘리트, 승리 전용 줄은 사망 시 꺼짐; `pnpm test:sts1-score`). 이벤트 장면은 바이트코드에서 옮긴 `data/sts1/events/*.json`(형식은 그 README, 검사 `scripts/check-sts1-events.ts`를 CI에서 돈다), 문구·그림은 `extract-sts1-compendium.py --only extras`, 니오우 스켈레톤은 `render-sts1-monsters.mjs --npcs`. 멘션 호버·사이트맵·STS1 Worker 경로·게임 전용 로케일 목록까지. 게임이 툴팁을 띄우지 않는 이름 언급(기괴한 트로피의 긍지, 불치병의 판금 갑옷, 스타터 덱의 양자택일, 치명타의 하수인, 승천 10의 등반자의 골칫거리, 네온의 플라즈마, 하트브레이커의 타락한 심장, 기본으로의 회귀의 타격·수비, 둥지·콜로세움의 광신자)은 본문 링크로 잇는다. STS1 상세 전부(카드·유물·포션·파워·몬스터·캐릭터·이벤트·키워드·모드·역병·승천·도전 과제)가 STS2처럼 관련 리소스 레일 하나에 "관련 카드: a, b" 줄을 두고, 이름에 마우스를 올리면 미리보기(키워드는 게임 툴팁 상자만)가 뜬다. 연결은 양방향 관계 그래프(`src/lib/sts1/relations.ts`): 색칠된 게임 문구 속 이름, 쓰는 키워드, 파워 출처, 몬스터 행동, 이벤트 보상·전투, 캐릭터 풀, 모드·역병·도전 과제·점수·니오우 참조, 그리고 jar에서 뽑은 카드 미리보기·승천 단계 검사·코드가 만드는 카드/파워/몬스터/유물(`extract-sts1-compendium.py --only relations` → `data/sts1/relation-extras.json`). 새로 찾은 연결 전체와 아직 빈 항목은 [감사 문서](../../tasks/012-sts1-related-audit.md), 다시 뽑기는 `scripts/report-sts1-relations.ts`. 유물·포션·파워·역병 목록은 호버하면 STS2처럼 이름·설명 툴팁과 키워드 툴팁. 이벤트 본문의 "NL NL"이 두 번 줄바꿈된다(31종).
- Expect: /compendium/sts1/events/back-to-basics [단순]에 마우스를 올리면 네 캐릭터의 타격·수비 8장, /compendium/sts1/events/colosseum 두 번째 장면 [싸운다]에 노예 상인 2마리가 뜬다. /compendium/sts1/events/big-fish에서 [상자]를 누르면 다음 장면, [떠난다] 뒤 ↺ 처음으로. /compendium/sts1/events/the-mausoleum 승천 15에서 저주 확률 50%→100%. /compendium/sts1/keywords/exhaust 레일에 소멸 카드. /compendium/sts1/ascensions 줄을 누르면 그 단계 상세가 모달로 열리고 /compendium/sts1/ascensions/2 레일에 일반 몬스터 40종, /compendium/sts1/ascensions/15에 이벤트 23종. /compendium/sts1/keywords?keyword=artifact 레일은 관련 카드·유물·포션·파워(인공물)·역병 줄. /compendium/sts1/score-bonuses에서 하트브레이커를 고르면 층 54 이상·보스 4로 고정, 태초 엘리트 100 입력은 8. /compendium/sts1/modifiers/blight-chests 레일에 관련 역병 7개와 호버. /compendium/sts1/neow에서 니오우가 움직이고 왼쪽 "첫 보스에 닿지 못한 다음 판"을 누르면 두 번째 선택지 섹션의 2줄만 남고, "다음 세 전투…"에 마우스를 올리면 니오우의 비탄 팝업이 뜬다. /compendium/sts1/blights/grotesquetrophy 본문 "긍지를"과 관련 카드가 /compendium/sts1/cards/pride로 간다. /en·/ja 목록, /en 상세 200. 정적 파일 main은 목록 8×28 + 그림 약 +130, 상세 약 130×4는 STS1 Worker.
- QA: 로컬 dev 내장 브라우저(1440·375 폭)로 확인. 이벤트 52종 전 장면을 클릭 순회(승천 0·15 두 번, 깨진 문구 0). 8분류 게임 한국어 이름·설명 전수 대조 누락 0. 영어·게임 언어(ja·zh·de) 목록, en 상세 200. 확인 못 함: 게임 화면과 나란히 놓은 캡처(게임을 실행하지 못함), 원격 testbed, 이벤트 승천 15 외의 승천 분기(13 마인드 블룸 보상은 글에 숫자가 없어 표시 안 함).
- Commits: `af2ba850`부터.

### compendium-detail-parity-round
- Feature: STS1 상세를 STS2에 맞춘 묶음. 카드 정보 레일은 유형·희귀도·캐릭터 필 대신 게임 런 히스토리의 TinyCard(images/tinyCards, 색·희귀도로 물들인 레이어)와 영어명. 유물 상세는 목록 아이콘 대신 게임 유물 팝업(큰 그림), 포션·파워는 그림 위 게임 툴팁 상자, 역병·키워드·모드·승천·도전 과제도 툴팁 상자이며 모든 상세가 설명 속 키워드 툴팁을 히어로 옆(좁으면 아래)에 펼쳐 둔다. 정보 레일은 큰 제목·중복 설명 없이 필 + 영어명(키워드 활용형 목록 삭제). 몬스터 상세는 이름을 무대 아래로, 레일은 유형 필 + 하트·체력 필(현재 승천), 시작 효과·행동은 접히는 섹션, 의도 아이콘과 수치 한 줄. 몬스터 도감에 STS2식 탭: 조우(68개, MonsterHelper에서 추출한 고정·무작위·갈래 구성, 막·목록별 가중치, 시작하는 이벤트)와 의도(15종, updateIntentTip의 게임 툴팁, 쓰는 몬스터). 이벤트 그림 테두리는 게임처럼 검게 물들인 imgFrame. STS1·STS2 몬스터·이벤트 목록에 갤러리/리스트 전환(?layout=). 점수 줄마다 상세 페이지, 점수 페이지는 계산기와 기준표를 나란히 두고 넓은 화면에서 편집 중인 칸의 줄을 강조. STS2 점수 페이지 신설(/compendium/score, 네비 "점수"): ScoreUtility 공식 계산기와 점수 기준표(게임 오버 화면 문구·아이콘), 게임 코드 근거의 범위 제한, 같은 포커스 강조(`pnpm test:sts2-score`). 이어서: 갤러리/리스트는 lucide 아이콘 토글 버튼 하나, 양쪽 보기 모두 호버 시 무작위 행동 재생. STS1 조우 상세는 막별 전투 배경·아이언클래드·게임 좌표의 몬스터로 된 전투 장면(다른 구성 버튼). STS1 기준표는 단계 점수(돈 돈/골드의 비/골드가 좋아 등)를 도달한 단계 하나만 표시. STS2 점수는 게임 로직 이식(`src/lib/sts2/run-score.ts`)을 게임 DLL 하네스(`scripts/sts2-score-harness`)로 실제 런 947개(로컬 362, 역사강의서 585)에서 불일치 0 확인, 점수 페이지의 런 파일 계산과 역사강의서 런 요약의 점수 칩, 계산기 범위는 실제 런 근거(황금 나침반 2막 +2층, A10 승리 보스 4, 패배는 최대 3).
- Expect: /compendium/sts1/cards/blade-dance 레일에 초록 스킬 TinyCard + Blade Dance. /compendium/sts1/relics/snecko-eye는 유물 팝업과 혼란 툴팁. /compendium/sts1/monsters/slaver-blue 레일 "적 | ♥ 46-50", 행동 섹션. /compendium/sts1/monsters?view=encounters&encounter=gremlin-gang 무작위 4, /compendium/sts1/monsters?view=intents 15종. /compendium/sts1/events/scrap-ooze 검은 테두리. /compendium/bestiary?layout=gallery 타일. /compendium/sts1/score-bonuses 1440에서 승천 칸 클릭 시 오른쪽 승천 줄 강조.
- QA: 상세 타입별 1440·375, 도감 세 탭, 네 목록 갤러리/리스트 전환, 점수 계산기 포커스 강조, 조우 갈래·중복 표기. `pnpm exec tsx scripts/check-sts1-encounters.ts`, `pnpm test:sts1-score`(CI에도 추가).
- Commits: `82a4a3ab`부터.

### sts1-worker
- Feature: STS1 백과사전 상세(ko·en)를 별도 Worker `scare-the-spire-sts1`이 서비스 바인딩 `STS1_WORKER`로 다시 서비스한다(8cd3f7eb 되돌리기, main 정적 파일 예산 미사용). 게임 전용 로케일은 목록 모달로 308. main 애셋에 없는 `/_next/static`은 STS1 Worker에 묻는다. STS1 링크·댓글 링크·사이트맵·canonical이 다시 상세 페이지를 가리킨다. CI는 STS1 Worker를 main보다 먼저 배포한다. 설계는 [docs/designs/sts1-compendium-worker.md](../designs/sts1-compendium-worker.md).
- Expect: /compendium/sts1/cards/strike-r, /en/compendium/sts1/relics/burning-blood가 문서·RSC 모두 200과 `x-cf-static-page: compendium`, /cards/bash는 200과 `x-cf-static-page: legacy`. /ja/compendium/sts1/cards/strike-r은 /ja/compendium/sts1/cards?card=strike-r로 308. STS1 댓글 링크(sts1-codex:card:strike)는 /compendium/sts1/cards/strike#comments로 간다. STS1 목록 타일은 그냥 클릭하면 모달, 새 탭이면 상세. /sitemap.xml에 /compendium/sts1/<type>/<slug>가 다시 있다.
- QA: 위 경로들(문서·RSC), STS1 목록 타일 클릭·새 탭, 이야기·byrdispatch의 STS1 댓글 링크, /sitemap.xml, /compendium/sts1/cards/strike-r canonical. 브랜치에서 로컬만 확인함(cf:build 검사, pre-push, cf:size, 로컬 testbed 스모크 204/206, 기능 20/20, 새로고침 없는 이동 3/3). 원격 testbed(2026-11-18, `3642dce0`, STS1 testbed Worker 첫 배포): `cf:smoke --scope all` 204/206(실패 2개는 운영에도 있는 "Latest Korean/English patch" 옛 기대값), `qa:cf:testbed` 15/16(실패 1개는 운영에도 있는 게임 전용 로케일 prefetch 미완료, tasks/010 #80), 위 Expect 경로를 curl로 확인(ko·en 상세 문서·RSC 200 `compendium`, `/cards/bash` 200 `legacy`, `/ja` 문서 308·RSC 404는 병합 전과 같음, canonical, 사이트맵 STS1 상세 1,584개), 새로고침 없는 이동 4/4(ko STS1 상세↔상세, STS2 목록→STS1 상세, STS1 상세→STS2 목록, en 상세→상세, 페이지 오류 0). 확인 못 함: 운영 첫 배포(Worker `scare-the-spire-sts1`이 처음 생긴다), 이야기·byrdispatch의 STS1 댓글 링크, 목록 타일 새 탭 클릭.
- Commits: `640b452d`~`3c1ed6a8`, 병합 커밋.

### v0113-history-course-map
- Feature: 역사 강의서가 v0.113 런의 지도를 다시 그린다. 일반 런은 v0.113.0 지도 생성 규칙(휴식처 5행부터, 타입 큐 순서 유지, 경로 정리 후 보정 규칙, 하위 Rng로 섞기)을 따르고, 블리츠 런은 고정 일직선 지도(고대 → 몬스터·몬스터·상점·엘리트·보물·휴식처 → 보스)를 쓴다. v0.113 업데이트 전에 시작해 후에 끝난 런은 이전 규칙 지도로 돌아간다. 상단 바 보스 초상화는 그 막에서 싸운 보스를 보이고, 보스까지 못 간 막만 예측한다. 블리츠 상점 칸은 블리츠 상인 깔개에 품목 6개를 슬롯 순서로 깔고, 산 품목마다 한 단계씩 칸이 비며 보상이 그 칸에서 상단 바로 날아간다. 남은 선택 수 문구가 줄고(두 개 더 선택은 +1), 다 쓰면 남은 품목이 어두워진다.
- Expect: v0.113.1 일반 런(예: 프로필1 `1794965035.run`)과 블리츠 런(`1794919035.run`)의 지도에 캐릭터 위치와 지나온 경로가 나오고 칸을 넘기면 지도가 따라 올라간다. 블리츠 지도는 칸 8개짜리 한 줄이다. 각 막 보스 칸에서 상단 바 초상화가 실제 싸운 보스다. v0.111 이하 런은 그대로다.
- QA: 프로필1 런 191개를 `analyzeReplayRun`으로 확인(v0.113 런 전 막 경로 1개, 보스 불일치 0, 기존 v0.111 Spoils 3막 미매칭은 변경 전과 같음). 로컬 dev 브라우저(공유 끔, 외부 호스트 차단)로 블리츠·v0.113.1 일반·업데이트를 걸친 런 확인. 블리츠 상점 칸 39개를 재생해 품목 6개, 산 품목 수만큼 빈 칸, 남은 선택 문구 감소, 페이지 오류 0을 확인. 확인 못 함: v0.113 지도 세로 배치 공식(행 높이 반영)은 반영 안 함, 블리츠 상점의 남은 선택 문구는 게임 위치(깔개 맨 아래)라 재생기 하단 타임라인과 겹친다, 희귀 품목 반짝임(RareVfx) 없음, 카드 보상 묶음 배정은 보상 3장 기준.
- Commits: `25e71dd0`(다른 세션 커밋에 섞여 들어간 휴식처·보정 규칙과 블리츠 지도), `371dc81b`, `c1d21a82`, `338bc95b`.

### v0113-blitz-dread-compendium
- Feature: 백과사전 새 분류 둘. 블리츠 상점(`/compendium/blitz-shop`, 상인 품목 20종을 상인의 양탄자에 6칸씩 배치, 칸에 마우스를 올리면 게임식 툴팁, 클릭 시 상세 모달)과 드레드 권능(`/compendium/dominions`, 보스 12명의 권능과 드레드 규칙, 막별). 블리츠 필터는 분류(서비스 정의, 품목 2개 이상인 것만: 강화·카드 보상·인챈트·유물)·희귀도·저주, 정렬은 게임 순서·분류순·이름순과 방향. 인챈트·캐릭터 카드 보상은 템플릿 하나로 묶고 상세에서 값을 고른다. 드레드 필터는 막·분류(서비스 정의: 적 강화·플레이어 약화·피해·상태이상 추가). 두 상세 모두 관련 리소스 레일(소스에서 정의한 관계, `blitz-dread-relations.ts`): 블리츠는 인챈트·캐릭터·블리츠 저주 10장, 권능은 보스 전투·몬스터·파워·카드. 게임 로컬라이제이션 15개 언어, 검색 색인, 네비·백과사전 첫 화면 카드, 사이트맵, 권능은 설명 속 자동 링크·호버까지. 블리츠 품목은 이름("유물", "포션")이 일반 용어라 자동 링크 대상에서 뺐다.
- Expect: /compendium/blitz-shop에 양탄자 4장(6·6·6·2칸), 3열 칸의 툴팁은 왼쪽으로 열림, 분류 "인챈트"를 켜면 3개. /compendium/blitz-shop/card_enchant 상세에서 "활기"를 고르면 설명이 "카드 1장에 활기을(를) 인챈트합니다."로 바뀐다. /compendium/dominions 분류 "적 강화"·"플레이어 약화"는 4개, "상태이상 추가"는 2개(영겁의 모래시계·영혼 물교기). /compendium/dominions/kaiser_crab 레일에 관련 전투·몬스터(분쇄기·로켓)·파워(판금). /compendium/blitz-shop/glam 레일에 호화와 저주 10장. /en, /ru 페이지는 그 언어 문구. 정적 파일 약 +170.
- QA: 위 경로를 로컬 dev 브라우저로 확인함(ko·en·ru, 블리츠 툴팁·필터·모달·값 선택, 드레드 필터, 모바일 375 폭). 확인 못 함: `pnpm cf:build` 정적 파일 수, 패치 이력 칸(두 분류 모두 아직 없음), 터치 기기 툴팁(탭하면 바로 모달).
- Commits: `41afaf8e`부터, `d0623de2`(Worker 정적 라우팅에 두 분류 추가. 없으면 `pnpm cf:build`의 cf:assets가 막혔다).

### v0113-pets-compendium
- Feature: 백과사전 새 분류 펫(`/compendium/pets`). 게임이 `PlayerCmd.AddPet`으로 플레이어 편에 세우는 5종: 골골이(네크로바인더 소환), 그리고 `AddsPet` 유물의 워피·짹짹이·섀다인·파엘의 군체. 인덱스·상세 모두 게임 스파인 대기 동작으로 그리고, 스킨은 게임의 기본값(짹짹이 형태 1, 섀다인 머리 1+아이언클래드 눈, 파엘의 군체 눈). 상세 무대 밑에서 외형을 토큰으로 고른다: 짹짹이·섀다인 머리 1~4(스켈레톤에서 그 부위만 떼어 낸 그림, `scripts/render-sts2-pet-look-tokens.py`), 섀다인 눈은 캐릭터별 냠냠 쿠키 토큰, 파엘의 군체 외형(눈·뿔·가시·날개 중 하나). 토큰에 마우스를 올리면 그 외형 이름(머리 N, 캐릭터 이름, 눈·뿔·가시·날개)만 띄운다. 외형을 바꾸면 고른 행동이 풀린다. 게임이 트는 행동(골골이 공격·쑤시기·피격·사망·부활, 워피 피격·사망, 짹짹이 공격, 섀다인 공격·진화, 파엘의 군체 방어·잠들기·깨어나기)은 몬스터처럼 오른쪽 "행동" 레일에서 재생하고, 고른 행동을 다시 누르면 풀린다. 상세 무대는 대기와 제자리 액션을 담는 고정 프레임(스켈레톤에서 계산)이라 액션마다 화면이 다시 잡히지 않는다. 설명은 게임 문구(유물 설명, 골골이는 "소환" 툴팁, 워피는 체력 변수가 없는 이벤트 문구). 상세 기본 정보 레일은 몬스터처럼 영어명만 두고, 관련 리소스 레일(게임 문구에서 펫 이름, 골골이는 "소환"까지 금색으로 언급하는 카드·파워·유물·포션·이벤트, 그리고 유물이 건드리는 카드). 반대쪽으로 카드·유물·파워·포션·이벤트·고대의 존재 상세에 "관련 펫" 줄. 검색, 호버, 자동 링크(유물과 이름이 같은 펫은 유물이 먼저), 네비·백과사전 첫 화면 카드, 사이트맵. 필터는 없다(어느 기준으로 나눠도 한 마리짜리 묶음이 생김).
- Expect: /compendium/pets에 5마리. /compendium/pets/osty 레일에 캐릭터 네크로바인더, 유물 3(뼈 플루트·구속된 성물함·해방된 성물함), 카드 26, 파워 6, 포션 뼈다귀 영액. /compendium/pets/byrdine에 "진화 전: 짹짹이". /compendium/cards/poke, /compendium/relics/wuppy, /compendium/ancients/pael, /compendium/events/byrdonis_nest 레일에 관련 펫. /en/compendium/pets/byrdpip은 영어 문구. 정적 파일 약 +50.
- QA: 위 경로를 로컬 dev로 확인함(ko·en, 역방향 레일 6종). 확인 못 함: 화면 캡처(브라우저 창이 숨겨져 있었음), `pnpm cf:build` 정적 파일 수, 캐릭터 상세의 관련 펫(캐릭터 상세엔 레일이 없음).
- Commits: `f4df2a78`(데이터. 다른 세션의 블리츠 승천 변경이 섞여 들어감), 그 다음 화면 커밋.

### v0113-blitz-ascension
- Feature: 승천 백과사전에 블리츠 승천. 블리츠 승천 1~5는 게임에서 일반 승천 2·4·8·9·5를 그대로 쓴다(`AscensionHelper.GetLevelForBlitz`). 인덱스에 "게임 모드"(기본·블리츠, 게임 번역) 필터: 둘은 각자 켜고 끄는 필터이고 처음엔 아무것도 켜지 않아 기본(11)과 블리츠(6)가 모드별 묶음으로 다 나온다. 블리츠 묶음은 블리츠 단계 순으로, 게임의 블리츠 아이콘(초록 번개, `packed/character_select/blitz_top_bar_icon.png`)과 연두 숫자, 밑에 "승천 N". 0단계는 게임처럼 숫자 없음. 상세에 "블리츠 N" 배지, 검색·자동 링크 별칭 "블리츠 승천 N"/"Blitz Ascension N". 새 페이지 없음.
- Expect: /compendium/ascensions 처음엔 17개(기본·블리츠 묶음), "블리츠"만 켜면 6개(0~5, 초록 번개), 1=지친 여행자(승천 2), 5=등반자의 골칫거리(승천 5). /compendium/ascensions/level_08 상세에 "블리츠 3". /ja/compendium/ascensions 필터 이름은 ゲームモード·スタンダード·ブリッツ.
- QA: 위 경로를 로컬 dev로 확인함(ko 인덱스·상세, en 상세, ja 필터 이름). 확인 못 함: 모바일 폭 화면 캡처(브라우저 창이 숨겨져 있었음).
- Commits: 데이터 쪽(`blitzLevel`, 게임 모드 이름)은 펫 세션 커밋 `f4df2a78`에 섞여 들어갔고, 화면은 그 다음 커밋.

### byrdispatch-2026-11-19
- Feature: 섀소식 2026-11-19(ko·en, 캡처 2장). 백과사전 새 메뉴 블리츠 상점·드레드 권능·펫은 섀소식 제목에 메뉴 아이콘과 링크가 붙고, 다음 섀소식이 나올 때까지 네비 백과사전(STS2) 드롭다운 행에 NEW, 백과사전 아이콘에 초록 새 서비스 점이 뜬다(장난감 상자 새 서비스와 같은 방식). main 네비(STS1 Worker 상세 포함)와 patch Worker 네비가 같은 데이터를 읽는다.
- Expect: /byrdispatch 맨 위가 2026-11-19, 블리츠 상점 목록·카드 모음집 태그 필터 캡처가 보인다. /, /patches/<버전>, /compendium/sts1/cards/strike-r 네비의 백과사전 아이콘에 초록 점, 드롭다운에 블리츠 상점·드레드 권능·펫 NEW. /en에서도 같다.
- QA: 로컬 dev /byrdispatch(제목 아이콘·링크, 초록 점, NEW 3행). 확인 못 함: patch Worker·STS1 Worker 네비는 testbed에서 본다.
- Commits: `b743c5de`, `b489b0d0`, `3c5c251e`, `e7100ee3`.

### byrdispatch-2026-11-30
- Feature: 섀소식 2026-11-30(ko·en, 캡처 6장 + 와 초 키 호버 GIF). NEW는 이제 장소 등록부를 손대지 않아도 최신 섀소식의 `### <장소 한국어 이름> (new)` 제목으로 켜진다(`byrdispatchSectionTitle`은 이름이 다를 때만). 이번엔 잉크투성이·점수(STS2)·점수(STS1). 메뉴 아이콘에 새 서비스(초록)와 새 글(노랑) 점이 같이 있으면 둘 다 겹쳐 보인다.
- Expect: /byrdispatch 맨 위 2026-11-30. /menu와 상단바 메뉴 패널에 잉크투성이·점수 둘에 NEW. 새 글이 있는 상태에서 상단바 메뉴 지도 아이콘에 노란 점이 초록 점 왼쪽에 겹친다.
- QA: 로컬 dev /byrdispatch(이미지 크기), /menu NEW 3곳, /dev/nav-indicators 두 점(dev 서버가 globals.css를 다시 빌드하지 않아 규칙을 페이지에 넣어 확인), `pnpm byrdispatch:new-check`. 확인 못 함: patch Worker 상단바.
- Commits: `5c7a2ec6`, `51b47e17`, `49f5e8a7`.

### v0114-ancient-talks
- Feature: v0.114 풀과 아키텍트·다브·니오우 대사(캐릭터 상세 9개, 다브·니오우 상세에 풀 탭). `scripts/sync-sts2-ancient-dialogues.py`가 로컬라이제이션에서 캐릭터·고대의 존재 대사 목록을 다시 만들고 CI가 `--check`. 네크로바인더 한국어 대사 두 줄 수정 반영. 캐릭터 상세 대사와 아키텍트 이름이 게임 언어 문구로(게임 전용 언어가 영어로 나오던 것 수정).
- Expect: /compendium/characters/fool 아키텍트 #1 "너는 대체 누구냐?", 다브 #1 "자네 그 밑에 뭘 숨기고 있는 건가?". /compendium/ancients/darv 풀 탭. /ja/compendium/characters/fool アーキテクト.
- QA: 위 경로(로컬 dev), `validate-sts2-ancient-dialogue.ts`, `codex:validate`. 확인 못 함: 캐릭터 상세의 아키텍트 탭 아이콘은 여전히 글자(아키텍트 그림 없음).
- Commits: `43ddde3d`.

### v0114-followups
- Feature: 놓친 v0.114 후작업. 역사 강의서 작은 카드의 색·희귀도·유형을 커밋된 사본 대신 `static:data`가 백과사전 카드에서 만든다(`src/generated/history-card-visuals.json`). 황제 게의 권능·밴텀의 권능 설명의 숫자(판금 7, 미끈거림 1·2). 질긴 생존력 등 `{OwnerName}` 파워가 저장된 옛 문구 대신 게임 언어 문구(게임 전용 언어에서 한국어로 나오던 21종 포함). 신비의 형상 파워 아이콘.
- Expect: 풀 런 덱에서 궁술·모티프 희귀, 폭발성 화살·묵직한 사격·화살통 고급, 낙관·이중 사격 표시. /compendium/dominions/kaiser_crab "판금을 7", /compendium/dominions/vantom "1"·"2". /compendium/powers/mythic_form 아이콘.
- QA: 로컬 dev 위 경로, `check-history-card-lookup.ts`, 생성 결과를 옛 사본과 비교(다른 줄은 v0.114 변경 7개 + 괴짜 과학 기본 유형). 확인 못 함: 실제 풀 런 화면(로컬 API 없음).
- Commits: `9e33ea62`, `42e275f5`, `50ab027b`, `66e0af14`.

### v0113-codex-backfill
- Feature: v0.113.0 백과사전 백필(worktree `v0113-codex-backfill`을 `a822bf5c`로 병합). 새 캐릭터 풀(6번째 캐릭터: 타입·카드 타일 프레임·에너지 아이콘·필터·`[fool]` 색·캐릭터 페이지), 신규 카드 121·유물 17·포션 3·파워 39·이벤트 5·에포크 9·몬스터 2, 기존 카드 43장 갱신, 변경 기록(카드·유물·몬스터·이벤트·포션·파워), 베타 그림만 있는 유물·파워·에포크의 그림 표시, 티어 리스트·페이지스톰의 노랑/풀 색, 영문 짧은 이름 Fool, 패치 줄 생성과 옛 패치노트 공식 개명 반영, 패치 이력 인덱스 재검증(no-cache). 드레드 모드 값을 걸러 내도록 몬스터·조우 파서 수정.
- Expect: /compendium/characters에 풀이 6번째로 나오고 /compendium/characters/fool이 체력 77·골드 99·시작 덱을 보인다. /compendium/cards?card=FOOLISH_SHOT 모달이 풀 프레임으로 뜬다. /compendium/relics?relic=bath_robes가 베타 그림으로 뜬다. /patches/0.113.0의 새 이름이 모두 링크된다. /compendium/monsters/infested_prism 패치 이력에 v0.113.0이 있다. 옛 버전 선택 시 새 카드·유물이 보이지 않는다. 정적 파일은 약 16,000개.
- QA: 위 경로들(브라우저로 확인함: 캐릭터 목록·상세, 카드 상세·모달, 유물 모달, 패치노트 링크, 몬스터 이력). 확인 못 함: 영문 페이지 전체, 모바일 폭, 옛 버전 선택기, 티어 리스트·페이지스톰 색 선택기.
- Commits: `8cd3f7eb`(STS1 상세 내리기, 이미 배포)부터 `a822bf5c`까지.

### supabase-exit-step3-reads
- Feature: 화면 그룹별 읽기 저장소 플래그 `read.<group>`(supabase | d1). d1이면 GET이 D1에서 답한다. 역사 강의서 목록·상세·표지 편집기·코오오옴보 런 고르기가 두 답 모양을 다 읽는다.
- Expect: 플래그가 없으면(운영 기본) 아무것도 바뀌지 않는다. testbed에서 `read.<group>` = d1이면 화면이 supabase일 때와 같고, 역사 강의서 목록 답이 약 0.5 MB로 줄며(원문 없음), 상세와 표지 편집기가 `/api/read/history-run/raw`로 원문을 받는다.
- QA: testbed `/history-course`, `/en/history-course`, `/history-course/<run id>`, 목록의 표지 편집(주인), 코오오옴보 글쓰기의 도전 이력 참조, 백과사전 카드·유물 상세, 장난감 상자 피드들, 다채로운 철학자들, 퍼즐상자, 프로필, 문의. 모바일 320px ko·en
- Commits: step3/reads

### step4-prereqs
- Feature: Supabase 탈출 4단계를 운영에 켜기 전 필요한 것(`step4/prereqs`, refactor/supabase-exit에 합칠 브랜치).
  경로 플래그 env 기본값(`API_PATH_DEFAULT`, 빌드 `NEXT_PUBLIC_API_PATH_DEFAULT`), D1 토큰 서명 키 목록과 폐기
  (`api_verification_keys`, `scripts/verification-keys.ts`), worker 방식 역사 강의서 런 하나씩 공유(Supabase 원본),
  쿠키만 있는 신원의 개인 읽기(읽기 게이트, `20261109150000_worker_read_actor.sql`).
- Expect: 두 기본값을 넣지 않고 `write.history-runs = rls`, `identity.mode = token`이면 모든 화면이 지금과 같다.
  testbed(쿠키 방식, 모든 `write.<group> = worker`)에서 역사 강의서 업로드·공유가 "N개 공유 · M개 이미 공유됨"을
  지금처럼 보이고 Supabase `runs`에 원문 그대로 들어간다. 프로필·문의함·임시 저장·좋아요 표시 등 개인 읽기가 토큰 없이
  같은 값을 보인다(읽기 RPC 넷은 위 Supabase 마이그레이션 적용 뒤).
- QA: testbed `/history-course` 업로드·공유, `/profile`, 문의함 점, 페이지스톰 임시 저장, 이거 아님 저거? 좋아요·투표 표시,
  퍼즐상자 순위. 운영은 기본값과 마이그레이션을 넣는 배포 때.
- Commits: `step4/prereqs`의 커밋들.

### supabase-exit-step6-client
- Feature: Supabase 이관 6단계 클라이언트 정리. 브라우저에 `@supabase/supabase-js`와 Supabase 직접 경로(legacy 읽기·쓰기,
  Realtime 채널, supabase-js 세션 갱신·익명 가입)가 없다. 모든 데이터 호출은 같은 출처 `/api/read|me|write/*`와
  `/api/auth/claim`이고 신원은 서명 쿠키만 쓴다. CSP `connect-src`에서 `*.supabase.co`를 뺐다. `next build`는 아무것도
  읽지 않고, 패치 빌드는 셸 패치 릴을 배포된 사이트의 `/api`에서 굽는다(결정 D1 B안). CI 빌드에는 Supabase URL·키가
  없다. 플래그 CLI는 `path.<group>` legacy, `identity.mode` token, `write.<group>` rls를 `--old-client` 없이 거절한다.
- Expect: 화면은 지금(5단계 운영)과 같다. DNS로 `*.supabase.co`를 막은 새 브라우저에서 홈, 백과사전 상세 댓글·좋아요·반응,
  패치 노트 줄 댓글, 장난감 상자 피드·상세·쓰기, 조각모음, 역사 강의서, 퍼즐상자, 프로필, 문의가
  데이터와 함께 뜨고 쓰기가 된다. 다채로운 철학자들과 네비의 새 글 점·배달부도 `3669c1b2` 핫픽스 뒤에는 Worker가
  D1에서 읽는다(tasks/010 #75, #76 해소). `*.supabase.co` 요청 0, `securitypolicyviolation` 0, `/api` 409 0, "데이터베이스가
  응답하지 않습니다" 없음. 기존 supabase-js 세션이 있는 브라우저는 같은 uid로 claim한다(만료된 토큰은 Worker가 refresh).
  Worker가 409 `surface_legacy`를 주거나 표식 헤더가 없으면 legacy로 가지 않고 "데이터베이스가 응답하지 않습니다"를
  보인다. 셸 패치 `/patches/2026-11-12`, `/patches/2026-09-11`(14개 언어)의 변형 릴 15개 순서와 철학자 카드가 사이트
  `/api`의 최신 값과 같다. 그 릴 읽기가 실패하면 운영 패치 빌드가 멈춘다(지금과 같음. `ALLOW_BUILD_WITHOUT_API=1`로 우회). 미리 그린 HTML은 패치 릴 데이터를 빼고 6단계 전과 같다.
- QA: 병합 뒤 `pnpm cf:testbed` 전체와 공통 브라우저 확인(새 프로필 Chromium, `--host-resolver-rules="MAP *.supabase.co ~NOTFOUND"`,
  `slseoun_qa` 쿠키 없음): https://scare-the-spire-testbed.flavono123.workers.dev/ ,
  https://scare-the-spire-testbed.flavono123.workers.dev/c-c-c-combo ,
  https://scare-the-spire-testbed.flavono123.workers.dev/history-course ,
  https://scare-the-spire-testbed.flavono123.workers.dev/patches/2026-11-12 ,
  https://scare-the-spire-testbed.flavono123.workers.dev/en/patches/2026-11-12 ,
  https://scare-the-spire-testbed.flavono123.workers.dev/patches/2026-09-11 에서 (a) supabase.co 요청 0, (b) CSP 위반 0,
  (c) `/api` 409 0, (d) "응답 없음" 문구 없음. 기존 testbed Supabase 세션을 localStorage에 넣은 두 번째 프로필로 댓글
  하나를 써 uid가 그대로인지 본다. 배포 전 두 Worker의 직전 버전 id를 기록하고, 배포 뒤 운영을 같은 방법으로 확인한다.
  넘어갈 조건은 Supabase 로그에서 운영 referer의 `/rest/v1`, `/auth/v1`, `/realtime` 요청 0건이다.
- Commits: `refactor/supabase-exit`의 6단계 병합(`step6/wp0`, `wp-a`, `wp-p`, `wp-n`, `wp-c`, `wp-d`, `wp-h`, `wp-t1`,
  `wp-t2`, `wp-q`, `wp-w`, `step6/wp-z`(`step6/patch-reels` 포함)). OG D1(`step6/og-d1`)과 관리 도구(`step6/dev-tools`)는
  2026-11-09에 먼저 나갔다.

### code-read-cross-links
- Feature: 관련 리소스 레일과 이벤트 선택지 호버를 게임 코드에서 읽는다(`scripts/extract-code-relations.py` → `data/sts2/code-relations.json`, 손 표와 합집합). v0.113 신규 이벤트(전쟁군주의 성지·노누파이페의 대욕장·고문 박물관·뻔한 비밀의 폭포·곤경에 처한 워피)와 기존 누락(유물→카드 20, 유물→인챈트 6, 카드·유물·포션→파워)이 채워지고, 이벤트 ↔ 고대의 존재 레일이 새로 생긴다. 런타임에 굴리는 이벤트 값(대욕장 유물, 박물관 유물, 워피 체력 5%)을 모든 게임 언어에서 채운다. 패치 때 `pnpm codex:relations`, CI에 `pnpm codex:event-templates`.
- Expect: /compendium/events/shrine_of_the_warlord 레일 카드 3(서투름·강력한 방패·강력한 무기)·유물 강력한 날개·고대의 존재 탄스, "날개를 가져간다" 호버에 서투름+강력한 날개. /compendium/events/thermae_nonupeipe "노누파이페의 유물을 얻습니다", 호버에 죄책감+노누파이페 유물 9개, 레일에 노누파이페. /compendium/ancients/tanx 레일에 전쟁군주의 성지. /compendium/cards/mighty_shield·/compendium/relics/mighty_wings 레일에 전쟁군주의 성지.
- QA: 위 경로를 로컬 dev로 확인함(직접 페이지, 이벤트 목록 모달). 확인 못 함: 카드 176장·유물 86개에 늘어난 파워 레일 전수 화면, ko 외 언어 화면.
- Commits: `b91c7bc4`, `1cde02e9`, `4e33f5b3`, `a21c077b`(2026-11-19 `c624132b`까지 push), `23a293a2`, `8fdcd0ad`(선택지 미리보기가 종류별 4개 초과면 겹쳐 쌓고 +N. 대욕장 +5, 쓰레기 더미 +6, 레피 상자 포션 +59).

### shorts-sim-capture-tools
- Feature: 쇼츠용 전투 시뮬레이터(dev 전용 `/dev/combat-sim`)와 `pnpm shorts:capture`·`shorts:changes` 개선(0.113 쇼츠 요청). `monsters=`·`monsterHp=`, `hp=0`·`intents=0`·`ui=card`·`bgHeight`·`feetY`·`crop`·`layout=shorts`·`layer=`, 몬스터 사망, 카드 연출(애니메이션·타격 VFX·화면 흔들림·대상 화살표), `--layers`, `--no-flavor`·`--art-only`, 다운로드 버튼 재시도, `shorts:changes`의 `class`(new·same-tile·wording·tile_changed), 패치 날 보관 스크립트. 운영 번들에는 `public/images/sts2/vfx/hit`(10)·`combat-ui/fool`(6)·`combat-ui/targeting_arrow_*`(2)·휴식 장소 이미지 3장이 정적 애셋으로 들어가고, 유물 타일과 에포크 상세에 `data-capture-*` 속성만 더해졌다.
- Expect: 운영 화면은 그대로다(속성만 추가, 새 이미지는 참조하는 곳 없음). `/compendium/relics/byrdpip`·`/compendium/epochs/fool1_epoch` 화면과 이미지 다운로드가 지금과 같다. `pnpm cf:limits`의 main 정적 애셋이 약 20개 늘어난다(예산 19,500 안).
- QA: 없음(dev 도구). 확인함: 위 두 상세 페이지의 캡처, `pnpm test:combat-sim`, `tsc`.
- Commits: `1bf5c04b`부터 이 항목을 쓴 커밋까지(`scripts/`·`docs/COMBAT_SIM.md`·`src/app/(main)/dev/combat-sim`·`src/lib/combat-sim`).

### known-issues-fixes-2
- Feature: tasks/010 #62~79 처리(2026-11-15). 게임 요소 선택 창(코오오옴보·변형 작성, 코오오옴보 목록 필터)에서 Esc가 선택 창만 닫음(#63). 게임 전용 언어 페이지의 JS 끈 헤더 링크가 그 언어 접두사로 감(#64). 케미컬 X 상세가 읽기 실패와 없는 글을 구분(#73). 이야기를 쓸 때 목록이 100개로 잘리지 않음(#72). DOM 저장소 없는 브라우저가 첫 페이지 밖에서도 쓰기 가능(#74). 카드 20장의 수치·비용·X 비용·대상을 게임에 맞추고 ko 행이 영어이던 3장을 한국어로(#77). 무한의 컨베이어 접시 값 40 골드(#78). 파워 DIAMOND_DIADEM·DOOR_REVIVAL 폐기 표시(#79). 꺼져 있는 상세 OG 보강: 유튜브 썸네일 주소, 어려운 결정 제목(#69, #71). dev 전용·테스트: 관리 글 서비스 중복 키(#66), contact spec(#65). Supabase 마이그레이션 1건은 만들기만 했다(#67, 위 표).
- Expect: `/c-c-c-combo` 작성창에서 선택 창을 열고 Esc 한 번이면 선택 창만 닫히고 두 번째가 작성창을 닫는다. `/ja/compendium/cards`를 JS 없이 열면 헤더 둘째 줄 링크가 `/ja`, `/ja/compendium` …이다(ko·en 페이지는 그대로). `/en/compendium/cards/hemokinesis`가 Deal 15 damage, `seance`가 비용 1(강화 0), `begone`·`not_yet` 대상 Self, `all_for_one`·`bullet_time`·`jackpot`·`scrape`·`transfigure`에 X 비용 표시 없음. `/compendium/events/endless_conveyor`와 en 판에 40 골드. `/compendium/powers/diamond_diadem`·`door_revival`이 폐기 표시(회색). `/patches/changes`에서 이야기를 쓰면 줄별 이야기 수가 줄지 않는다. DETAIL_SHELL_OG와 마이그레이션이 꺼져 있어 운영 OG와 DB는 그대로다.
- QA: 위 경로들. 확인함: Esc 동작(Playwright, dev 서버, 고치기 전에는 실패), 케미컬 X 상세의 읽기 실패·없는 글 화면(Playwright 모의 응답), 빌드 산출물의 ja·de 헤더 링크, `scripts/contact.spec.ts` 5개, `detail-shell-og.spec.ts`, `api-identity-client.spec.ts`, `test:write-gate`, `i18n:validate`, `tsc`. 확인 못 함: 이야기 목록 잘림(브라우저), 영문 카드 20장 전체의 모달 화면, 실제 WebView(#74).
- Commits: `7b2b8616`, `c0ebccac`, `214ddf9b`, `464b2a45`, `ac1087ab`, `9a9ba0ff`, `6565fe37`, `50b4d6bb`, `ad97242e`, `1bd87ba8`, `ef686fa8`, `7624530b`, `9e13ff0e`, `8b93262f`.

### nav-story-redesign
- Feature: 상단바·메뉴·통합검색·슬서운 이야기 개편([docs/designs/nav-story-redesign/design.md](../designs/nav-story-redesign/design.md)). 메뉴 목적지는 장소 등록부 `src/data/place-registry.json` 하나에서 상단바 메뉴, 짜퍼 탭, 백과사전 첫 화면, Worker 정확 경로, 복사 스크립트, 검색 항목이 나온다. 상단바는 브랜드·패치노트(드롭다운)·메뉴(영역별 한 줄 패널, 휴대폰은 시트)·검색·프로필(언어 포함)이고 우편함은 모든 폭에서 오른쪽 아래에 뜬다. 패치 Worker도 같은 컴포넌트와 컨트롤러를 쓴다. 인덱스 페이지 /compendium(슬더스2·1), /vexing-puzzlebox(허브), /toybox, /menu를 두고 커넥션스는 /vexing-puzzlebox/connections로 옮겼다. 검색은 정확·앞부분·중간·단어·퍼지 단계로 점수를 매겨 한 목록으로 보이며 STS1 요소와 메뉴 목적지를 찾는다. 이야기 상세는 /stories/<id> 셸로 옮겼고 홈에 미리보기 릴과 행 썸네일을 넣었다.
- Expect: 데스크톱에서 메뉴·패치노트에 마우스를 올리면 열리고 누르면 /menu·/patches로 간다. 메뉴 패널은 NEW와 새 글 항목이 앞, 그다음 이 브라우저의 방문 수, 등록부 순서이며 넘치면 "+N 더보기". 375px에서 메뉴는 시트이고 뒤로 가기로 닫힌다. 검색 "분노"·"타격"·"니오우"는 첫 줄이 그 이름이고 "강타"는 STS2 카드가 STS1 카드보다 위. /stories/sts2-doormaker-removed는 문장·요소·댓글. 홈 릴은 슬라이드마다 확대가 다시 돈다. 정적 파일 main 약 +113(인덱스 3개·커넥션스·이야기 셸 28씩 + element-art.json 1).
- QA: 로컬 dev 내장 브라우저(800·375 폭)로 /toybox, /compendium, /vexing-puzzlebox, /vexing-puzzlebox/connections, /menu, /stories/sts2-doormaker-removed, /stories/blade-dance-shivs, / 확인. 로컬 patch:build 결과로 /patches/0.111.1 상단바 확인. spec: search:test, place-registry, nav-visits, toybox-nav, sts1-nav, nav-seen, comment-threads, detail-shell-og, worker-routing, next-routing-parity, patch:test. 확인 못 함: 이야기 행 썸네일·행 링크(dev에 API Worker가 없어 목록 대신 저장소 안내가 뜸), 원격 testbed, 이야기별 OG(운영은 `DETAIL_SHELL_OG`가 꺼져 있어 셸 기본 OG가 나간다, tasks/010 #32), playwright e2e(`contact.spec.ts`, `mobile-ux.spec.ts`는 고치기만 하고 돌리지 않음).
- Commits: `242bd8a8`(설계 문서), `a6f31969`, `65c1e24c`, `20212f9d`, `fcbea9d5`, `d9bfca03`, `5779b4fd`.

<!--
### <항목-id>
- Feature:
- Expect:
- QA:
- Commits:
-->
