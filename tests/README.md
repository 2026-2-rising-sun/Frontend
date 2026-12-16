# 검증

- `npm run test`: 인증/토큰 갱신, 커서 계약, 회원 주문 입력, 방송 linkId/version, 이미지 등록 재시도 단위 테스트.
- `npx playwright test --config playwright.ui.config.ts`: 로그인·내 계정·판매자 목록·쇼핑 홈·상품 상세 및 기존 검색·시청자 수 동작을 API 응답 fixture로 검증합니다. 실제 백엔드 연동 검증과는 구분합니다.
- `npx playwright install chromium`: E2E 브라우저 설치.
- `npm run e2e:prism`: 현재 Backend YAML을 사용한 외부 Prism 계약 서버와 브라우저 테스트.
- `BACKEND_DIR=<분리 Backend 경로> npm run local:kind` 후 `npm run e2e:kind`: 실제 PostgreSQL/Redis/서비스 간 HTTP 및 브라우저 테스트.

- `npm run e2e:checkout-ui`: 통합 장바구니 선택·수량 변경·주문/결제 응답 유실·새로고침 복구·모바일 레이아웃을 브라우저의 API 응답 fixture로 검증. 실제 DB/결제 연동 검증은 `e2e:kind`에서 별도로 수행합니다.

별도 로컬 환경을 보존하려면 `KIND_NAMESPACE=<검증용 이름>`을 `local:kind`와 `local:frontend`에 동일하게 지정합니다.
이미 실행 중인 실제 백엔드 연결 프론트를 검사할 때는 `E2E_EXTERNAL_SERVER=true E2E_BASE_URL=http://127.0.0.1:<포트> npm run e2e:kind`를 사용합니다. 서버 자동 기동을 생략하므로 대상 서버와 데이터 격리는 실행 전에 확인합니다.

쿠폰·환불·알림·프로모션과 기존 상품 판매 설정은 `npm run e2e:features`로 검증합니다. Catalog 상품·판매·쿠폰 사본과 Payment 결과 반영에는 Kafka가 필수입니다. `KIND_KAFKA=true KIND_NAMESPACE=<새 검증 공간> npm run local:kind`로 격리된 Kafka까지 기동합니다. Kafka는 기본 활성화되며 `KIND_KAFKA=false`는 거부합니다. `local:frontend`에도 같은 `KIND_NAMESPACE`를 지정합니다. 기존 서버를 사용할 때는 `E2E_EXTERNAL_SERVER=true`를 추가합니다.

검증용 PostgreSQL·Redis·이미지는 임시 저장소를 사용합니다. `local:down`이나 해당 파드 삭제는 검증 데이터를 제거하므로 기존 데이터가 있는 환경에는 실행하지 않습니다. 기존 환경과 다른 namespace를 사용하고, 이미지 변경 전에도 필요한 데이터를 별도로 백업합니다.

서비스 분리용 기본 namespace는 `shoppinglive-service-split-local`입니다. 기존 `shoppinglive-frontend-local`을 교체하지 않습니다. Kind 스크립트는 별도 DB `member/catalog/commercecore/live/notification/payment`를 준비하며 기존 Shopping/Commerce DB를 삭제하거나 이전하지 않습니다. 스크립트를 수정한 것과 실제 Kind 기동 검증은 구분합니다.

이미 실행 중인 분리 Backend 로컬 HTTP에 Vite만 연결하려면 다음처럼 실행합니다. 기본 주소와 같으면 URL 환경변수는 생략할 수 있습니다. Payment 8086은 Core가 내부적으로 연결하며 Vite proxy에는 없습니다.

```sh
MEMBER_URL=http://127.0.0.1:8081 CATALOG_URL=http://127.0.0.1:8082 COMMERCECORE_URL=http://127.0.0.1:8083 LIVE_URL=http://127.0.0.1:8084 NOTIFICATION_URL=http://127.0.0.1:8085 npm run dev -- --host 127.0.0.1 --port 5174 --strictPort
E2E_EXTERNAL_SERVER=true E2E_BASE_URL=http://127.0.0.1:5174 npm run e2e:kind
E2E_EXTERNAL_SERVER=true E2E_BASE_URL=http://127.0.0.1:5174 npm run e2e:features
```

`npm run e2e:checkout-ui`는 fixture로 새 주문서 생성·인증 후 승인·응답 유실과 새로고침 복구·위젯 콜백·취소와 늦은 승인 환불 표시, 삭제된 옛 결제 화면 주소의 404를 검사합니다. 실제 새 서비스/DB/Kafka 결과 전달의 증거는 별도 Backend 연동 실행으로 확인해야 합니다. `BACKEND_DIR`는 Prism 실행 시에도 새 서비스 계약 YAML 경로로 사용됩니다.

