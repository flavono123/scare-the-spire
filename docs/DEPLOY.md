# 배포 매뉴얼

이 프로젝트의 기본 배포 대상은 Cloudflare Workers Free다. main Worker는
`next build`가 prerender한 정적 페이지와 asset만 서빙하는 정적 전용
Worker이고(런타임에 Next/OpenNext 없음), patch Worker는 미리 생성한 정적
patch 페이지와 patch-local asset을 별도로 서빙한다. STS1 Worker는 main과 같은 빌드의
STS1 백과사전 상세 페이지를 싣고, main이 service binding으로 부른다.

## 사전 조건

- `pnpm` 의존성이 설치되어 있어야 한다.
- Wrangler가 Cloudflare 계정에 인증되어 있어야 한다.
- main Worker와 patch Worker의 기존 환경 변수는 `--keep-vars`로 유지한다.
- `.env*` 값은 Worker에 실리지 않는다. 브라우저용 `NEXT_PUBLIC_*`만 `next build`가
  클라이언트 코드에 넣는다. main Worker가 런타임에 읽는 값은 Worker 변수뿐이라,
  기록 셸 OG(`workers/detail-shell-og.ts`)는 Worker 변수 `DETAIL_SHELL_OG=d1`과
  D1 binding `DB`가 둘 다 있을 때만 동작한다. `wrangler.jsonc`가 운영과 testbed 모두에
  켜 둔다(2026-11-30, tasks/010 #32). 기록 셸 요청마다 D1을 한 행 읽는다.

## Main Worker

로컬 Worker 런타임에서 main Worker를 확인한다.

```bash
pnpm cf:preview
```

정적 전용 Worker라 `/dev` 페이지와 `/api/dev` route는 서빙하지 않는다(404
페이지). 개발 도구는 `pnpm dev`에서 확인한다.

프로덕션 main Worker를 배포한다.

```bash
pnpm cf:deploy
```

이 명령은 `pnpm static:data`, `next build --webpack`,
`scripts/collect-cf-assets.mjs`(`public/**`, `.next/static/**`, `BUILD_ID`),
`scripts/copy-cf-static-pages.mjs`, `scripts/prune-cf-unreferenced-assets.mjs`,
`pnpm cf:assets`, `pnpm cf:size`, `wrangler deploy --keep-vars` 순서로
실행된다. 결과물은 `.cloudflare/assets`다. `pnpm cf:assets`는 실제 Worker를
모든 prerender route에 돌려 렌더러가 필요한 route가 있으면 실패하고, Compendium
data chunk가 업로드에서 빠졌거나 게임 전용 로케일의 목록 모달 URL이 정적 페이지가
아니어도 실패한다. CI는 빌드 뒤 `pnpm css:check`로 낡은 CSS를 잡는다.

`pnpm cf:build`는 빌드한 커밋을 `.cloudflare/build-record.json`(업로드 밖)에
남기고 `pnpm cf:testbed -- --skip-build`가 이 기록을 확인한다.
`collect-cf-assets.mjs`가 asset을 바꿀 때 기록을 지우므로 `pnpm cf:preview`
빌드는 `--skip-build`로 재사용되지 않는다.

Workers Free는 버전 하나에 정적 asset 파일을 20,000개까지만 올린다.
운영 사용량과 추가 1건당 비용은 `pnpm cf:limits`와
[CLOUDFLARE_LIMITS.md](CLOUDFLARE_LIMITS.md)에 있다.

- `scripts/cloudflare-asset-excludes.mjs`에 맞는 `public/` 파일은 저장소에
  남기고 업로드에서 뺀다. Godot `.tres`/`.exr`, `spine-vfx.atlas`로 합쳐지는
  VFX별 atlas·png, 서비스가 쓰지 않는 원본(예: WOFF2의 원본 TTF)이 해당한다.
  빠진 파일을 서빙되는 파일이 참조하면 빌드가 실패하니, 쓰기 전에 목록에서
  지운다.
- 니오우스레터 이미지(`/images/neowsletters/*`)는 patch Worker가 전부 싣고
  main Worker가 `PATCH_WORKER`로 넘기므로 main 업로드에서 뺀다. 경로 목록은
  `PATCH_WORKER_PUBLIC_PREFIXES`이고, 이 경로는 위 참조 검사 대상이 아니다.
- `prune-cf-unreferenced-assets.mjs`는 서빙되는 HTML·RSC·JSON·CSS에서
  닿지 않는 `/_next/static` 파일(route handler, dev·patch 페이지, 리다이렉트
  전용 페이지 chunk, Pages Router runtime)을 지운다. STS1 Worker의 상세 페이지도
  시작점이라, 그 페이지가 쓰는 chunk는 main에 남는다.
- STS1 상세(ko·en HTML·RSC)는 main 업로드에 없다. `copy-cf-static-pages.mjs`가
  `.sts1-worker/assets`에 쓴다(아래 "STS1 Worker").
- `pnpm cf:assets`는 파일 수가 예산(기본 19,500 = 한도 20,000 − 예비 500)을
  넘으면 실패하고, 사용량·예산·한도·남은 수를 출력한다. 예비분은 급한
  패치 release가 들어갈 자리다. 큰 기능이 예산을 넘기면 먼저 안 쓰는 asset을
  정리하고, 그래도 필요하면 `CLOUDFLARE_STATIC_ASSET_BUDGET`(또는
  `CLOUDFLARE_STATIC_ASSET_RESERVE`)으로 의도적으로 올린다.

## 롤백

Worker 버전은 그 버전이 올린 정적 asset 목록까지 함께 갖고 있어서, 이전 버전으로
되돌리면 asset도 같이 돌아간다. 평소 배포는 CI로만 하고, 롤백만 예외로 Wrangler를
직접 쓴다. 운영을 바꾸는 일이라 사용자 승인을 받는다.

1. 배포 전에 지금 정상 버전 ID를 `docs/release/UNRELEASED.md`에 적는다.

   ```bash
   pnpm exec wrangler deployments status --name scare-the-spire
   pnpm exec wrangler deployments status --name scare-the-spire-patches
   pnpm exec wrangler deployments status --name scare-the-spire-sts1
   ```

2. 문제가 생기면 문제가 난 Worker만 되돌린다. main과 STS1 Worker는 한쪽만 되돌려도
   STS1 상세가 뜬다(main이 자기에게 없는 `/_next/static`을 STS1 Worker에서 받는다).

   ```bash
   pnpm exec wrangler rollback <version-id> --name scare-the-spire
   pnpm exec wrangler rollback <version-id> --name scare-the-spire-patches
   pnpm exec wrangler rollback <version-id> --name scare-the-spire-sts1
   ```

3. `pnpm cf:smoke --origin https://scare-the-spire.flavono123.workers.dev --scope all`로
   복구를 확인한다. 보안 헤더가 들어가기 전 버전으로 되돌렸다면 `--no-security-headers`를
   붙인다. Supabase 이관 1단계의 `/api` 라우터가 들어가기 전 main Worker로 되돌렸다면
   `--no-api-router`를 붙인다. 그 판은 `/api/read/*`에 HTML 404를 준다.
   이관 7단계(2026-11-30) 전 판으로 되돌려도 그대로 돈다. 그 판은 자기 변수를 갖고 있고, 그 판이 읽는
   `runtime_flags`의 이관 플래그 행은 7단계 판이 무시할 뿐 지우지 않았다. 7단계 판은 cron을 `crons: []`로 지우므로,
   그 전 판으로 되돌릴 때는 1분 cron이 돌아오지 않는다(`mirror.enabled`, `sync.enabled`가 꺼져 있어 할 일도 없다).
4. 원인 커밋을 `main`에서 고치거나 되돌린 뒤 push한다. 그러지 않으면 다음 push가
   같은 코드를 다시 배포한다. 워크플로의 `workflow_dispatch`는 HEAD를 다시 배포할
   뿐 이전 버전을 고르지 못한다.

## Patch Worker

patch Worker는 main Worker보다 빨리 패치노트를 공개하기 위한 정적 Worker다.
배포 전 patch HTML, CSS, asset을 생성하고 pending Compendium 링크가 안전하게
닫혀 있는지 확인한다.

```bash
pnpm patch:build
pnpm patch:test
pnpm cf:patch:preview
```

프로덕션 patch Worker를 배포한다.

```bash
pnpm cf:patch:deploy
```

patch-first 배포가 필요하면 `docs/PATCH_WORKER_DEPLOY_CONTRACT.md`를 따른다.
현재 `/patches*`와 `/_patches*`는 main Worker의 `PATCH_WORKER` service
binding을 경유한다. 커스텀 도메인 도입 후 직접 route dispatch 목표는
`docs/CLOUDFLARE_CUSTOM_DOMAIN_ROUTING.md`에 기록되어 있다.

## STS1 Worker

STS1 백과사전 상세 페이지(ko·en의 `/compendium/sts1/<type>/<slug>`, 옛 별칭 `/cards/<slug>`)는
main Worker 정적 파일 한도 때문에 `scare-the-spire-sts1` Worker가 싣는다
([설계](designs/sts1-compendium-worker.md)). 공개 주소가 없고 main이 `STS1_WORKER` service
binding으로만 부르므로, 페이지 헤더와 보안 헤더는 main이 붙인다.

- 빌드: `pnpm cf:build`가 함께 만든다. `.sts1-worker/assets`에 상세 HTML·RSC와 같은 빌드의
  `/_next/static` 전체가 들어간다. `pnpm cf:assets`가 상세가 빠짐없이 있는지, 예산 안인지,
  상세가 쓰는 chunk가 main에도 있는지 본다.
- 배포: CI가 main을 배포하는 모든 실행에서 main 바로 앞에 `pnpm cf:sts1:deploy`로 배포한다.
  바인딩 대상이 없으면 main 배포가 실패하므로 이 순서다. 빌드 ID가 바뀌면 상세 파일이 전부 바뀌어
  매번 다시 올라간다.
- 빌드가 어긋날 때(두 배포 사이, 한쪽 실패, 한쪽만 롤백): main은 자기 애셋에 없는
  `/_next/static` 요청을 STS1 Worker에 묻는다. STS1 상세와 다른 페이지 사이 이동만 새로고침이 된다.
- 게임 전용 로케일과 바인딩이 없는 설정에서는 main이 지금처럼 목록 모달로 308을 보낸다.
- testbed는 `scare-the-spire-sts1-testbed`다. `pnpm cf:testbed -- --remote`가 main 앞에 배포하고,
  `pnpm cf:testbed:local`은 로컬에서 8789 포트로 띄운다.

## Free Tier 확인

Cloudflare 런타임이나 배포 설정을 바꾸는 경우, `pnpm cf:build` 뒤
`pnpm cf:size`(Wrangler dry run)로 bundle size와 binding을 확인한다.

```bash
pnpm exec wrangler deploy --dry-run --outdir /tmp/sts-worker-dry-run
```

Workers는 압축 전 upload size 64 MiB가 한도이고 gzip 크기는 제한하지 않는다(2026-12 기준). 정적 전용 main Worker는 수십 KiB라 `pnpm cf:size`는 256 KiB
예산(`CLOUDFLARE_WORKER_SIZE_BUDGET_KIB`)을 넘어도 실패한다. 또한 기능 변경 시 request-time CPU 10 ms, 128 MB memory, 50
subrequests/request, 100,000 requests/day 한계에서 `exceededResources`, Error
1102, 503이 날 수 있는지 검토한다.

## 이미지

- 프로덕션 이미지는 Cloudflare 정적 asset으로 직접 서빙한다.
- Next image optimization은 사용하지 않는다.
- 이미지 컴포넌트는 `src/components/ui/static-image.tsx`를 기준으로 유지한다.
