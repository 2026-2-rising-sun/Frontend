# ShoppingLive Frontend

React·TypeScript·Vite 프론트엔드. `mocking-branch`에서 현재 백엔드 API에 연동하며 앱 내부 mock 데이터와 결과 조작 패널을 제거했습니다.

```sh
npm ci
npm run dev
npm run lint
npm run format
npm run test
npm run build
```

코드 서식은 Prettier가 정합니다(`.prettierrc.json`). `npm run format`으로 저장소 전체를 정렬하고, 커밋할 때는 husky와 lint-staged가 스테이징된 파일을 자동으로 정렬합니다. PR이 `format:check`로 실패하면 `npm run format` 후 커밋합니다.

정렬 커밋이 `git blame`을 덮지 않도록 한 번 `git config blame.ignoreRevsFile .git-blame-ignore-revs`를 실행합니다.

로컬 기본 실행은 Member 8081, Catalog 8082, CommerceCore 8083, Notification 8085와 내부 Payment 8086을 사용합니다. 방송까지 필요한 경우 로컬 실행 전에 `export VITE_LIVE_ENABLED=true`를 설정합니다. 이때 Live 포트는 8084입니다. 설정이 없는 배포 빌드는 기존처럼 방송 화면을 제공합니다. `MEMBER_URL`, `CATALOG_URL`, `COMMERCECORE_URL`, `LIVE_URL`, `NOTIFICATION_URL` 환경변수로 대상 주소를 바꿀 수 있습니다. 서비스 포트는 `scripts/services.ts`에서 명시적으로 관리하며 Payment의 내부 포트는 8086입니다. 브라우저는 Payment 내부 API를 직접 호출하지 않고 CommerceCore의 주문서 승인·조회와 기존 주문·환불 API를 사용합니다.

Vite, `local:kind`, `local:frontend`, 기본 Playwright 설정은 같은 방송 값을 읽습니다. 개발 모드 우선순위는 쉘 환경변수 → `.env.development.local` → `.env.development` → `.env.local` → `.env`입니다. 값이 정확히 `true`일 때 켜지며, 미설정 개발 모드는 꺼집니다. 값을 바꾼 뒤에는 실행 중인 Vite를 종료하고 다시 실행합니다. 배포 빌드는 Vite의 production 환경 파일을 읽고, 미설정일 때 켜집니다.

공개 상품 목록·상세·purchase-check·상품 쿠폰은 `/api/catalog/v1/...`, 판매자 상품·이미지·판매·주문·장바구니·쿠폰 발급/관리·결제·환불은 `/api/commercecore/v1/...`로 요청합니다. 판매자 등록 직후에는 Core 원본을 조회하고, 공개 화면은 Catalog 사본 반영 후 노출됩니다. 이미지 URL은 Core가 제공한 값을 그대로 표시하며, 결제 완료는 Core 주문/묶음 상태로 판단합니다.

개발 프록시는 `/api/<service>`를 제거하여 서비스의 `/v1/...`로 전달합니다. Infra/실제 Ingress 라우팅은 별도 반영이 필요하며 이 저장소의 변경만으로 배포 경로가 바뀌지는 않습니다. Vercel은 API reverse proxy 또는 `VITE_API_BASE_URL`의 실제 서버 연결 설정이 추가로 필요합니다.

### 로컬 kind 실행

JDK 21, Docker, kind, kubectl과 Frontend 옆의 Backend 저장소가 필요합니다.

1. Infra 저장소에서 `docker compose -f local/docker-compose.yml build elasticsearch`를 실행해 Nori 이미지(`shoppinglive/elasticsearch-nori:8.18.8`)를 준비합니다. 같은 버전의 로컬 이미지가 있으면 이 단계를 건너뜁니다.
2. Frontend에서 `npm run local:kind`를 실행합니다. 실행 도구가 이미지를 클러스터에 로드한 뒤 Catalog가 첫 검색 색인을 만들고 상품 목록 요청이 성공할 때까지 기다립니다.
3. `npm run local:frontend`를 실행합니다. `http://localhost:5174`에서 `user/user` 또는 `seller/seller`로 로그인할 수 있습니다.

방송 모드에서 기본 모드로 바꿔 `local:kind`를 다시 실행하면, 이 도구가 관리하는 네임스페이스의 소유 Live Deployment만 0개로 축소합니다. Deployment·Service·DB는 삭제하지 않습니다. 이미 없거나 0개이면 그대로 진행하며, 다른 소유자의 Deployment는 변경하지 않습니다. 다시 `VITE_LIVE_ENABLED=true`로 실행하면 소유 Live Deployment가 1개로 복원됩니다. 네임스페이스 소유권 조회 실패는 실행 실패로 처리합니다.

## Cart 그룹 응답 호환