Cart 그룹 응답 호환은 `cartCheckout.test.ts`에서 서로 다른 productId/skuId/Cart ID·수량·버전·가격과 수정/견적/삭제 요청을 검사합니다. `e2e:checkout-ui`는 그룹 응답 fixture에서 Cart 현재가/구매불가 표시를 Catalog 값으로 덮지 않는지와 선택·수량 변경·새로고침 복구를 검사합니다. 이 fixture 검사를 실제 Backend E2E로 보고하지 않으며, 실서버 실행은 Backend/Frontend 정확 SHA와 포트·데이터·요청 증거를 별도 기록합니다.

`npm run e2e:cart-backend`는 이미 기동된 격리 Frontend/Core·팀원Payment와 명시적 인증/PG대역을 대상으로 새 주문서 쿠폰·승인후상태·Cart 버전 조건부 정리를 검사합니다. `E2E_BASE_URL`, `CART_E2E_PRODUCT_IDS`(단일SKU상품2개), 격리로그인 `CART_E2E_EMAIL`/`CART_E2E_PASSWORD`, 정확 `CART_E2E_BACKEND_SHA`/`CART_E2E_FRONTEND_SHA`, `CART_E2E_COUPON_ID`/`CART_E2E_COUPON_DISCOUNT`가 필요합니다. 실제Core응답을intercept하지않으며승인요청을실행하므로소유자와합의한테스트회원/PG대역만사용합니다. 자신이만든Cart만정리하고PAID주문에임의환불을실행하지않습니다. 인증헤더/JWT/paymentKey원문을증거에남기지않습니다. [상태와 검증 경계](order-sheet-verification.md)에실SDK미연결·실PG미검증및당시실행결과를명시합니다.

`npm run e2e:order-sheet-backend`는 이미 준비된 격리 환경을 사용합니다. `--grep`으로 실단건/사용자취소/late/SDK인터페이스콜백을각각선택합니다. 신원·상품·쿠폰·정확SHA는 ORDER_SHEET_E2E_*로주입하며late는소유자와사전협의한LATE_SIGNAL_FILE을사용합니다. SDK인터페이스대역과실Core/Payment/Kafka,실SDK미실행은 [검증 기록](order-sheet-verification.md)에서구분합니다. 재시도0이며실패실행도보존합니다.

`npm run e2e:product-registration-backend`는 별도로 준비한 격리 Member/Core/Catalog·PostgreSQL·Redis·Kafka·로컬 이미지 저장소와 실제 등록 화면을 연결한다. `E2E_BASE_URL`, `PRODUCT_REGISTRATION_E2E_NAMESPACE`(`shoppinglive-fe86-` 접두사의 검증 공간), `PRODUCT_REGISTRATION_E2E_EMAIL`/`PRODUCT_REGISTRATION_E2E_PASSWORD`, 정확한 `PRODUCT_REGISTRATION_E2E_BACKEND_SHA`/`PRODUCT_REGISTRATION_E2E_FRONTEND_SHA`가 필요하다. 정상 등록·재고 0·Catalog 반영, 서버 커밋 후 첫 응답만 유실시킨 동일 키 재시도, 변경 입력 409, 실제 다중 SKU와 기존 조회 제한을 확인한다. PostgreSQL에서 상품·SKU·이미지·멱등 기록을 직접 읽어 증거 JSON에 남긴다. 실제 생성 요청과 테스트 상품을 만들며 삭제하지 않으므로 기존 데이터와 분리한 검증 공간을 사용한다. 서버 응답을 합성하지 않고 JWT·인증 헤더·비밀번호를 증거에 기록하지 않는다.

## 실제 Backend 결제 E2E (`npm run e2e:payment`)

