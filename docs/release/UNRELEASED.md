# 미배포 기능 대장

마지막 정기 배포 이후의 기능 기대치와 열린 worktree를 기록한다.
작성·관리 규칙: [../RELEASE_PROCESS.md](../RELEASE_PROCESS.md).

기준점: 마지막 정기 배포 `9584e2fa`(2026-11-30). 범위는 `9584e2fa..main`.

## 배포 직전 정상 버전 (롤백용, 2026-12-01 Supabase 7단계 배포)

- main `scare-the-spire`: `ff5a66fa-0dfe-4c50-be13-6153b91b2563`
- patch `scare-the-spire-patches`: `5dfc46c0-6b21-4bc8-a147-6a162d4b0102`
- STS1 `scare-the-spire-sts1`: `7a8b77f8-a979-4cc6-93c1-f722cdb881d1`
- QA: testbed `cf:smoke` 258/258, `qa:cf:testbed` 15/16(남은 "record shells canonical"은 배포 직후 간헐 시간 초과로 단독 재실행 통과), claim `{}` → minted·`session:null`, `write.paused` on → 쓰기 503 `write_paused`·읽기 200, off 복구. 깨끗한 worktree에서 pre-push 통과(main 체크아웃에는 다른 세션의 추적 안 된 combat lab 파일이 있어 로컬 빌드가 깨졌었음).

## 긴급 배포로 QA 없이 나간 범위

- 2026-12-01 니오우스레터 11월호(28호)·커넥션스 #28 긴급 배포(`d2158b8ab..`): `1049ea579`(main·testbed cron 일정 OpenTofu로 비움), `49985b8b7`(wrangler.jsonc cron 주석), `0b9a436e0`(tasks/010 정리), `66f366441`·`4605f27ac`(휴대폰 토이박스 컨트롤과 떠 있는 배달부·우편함 여백), `3f297b4dc`(니오우스레터 2026-11, 커넥션스 #28, `sourceUrl` 선택값). 확인은 `pnpm patch:test`와 정적 patch 빌드뿐.
- 2026-12-01 두 번째 긴급 배포(`44021ba02..`): `fa4b2e5fc`(니오우스레터 Steam 링크를 이벤트 gid로), `994183dae`(v0.114.0 재성형 해제), `0f35348bc`(짜퍼 커넥션스·잉크투성이 새 글 점). 확인은 nav-seen·nav-visits·toybox-nav·vexing-puzzlebox 스펙과 tsc, dev 허브 타일 점 켜짐까지.
- 2026-12-23 니오우스레터 12월호(29호)·커넥션스 #29 긴급 배포(`5f4b364a6..`): `74e5cbbea`(니오우스레터 2026-12, 커넥션스 #29, 11월호 메가 크릿 링크)와 그 전까지 밀린 40커밋(dev 전용 땅파기 게임, 패치 노트 카드 팁 강화 전후 표기, v0.115.0 카드 이력·한국어 문구, 점수 페이지 밝은 종이 배경, `bin/`·에이전트 도구). 확인은 `pnpm patch:test`, 정적 patch 빌드, 니오우스레터·커넥션스 스펙뿐.

## 열린 worktree

| 이름 | 브랜치 | 목적 | 상태 |
|---|---|---|---|
| domain-migration-c54d7b | claude/domain-migration-c54d7b | 도메인 이전(레거시 호스트 안내, 리다이렉트, robots/sitemap) | 11커밋, main보다 332 뒤처짐. 2026-10-26 정기 배포에서 제외 |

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
| 0010(7단계 뒷정리: `outbox`·`sync_*`·`shadow_*` 7개 표 삭제. 읽고 쓰는 코드 없음, 운영 기준 미처리 거절·대기 원본 0건. 지우기 전 `wrangler d1 export`로 저장소 밖에 백업) | 2026-12-02 적용 | 2026-12-02 적용(사용자 승인). 이후 7단계 이전 버전(`ff5a66fa` 등)으로 되돌리면 그 버전의 outbox 쓰기가 실패하므로 롤백 대상에서 뺀다 |
| 0011(작은 우편함 작성자 스냅숏: `contact_inquiries`·`contact_inquiry_messages`에 `nickname`·`avatar_id`·`avatar_kind`·`palette_id`·`palette_swapped` 추가. 컬럼 추가뿐이라 이전 코드와 호환) | 적용 안 함(로컬 dev D1만 적용) | 적용 안 함. 이 마이그레이션 없이 새 코드가 나가면 문의 보내기·답글·지난 문의 읽기가 실패하므로 배포 전에 적용 |

## 기능 기대치

### supabase-exit-step7
- Feature: Supabase 이관 7단계. main Worker에서 Supabase 코드가 모두 빠졌다(outbox 쓰기·미러·2단계 동기화와 cron·그림자 읽기·REST 어댑터·4단계 쓰기 게이트·이관 플래그·`API_SUPABASE_*`·`supabase/`·pglite). 저장소는 D1, 쓰기는 worker, 경로는 api, 신원은 쿠키로 고정. 남은 런타임 플래그는 `write.paused`. 옛 토큰 claim(고정 ES256 키, 상수 issuer)은 180일 기한(약 2027-05)까지 남긴다. 브라우저는 Worker가 거절한 옛 Supabase 세션을 `{}` claim 뒤 지우고, 화면의 "나"는 claim한 uid를 먼저 본다. 매일 돌던 `d1-reconcile` workflow 삭제(GitHub에서도 비활성). `outbox`·`sync_*`·`shadow_*` 표는 2026-12-02 D1 마이그레이션 0010으로 testbed·운영에서 지웠다(백업은 저장소 밖).
- Expect: 댓글·좋아요·글쓰기·역사 강의서 공유·퍼즐상자 제출이 그대로 된다. 새 방문자 `POST /api/auth/claim {}` → 200 `minted`. 배포된 main Worker에 cron 트리거가 없다. `write.paused` on이면 쓰기 503 `write_paused`, 읽기는 정상.
- QA: worktree에서 tsc·lint·test:api·test:d1·worker-routing·api-identity 스펙·pre-push 통과. testbed smoke·qa:cf:testbed와 claim·쓰기 확인은 배포 세션에서.
- Commits: `9379e709`, `76d58151`, 병합 `bab11aaf`(`86571aec`).

### mailbox-threads
- Feature: 작은 우편함 스레드. 메시지마다 보낸 사람의 프로필 토큰과 닉네임(문의자는 보낼 때의 스냅숏, 운영자는 `data/contact-operator-profile.json`, 기본 패치아조씨·문을 만드는 자 토큰). 작은 우편함에 "지난 문의" 탭(프로필의 내 1:1 문의와 같은 목록). 운영자 답글을 확인하기 전까지 떠 있는 우편함·프로필 토큰·지난 문의 탭·해당 문의에 금색 점. dev 작은 우편함에서 운영자 프로필 구성. dev 서버의 개발 탭은 로컬 API Worker D1을 읽는다.
- Expect: 답변이 달린 문의가 있으면 점이 켜지고 지난 문의(또는 프로필)를 열면 꺼진다. 스레드에 "운영자 답변"·"내 답글" 대신 토큰+닉네임.
- QA: 로컬 dev에서 Playwright로 문의→운영자 답글→점 확인→지난 문의 탭→답글→프로필→dev 받은편지함까지 확인, `test:d1` 통과. D1 0011은 testbed·운영 적용 전.
- Commits: `84490bf1a`, `fb155b91f`, `a79db449e`, `b6d9d39ad`.

<!--
### <항목-id>
- Feature:
- Expect:
- QA:
- Commits:
-->