`GET /commercecore/v1/cart/items`의 상품별 그룹에서 각 SKU 항목을 화면의 Cart 행으로 변환합니다. 부모 productId·상품명·이미지와 항목의 Cart ID·skuId·version·quantity·unitPrice·available·purchasable을 보존하며, 수정/삭제/견적/주문에는 Cart 항목 ID와 최신 version을 사용합니다. 그룹 응답의 현재 가격·재고·구매가능 표시는 별도 Catalog 조회로 덮지 않습니다. 구 평면 fixture의 Catalog 조회 fallback은 기존 검사 호환에만 사용합니다.

이 수정은 현재 지원되는 단일 SKU 상품 흐름의 소비자 호환 복구입니다. 공개 다중 SKU·대표가·옵션 UI나 구 견적의 복수 SKU 409를 우회하지 않습니다. 최종 금액·판매 가능 여부는 서버가 주문 생성 시 다시 검증합니다. Backend [Cart PR341](https://github.com/2026-2-rising-sun/Backend/pull/341)·[Order PR343](https://github.com/2026-2-rising-sun/Backend/pull/343)와 함께 검토합니다. 최초 Cart 응답 호환 검증과 후속 새 주문서 승인 전환의 실행 범위는 별도 기록합니다.

## 새 주문서와 인증 후 승인

새 단건/Cart 주문은 `/v1/order-sheets`를 사용합니다. 결제 준비·창 열기는 PENDING을 유지하고 실제 인증 결과 뒤에만 승인 요청을 보냅니다. 서버가 준 PENDING/PROCESSING 기한을 각각 표시하며 202·UNKNOWN·응답 유실은 같은 주문/요청키로 조회·복구합니다. 늦은 승인 환불 요청과 환불 완료를 구별하며, 옛 결제 방식(결제 묶음·단건 주문) 화면과 API는 제거했습니다(#110, #118). 주문 목록(/orders/lookup)·주문서 상세(/order-sheets/{n})·환불 상세(/payment-groups/{n}/refunds/{id})만 유지합니다.

공식 Toss SDK2.10.0의 위젯 provider와 리다이렉트 콜백을 연결했습니다. 결제 인증 방식은 환경 변수로 정합니다(#108).

| 변수                          | 용도                                                                                                                                                                                                                                                                                                                                                                                                        |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_TOSS_WIDGET_CLIENT_KEY` | 토스 결제위젯 공개키(`test_gck_`/`live_gck_`). 있으면 `src/main.tsx`가 `bootstrap({ paymentWidgetConfiguration })`에 이 키와 SDK 비회원 고객키 `ANONYMOUS`(`"@@ANONYMOUS"`)를 넘깁니다. 저장 카드·브랜드페이를 쓰지 않아 회원별 고객키는 없습니다. 키 값은 저장소에 넣지 않고 `.env.development.local`이나 배포 환경 변수(Infra·Vercel)에 둡니다. 결제위젯은 서버의 같은 쌍 `test_gsk_`와 함께 써야 합니다. |
| `VITE_PG_AUTH_DOUBLE_URL`     | 개발 모드(`npm run dev`)에서만 읽는 로컬 테스트 인증 대역 주소(예: `http://127.0.0.1:57040`, localhost만 허용). 위젯 공개키가 없을 때만 쓰며 화면에 대역임을 표시합니다. 결제 E2E가 이 대역을 씁니다. 실 SDK·PG 인증 증거로 계산하지 않습니다.                                                                                                                                                              |

공개키가 있으면 대역보다 위젯이 우선합니다. 둘 다 없으면 주문서에서 인증을 시작하지 않고 "결제 인증 연결 준비 중"을 표시합니다. 형식이 맞지 않는 공개키(`test_ck_` 등)는 인증을 시작할 때 "위젯 공개키와 고객키 설정을 확인해 주세요."로 거부합니다. 실제 토스 테스트 결제(위젯 → 테스트 카드 → PAID)는 아직 실행하지 않았습니다. 계약기준·상태·환경·검증 결과와 한계는 [새 주문서 검증](tests/order-sheet-verification.md)을 참조하세요.

결제창은 `checkouts` 응답의 `pgProvider`로 고릅니다(#111). `TOSS`는 위 토스 위젯(또는 개발용 인증 대역), `MOCK_2`(토스 장애 때 Payment가 고르는 2차 가짜 PG)는 앱 안의 "테스트 결제사(MOCK_2) — 실제 결제 아님" 확인 화면을 엽니다. 확인 화면에서 결제하면 `mock2-<uuid>` 결제 키와 결제창의 pgOrderId·금액으로 토스와 같은 `/order-sheets/{번호}/payment-return` 콜백을 거쳐 승인합니다. 개발용 인증 대역이 켜져 있어도 MOCK_2는 이 확인 화면을 씁니다. 확인 화면은 실제 청구 없이 승인되므로 개발 모드(`npm run dev`)나 `VITE_ENABLE_MOCK2_PG=true`로 빌드했을 때만 들어갑니다. 그 밖의 빌드(운영 `npm run build`)에는 확인 화면 코드가 번들에 없고, 결제창이 MOCK_2면 "결제 인증 설정이 준비되지 않았어요."로 결제를 시작하지 않습니다. `pgProvider`가 null이거나 모르는 값이면 결제를 시작하지 않고 "결제사를 확인하지 못했어요. 다시 시도해 주세요."를 보여 줍니다.

### Live 없는 쇼핑 검증

| 명령                                       | 기본 방송 꺼짐에서 선택하는 검사                                                                                                 | 필요한 환경                                                                                                                 |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `npm run e2e:kind`                         | 홈 Catalog 200, 회원 가입·프로필·탈퇴, 권한·세션, 통합 상품 등록·이미지·Core 조회, Cart 변경·견적, 주문서 생성·조회·결제 전 취소 | 기본 kind 5앱. 신규 상품의 Catalog CDC 반영이나 PG 승인은 검사하지 않음                                                     |
| `npm run e2e:features`                     | 비방송 UI 대역 검사와 실제 새 회원 알림함                                                                                        | 기본 kind 5앱. UI 대역과 실제 알림 API 결과를 구분                                                                          |
| `E2E_MODE=integration npx playwright test` | 기존 비방송 상품 검색·Cart 거래·쿠폰·환불·재입고·거래 알림 회귀                                                                  | 격리한 DB, Catalog CDC, Kafka 결과 반영, 내부 Payment와 로컬 PG 대역. 기본 kind의 준비 완료만으로 이 조건이 충족되지는 않음 |

`VITE_LIVE_ENABLED=true npm run e2e:kind`는 공통 쇼핑 검사와 기존 방송 운영·좋아요 3건을 선택합니다. 방송 무호출을 전제로 하는 홈 검사는 선택하지 않습니다. features·integration·Prism도 같은 플래그가 켜졌을 때만 `@live` 방송 시나리오를 추가합니다. `--list --reporter=list`로 실제 선택 목록을 확인할 수 있습니다. 방송 검사는 별도 방송 검증이 필요한 경우에만 실행합니다.

일반 Playwright 명령은 기존 Vite를 재사용하지 않습니다. 먼저 해당 포트의 서버를 종료합니다. 준비한 Compose 등의 외부 서버를 검사할 때는 `E2E_EXTERNAL_SERVER=true E2E_BASE_URL=http://127.0.0.1:포트`를 함께 지정합니다. 외부 서버는 같은 방송 설정으로 실행해야 하며, 거래 검사 서버는 `VITE_PG_AUTH_DOUBLE_URL=http://127.0.0.1:57040`으로 실행하고 `VITE_TOSS_WIDGET_CLIENT_KEY`는 비웁니다. `tests/e2e/kind.spec.ts`와 `tests/e2e/features/`의 거래 통합 검사(`checkout-coupons`·`commerce-notifications`·`buyer-refund-detail`·`seller-refunds`)는 통합 등록 API로 만든 SKU 상품을 `/order-sheets`와 인증 대역으로 결제하고, 환불은 주문 상세의 상품·수량 환불로 요청합니다(#89). 새 결제 계약은 양수 금액만 받으므로 쿠폰 검사는 0원 결제 대신 할인 뒤 남은 금액의 결제를 확인합니다. Catalog 반영(CDC)이 필요한 단계는 별도 통합 환경에서 결과를 확인해야 합니다.

`npx playwright test --config playwright.shopping.config.ts --project 데스크톱 --project 모바일`은 화면 대역으로 과거 방송 알림 조회·신청 해제, 방송 메뉴와 직접 주소, 시청자 수 갱신 주기 후 연결 여부를 검사합니다.

실제 장바구니 주문(`tests/e2e/shopping/purchase.spec.ts`)은 판매 중인 재고 있는 상품과 실제 Backend(Member·Catalog·CommerceCore·Payment·Notification, Payment는 로컬 가짜 토스 연결)를 준비한 뒤 실행합니다. 구매자는 테스트마다 Member 가입 API로 새 회원(`e2e-<uuid>@local.test`)을 만들므로 계정을 따로 준비하지 않습니다. 기본 실행은 `npm run e2e:payment`이며 준비 순서와 환경 변수는 [tests/README.md의 “실제 Backend 결제 E2E”](tests/README.md#실제-backend-결제-e2e-npm-run-e2epayment)에 있습니다.

```sh
SHOPPING_E2E_PRODUCT_ID=1 npm run e2e:payment
# 같은 스펙을 쇼핑 설정(Vite 5389)으로 실행할 때
SHOPPING_E2E_PRODUCT_ID=1 npx playwright test --config playwright.shopping.config.ts --project '실제 거래'
```

이 검사는 상품 목록·상세부터 장바구니, 견적, 주문서, 승인, 주문 목록·상세까지 실제 API를 호출해 주문 1건을 생성합니다. 브라우저의 PG 인증 응답은 Playwright가 제공합니다.