`tests/e2e/shopping/purchase.spec.ts`와 `tests/e2e/payment/*.spec.ts`를 실제 CommerceCore·Payment·로컬 가짜 PG(토스 Mock)로 실행한다(#87, #107). kind 환경은 쓰지 않는다. kind의 Payment는 PG Mock에 닿지 않는다. `/api` 요청은 가로채지 않고, 브라우저 PG 인증 대역(`127.0.0.1:57040`)만 Playwright가 응답한다(`tests/e2e/support/paymentAuthentication.ts`).

2026-12-11 확인 범위: 5단계(`npm run e2e:payment`)를 연속 5회, 외부 Vite 경로를 1회 실행해 매번 2건 통과·실패 0·스킵 0이었다. 1·3단계는 이미 떠 있던 compose와 미리 만든 인증 묶음·bootJar(Backend dev `6c254cba`에서 빌드한 것으로 추정, 이번에 다시 빌드하지 않음)를 재사용했고, 2·4단계(CDC, 상품 등록)는 실행하지 않았다(기존 상품 1 사용). 가짜 토스는 Infra#122 브랜치(`d3d8e3d`)였다.

`payment/decline.spec.ts`는 Infra#122가 필요하다. 테스트는 Payment DB의 paymentKey 유일성 때문에 `pk-decline-<uuid>`를 보내는데, Infra main의 가짜 토스는 정확히 `pk-decline`만 거절로 매칭해 그 키를 일반 승인(PAID)으로 처리한다.

1. **Infra** 저장소 루트: `docker compose --env-file local/.env -f local/docker-compose.yml up -d --wait`. 기본 `up`에 PostgreSQL·Redis·Kafka·Elasticsearch·가짜 토스(`127.0.0.1:59080`)·MOCK_2(`127.0.0.1:59081`)가 함께 뜬다.
2. **CDC**(새 상품을 등록할 때만): Core 상품이 Catalog에 반영되려면 `cdc` 프로필 Connect와 connector 등록이 필요하다. 절차는 Infra `local/cdc/README.md`의 “Core DB와 connector 등록”. 이번 확인은 이미 Catalog에 있는 상품을 써서 CDC 없이 실행했다(CDC 단계는 이번에 실행하지 않음).
3. **Backend** 저장소 루트(`scripts/local/README.md`): `node scripts/local/auth-env.cjs create ...`, 5개 bootJar 빌드, Infra `local/.env`의 포트·계정 값을 셸에 넣은 뒤 `auth-env.cjs exec <service> ... --spring.profiles.active=local`로 Member·Catalog·CommerceCore·Payment·Notification(8081·8082·8083·8086·8085)을 띄운다. 각 포트의 `/actuator/health`가 401/403으로 응답하면 기동된 것이다.
   - MOCK_2 시나리오(#111)는 Payment 기동 셸에 `PAYMENT_PG_MOCK2_BASE_URL=http://localhost:59081`, `PAYMENT_PG_MOCK2_SECRET_KEY=local-mock-secret`를 함께 넣는다(Infra `local/README.md`). 이번 확인에서는 넣지 않았다.
4. **상품**: 재고가 있고 홈 상품 목록에 보이는 상품 ID를 고른다. `purchase.spec`은 홈에서 그 상품 링크를 누른다.
   ```sh
   curl -s 'http://127.0.0.1:8082/v1/products?size=20'   # purchasable=true, available>0 인 productId
   ```
   없으면 판매자(`seller@local.test`, Member `local` 프로필 기본 계정)로 상품을 등록하고(CDC 필요) `GET http://127.0.0.1:8082/v1/products/<id>`가 200인지 확인한다.
5. **실행**: Frontend 저장소 루트에서
   ```sh
   SHOPPING_E2E_PRODUCT_ID=<상품 ID> npm run e2e:payment
   ```
   Playwright가 `npx vite --host 127.0.0.1 --port 5174 --strictPort`를 `VITE_PG_AUTH_DOUBLE_URL=http://127.0.0.1:57040`, `VITE_LIVE_ENABLED=false`, 빈 `VITE_TOSS_WIDGET_CLIENT_KEY`로 띄운다. Vite proxy 기본값이 `127.0.0.1:8081~8085`라 URL 변수는 필요 없다. 결과는 `test-artifacts/payment-results.json`.

- 이미 띄운 Vite를 쓸 때는 Vite에도 같은 값을 직접 주고 위젯 공개키는 비운다(셸·`.env.*.local`에 `VITE_TOSS_WIDGET_CLIENT_KEY`가 있으면 인증 대역 대신 실제 위젯이 뜬다).
  ```sh
  VITE_TOSS_WIDGET_CLIENT_KEY= VITE_PG_AUTH_DOUBLE_URL=http://127.0.0.1:57040 VITE_LIVE_ENABLED=false npx vite --host 127.0.0.1 --port 5174 --strictPort
  E2E_EXTERNAL_SERVER=true E2E_BASE_URL=http://127.0.0.1:5174 SHOPPING_E2E_PRODUCT_ID=<상품 ID> npm run e2e:payment
  ```
- 구매자는 테스트마다 Member 가입 API(`POST /api/member/v1/auth/signup`)로 새 `e2e-<uuid>@local.test` 회원을 만든다(`tests/e2e/support/buyer.ts`). 구매자당 진행 중 주문이 1건뿐이라 같은 계정을 다시 쓰면 두 번째 주문서 생성이 409다. 그래서 `SHOPPING_E2E_EMAIL`·`SHOPPING_E2E_PASSWORD`는 더 이상 쓰지 않는다. 실행할 때마다 로컬 회원과 주문이 쌓인다.
- `payment/order-sheet-links.spec.ts`는 새 주문서 주문(결제 전·결제 완료)이 내 주문 목록 카드에서 주문서 화면(`/order-sheets/{n}`)으로만 연결되고, 옛 결제 API(`/payments`)·결제 묶음 조회(`/payment-groups/{n}`, `/active`)·`/api` 404가 0건인지 확인한다. 옛 결제 방식(결제 묶음·단건 주문) 화면은 지웠고 그 주소는 404 화면이다(`checkout-ui` fixture).
- 가짜 토스 시나리오는 결제 키 접두사로 고른다: `installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-decline' })`. 키는 `<접두사>-<uuid>`, 기본 접두사는 `shopping`(일반 승인). `outcome`은 `authenticated`(기본)·`cancelled`·`failed`.
- 판정은 화면 문구와 화면이 부른 `GET /api/commercecore/v1/order-sheets/{n}`의 `orderStatus`·`paymentStatus`로 한다. `payment/decline.spec.ts`는 `pk-decline` 승인 뒤 PENDING·DECLINED와 “결제 인증을 진행해 주세요”를 확인한다.
- `payment/order-sheet-payment.spec.ts`(#109)는 시나리오마다 새 구매자로 바로 구매 주문서를 만든다.
  | 시나리오                          | 확인                                                                                                                                                                                                                                                     |
  | --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | 상품 상세 → 바로 구매             | 완료 화면 "주문이 완료되었어요"(`?completed=1`, 상태 줄 없음) → "주문 상세 보기" → 주문 상세 상태 줄 "결제가 완료되었어요"·맨 아래 주문번호(복사 버튼 없음), 서버 PAID·APPROVED·`pgProvider` TOSS, 승인 1회                                              |
  | 쿠폰                              | `seller@local.test`(비밀번호 `seller`, Member `local` 기본 계정)가 상품에 1000원 쿠폰을 만들고 구매자가 API로 받는다. 결제창·승인 금액 = 할인 후 금액, 서버 PAID                                                                                         |
  | `pk-decline` → 다시 결제          | "카드 승인이 거절됐어요. 다시 결제해 주세요.", "같은 인증 결과로 승인 다시 확인" 없음, sessionStorage의 인증 결과·승인 키 삭제(새로고침 뒤도), 서버 PENDING·DECLINED → 기본 키로 다시 결제 → PAID. 결제창 2회, 승인 2회, 승인 키와 pgOrderId가 서로 다름 |
  | 인증 취소(`outcome: 'cancelled'`) | 승인 요청 0회, 서버 PENDING                                                                                                                                                                                                                              |
  | 결제 전 주문 취소                 | 서버 CANCELLED, "주문이 취소되었어요"                                                                                                                                                                                                                    |
  | `pk-slow`, `pk-5xx`               | 승인 202·PROCESSING → "결제 결과를 확인하고 있어요" → PAID                                                                                                                                                                                               |
  | `pk-mismatch`                     | 서버가 최종 상태(2026-12-11 실행에서 FAILED·CANCELED)에 닿을 때까지 조회한 뒤 화면 제목이 `sheetMessage(서버 상태)`("결제가 완료되지 않아 주문이 취소되었어요")와 같은지 확인                                                                            |
  - 만료(PENDING TTL 10분)는 E2E에서 하지 않고 `tests/orderSheets.test.ts`에서 문구와 조회 중지만 확인한다.
  - `pk-slow`·`pk-5xx`·`pk-mismatch`는 Infra#122 가짜 토스가 필요하다.
- `payment/order-screens.spec.ts`(#117): 결제 대기 주문의 마이페이지 "진행 중 주문"·나의 쇼핑 메뉴 → 주문 내역 맨 위 안내·카드의 "이어서 결제 / 주문 취소" → 취소 확인 → 주문 내역에서 사라지고 취소·환불 내역 "취소" 탭에 "주문 취소". `pk-mismatch`로 FAILED(보상·환불 흔적 없음)가 된 주문서는 주문 내역·취소·환불 내역에 카드가 없다.
- `payment/item-refunds.spec.ts`(#89): `seller@local.test`가 3,000원 쿠폰을 만들고 새 구매자가 2개를 쿠폰과 함께 결제 → 주문 상세 "환불 요청" 펼침에서 1개(예상 29,990원·"이번 환불로는 쿠폰이 돌아오지 않아요.") → 환불 내역 "환불 완료"·상태 줄 "일부 금액이 환불되었어요"·"2개 (1개 환불)"·서버 `PARTIALLY_REFUNDED` → 취소·환불 내역 "환불" 탭 부분 환불 카드 → 남은 1개(26,990원·"이번 환불이 완료되면 쿠폰이 돌아와요.") → "사용한 쿠폰이 쿠폰함으로 돌아왔어요."·`GET /v1/me/coupons` AVAILABLE → 환불 상세 → "환불" 탭 환불 완료 카드.
  - 7일 지난 주문: 이 테스트가 만든 주문서의 `order_payment_relay.approved_at`만 8일 앞으로 옮긴다(`tests/e2e/support/localDb.ts`, `docker exec <E2E_POSTGRES_CONTAINER, 기본 shoppinglive-postgres> psql -U "$POSTGRES_USER" -d commercecore`). 비밀번호를 쓰지 않고 다른 행은 바꾸지 않는다.
- `payment/mock2.spec.ts`(#111)는 토스 장애 → MOCK_2 결제 → 장애 해제 → TOSS 복귀를 확인한다.
  - 준비: Payment를 `PAYMENT_PG_MOCK2_BASE_URL=http://localhost:59081`, `PAYMENT_PG_MOCK2_SECRET_KEY=local-mock-secret`와 함께 띄운다(3단계). 없으면 서킷이 열려도 결제창이 MOCK_2가 되지 않아 실패한다.
  - 흐름: 화면 구매자의 주문서를 먼저 만든 뒤, 토스 Mock WireMock admin(`127.0.0.1:59080/__admin`, `E2E_TOSS_MOCK_ADMIN_URL`로 변경 가능)에 우선순위 1 503 stub(`metadata.e2e = frontend-111-mock2`)을 넣는다. 새 구매자들로 API 승인을 보내 결제창이 MOCK_2가 될 때까지 실패시킨다(Payment `pgToss` 서킷 CLOSED→OPEN). 화면 구매자가 결제하면 결제창 `pgProvider` MOCK_2 → "테스트 결제사(MOCK_2) — 실제 결제 아님" 확인 화면 → 결제(`mock2-<uuid>` 키) → payment-return 콜백 → 승인 → "결제가 완료되었어요", 서버 PAID·APPROVED·MOCK_2. stub을 지운 뒤 새 결제창이 TOSS로 돌아오고 그 결제창 승인이 PAID·TOSS인지 확인한다.
  - 정리: 시작 전과 `afterAll`에서 같은 metadata의 stub을 모두 지우고 0건인지 확인한다. 테스트가 중간에 멈췄다면 `curl -s 127.0.0.1:59080/__admin/mappings`에서 priority 1 stub이 남았는지 보고 `curl -X DELETE 127.0.0.1:59080/__admin/mappings/<id>`로 지운다.
  - 서킷은 OPEN 30초 뒤 HALF_OPEN이 된다(Backend `payment-service` `application.yml`의 `resilience4j` `pg` 설정). 2026-12-11 실행에서는 실패 승인 4건 뒤 OPEN, stub 삭제 34초 뒤 TOSS로 돌아왔다. 서킷을 열려고 만든 구매자 주문은 이 테스트가 정리하지 않는다(로컬 회원·주문이 쌓인다).
  - MOCK_2 확인 화면은 개발 모드(`e2e:payment`의 Vite) 또는 `VITE_ENABLE_MOCK2_PG=true`일 때만 켜진다. 2026-12-11 확인: 기본 `npm run build`의 `dist/assets/*.js`에 `mock2-`·"실제 결제 아님" 0건(`MOCK_2:void 0`), `VITE_ENABLE_MOCK2_PG=true` 빌드에는 각각 포함.
  - `pgProvider`가 null이거나 모르는 값일 때 결제를 시작하지 않는 동작은 실제 Backend로 만들 수 없어 단위 테스트(`tests/orderSheets.test.ts`)로만 확인한다.
- #108 병합 뒤에는 `VITE_TOSS_WIDGET_CLIENT_KEY`가 있으면 앱이 인증 대역 대신 토스 위젯을 쓴다. `e2e:payment`가 띄우는 Vite는 이 값을 빈 값으로 덮어쓴다.
- Playwright 브라우저가 없으면 `npx playwright install chromium`. 이번 확인은 번들 chromium 없이 설치된 Chrome으로 실행했다(설정을 감싼 로컬 config에서 `use.channel: 'chrome'`, 커밋하지 않음).
