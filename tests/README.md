# 검증

- `npm run test`: 인증/토큰 갱신, 커서 계약, 회원 주문 입력, 방송 linkId/version, 이미지 등록 재시도 단위 테스트.
- `npx playwright test --config playwright.ui.config.ts`: 로그인·마이페이지·판매자 목록·쇼핑 홈·상품 상세 및 기존 검색·시청자 수 동작을 API 응답 fixture로 검증합니다. 실제 백엔드 연동 검증과는 구분합니다.
- `npx playwright install chromium`: E2E 브라우저 설치.
- `npm run e2e:prism`: 현재 Backend YAML을 사용한 외부 Prism 계약 서버와 브라우저 테스트.
- `BACKEND_DIR=<분리 Backend 경로> npm run local:kind` 후 `npm run e2e:kind`: 실제 PostgreSQL/Redis/서비스 간 HTTP 및 브라우저 테스트.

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

`npm run e2e:checkout-ui`(주문서·결제), `npm run e2e:refunds-ui`(주문 내역·환불), `npm run e2e:coupons-ui`(쿠폰)는 `tests/e2e/support/fakeOrders.ts`의 API 응답 fixture로 화면 동작을 검사합니다. 실제 Backend 검증이 아닙니다. 이전 API를 쓰는 실제 Backend E2E 중 `payment/*`·`shopping/purchase`는 새 계약(#552~#555)에 맞게 고쳤고, 나머지는 아직 고치기 전이라 통과하지 않습니다. 2026-12-19 통합 환경에서 실제로 돌린 상태는 다음과 같습니다.

| 스펙·스크립트 | 상태 | 이유 |
|---|---|---|
| `payment/shopping-flow.spec.ts`, `payment/seller-analytics.spec.ts` | **통과** (아래 "실서버 통합 E2E") | 새 계약 기준 |
| `payment/mock2.spec.ts` | **통과** (새 주문 API로 고침, 단독 실행) | 서킷을 여는 스펙이라 다른 스펙과 같이 돌리지 않는다. Payment에 `PAYMENT_PG_MOCK2_*` 설정이 있어야 한다(아래 "실제 Backend 결제 E2E" 3단계) |
| `shopping/purchase.spec.ts`, `payment/decline.spec.ts`, `payment/order-screens.spec.ts`, `payment/order-sheet-payment.spec.ts`, `payment/item-refunds.spec.ts` | **통과** (새 화면·새 계약 기준으로 고침, 아래 "실제 Backend 결제 E2E") | 옛 주문서 화면·`productIds` 쿠폰·삭제된 `orderSheets` import를 고쳤다 |
| `payment/order-sheet-links.spec.ts` | 삭제 | 내용이 `order-screens.spec.ts`(결제 대기·결제 완료 주문 카드의 주문서·주문 상세 링크)와 `shopping-flow.spec.ts`(주문 상세)로 옮겨졌다. 옛 결제 묶음 API(`/payments`, `/payment-groups/{n}`) 요청이 없는지 보던 검사는 그 API가 없어져 의미가 없다 |
| `e2e:kind`, `e2e:features`, `e2e:cart-backend`, `e2e:order-sheet-backend`, `e2e:product-registration-backend`, `E2E_MODE=integration` | 실행하지 않음 | kind·격리 환경이 필요하고 옛 API 기준. 새 기준으로 고치기 전에는 통과를 기대하지 않음 |

`npm run e2e:payment`는 `payment/*.spec.ts`를 모두 고르므로 서킷을 여는 `mock2.spec.ts`까지 함께 돌립니다. 다른 스펙과 겹치지 않게 아래처럼 파일을 지정해 나눠 실행합니다.


장바구니 API 요청과 응답은 `cartCheckout.test.ts`, SKU 선택은 `productOptions.test.ts`, 화면 동작은 `features/cart-ui.spec.ts`(API 응답 fixture)로 검사합니다. 이 검사를 실제 Backend E2E로 보고하지 않습니다.


`npm run e2e:cart-backend`는 이미 기동된 격리 Frontend/Core·팀원Payment와 명시적 인증/PG대역을 대상으로 새 주문서 쿠폰·승인후상태·Cart 버전 조건부 정리를 검사합니다. `E2E_BASE_URL`, `CART_E2E_PRODUCT_IDS`(단일SKU상품2개), 격리로그인 `CART_E2E_EMAIL`/`CART_E2E_PASSWORD`, 정확 `CART_E2E_BACKEND_SHA`/`CART_E2E_FRONTEND_SHA`, `CART_E2E_COUPON_ID`/`CART_E2E_COUPON_DISCOUNT`가 필요합니다. 실제Core응답을intercept하지않으며승인요청을실행하므로소유자와합의한테스트회원/PG대역만사용합니다. 자신이만든Cart만정리하고PAID주문에임의환불을실행하지않습니다. 인증헤더/JWT/paymentKey원문을증거에남기지않습니다. [상태와 검증 경계](order-sheet-verification.md)에실SDK미연결·실PG미검증및당시실행결과를명시합니다.


`npm run e2e:order-sheet-backend`는 이미 준비된 격리 환경을 사용합니다. `--grep`으로 실단건/사용자취소/late/SDK인터페이스콜백을각각선택합니다. 신원·상품·쿠폰·정확SHA는 ORDER_SHEET_E2E_*로주입하며late는소유자와사전협의한LATE_SIGNAL_FILE을사용합니다. SDK인터페이스대역과실Core/Payment/Kafka,실SDK미실행은 [검증 기록](order-sheet-verification.md)에서구분합니다. 재시도0이며실패실행도보존합니다.

`npm run e2e:product-registration-backend`는 별도로 준비한 격리 Member/Core/Catalog·PostgreSQL·Redis·Kafka·로컬 이미지 저장소와 실제 등록 화면을 연결한다. `E2E_BASE_URL`, `PRODUCT_REGISTRATION_E2E_NAMESPACE`(`shoppinglive-fe86-` 접두사의 검증 공간), `PRODUCT_REGISTRATION_E2E_EMAIL`/`PRODUCT_REGISTRATION_E2E_PASSWORD`, 정확한 `PRODUCT_REGISTRATION_E2E_BACKEND_SHA`/`PRODUCT_REGISTRATION_E2E_FRONTEND_SHA`가 필요하다. 정상 등록·재고 0·Catalog 반영, 서버 커밋 후 첫 응답만 유실시킨 동일 키 재시도, 변경 입력 409, 실제 다중 SKU와 기존 조회 제한을 확인한다. PostgreSQL에서 상품·SKU·이미지·멱등 기록을 직접 읽어 증거 JSON에 남긴다. 실제 생성 요청과 테스트 상품을 만들며 삭제하지 않으므로 기존 데이터와 분리한 검증 공간을 사용한다. 서버 응답을 합성하지 않고 JWT·인증 헤더·비밀번호를 증거에 기록하지 않는다.

## 실서버 통합 E2E (`payment/shopping-flow.spec.ts`, `payment/seller-analytics.spec.ts`) (#141)

한 PC에 Infra#131의 로컬 통합 환경을 띄워 놓고, 쇼핑 → 결제 → 환불 → 판매자 매출 분석을 샘플 데이터로 끝까지 확인한다. `/api`는 가로채지 않고, 브라우저 PG 인증 대역(`127.0.0.1:57040`)만 Playwright가 응답한다. 기존 `payment` 모드(`E2E_MODE=payment`)를 그대로 쓴다.

1. **미들웨어·Backend·샘플 데이터**: Infra `local/README.md`의 "로컬 통합 환경 실행 절차" 1~4단계. `analytics` 프로필(ClickHouse), Backend 6개 앱(Member 8081, Catalog 8082, CommerceCore 8083, Notification 8085, Payment 8086, Analytics 8087), `CLICKHOUSE_API_PASSWORD`, `CATALOG_RANKING_CRON="0 * * * * *"`, 샘플 시드(`python3 local/sample/seed.py`: 판매자 10명 `seller@local.test`~`seller10@local.test`(비밀번호=로그인 앞부분, 이름=브랜드), 상품 42개, 쿠폰 4개, 구매자 `user@local.test`/`user` 와 결제 완료 주문 6건)가 필요하다. 방송(Live 8084)은 쓰지 않는다. 시나리오는 샘플 상품 ID(`소담결 시카 수분 크림` 100001, `블러썸노트 앰버 핸드 & 바디 워시` 100007)와 SKU 100014를 직접 쓰므로 시드를 다시 만들었다면 `tests/e2e/payment/shopping-flow.spec.ts` 위쪽의 상수를 확인한다.
2. **Frontend**: 인증 대역과 행동 기록을 켜고 위젯 공개키는 비워 Vite를 띄운다. 5173은 개발용이라 다른 포트(예: 5180)를 쓴다.
   ```sh
   VITE_TRACKING_ENABLED=true VITE_TOSS_WIDGET_CLIENT_KEY= VITE_PG_AUTH_DOUBLE_URL=http://127.0.0.1:57040 VITE_LIVE_ENABLED=false npx vite --host 127.0.0.1 --port 5180 --strictPort
   ```
   Vite proxy 기본값이 `127.0.0.1:8081~8087`이다.
3. **실행**: 새 시나리오 파일만 지정한다(`e2e:payment`는 `mock2.spec.ts`도 고른다). 전체 통과 목록은 아래 명령.
   ```sh
   E2E_EXTERNAL_SERVER=true E2E_BASE_URL=http://127.0.0.1:5180 E2E_MODE=payment npx playwright test tests/e2e/payment/shopping-flow.spec.ts tests/e2e/payment/seller-analytics.spec.ts tests/e2e/shopping/purchase.spec.ts tests/e2e/payment/decline.spec.ts tests/e2e/payment/order-screens.spec.ts tests/e2e/payment/order-sheet-payment.spec.ts tests/e2e/payment/item-refunds.spec.ts
   ```
   2026-12-19 확인: 두 스펙 10건 통과(shopping-flow 9건 약 25초, seller-analytics 1건 약 13초). 실행할 때마다 새 `e2e-<uuid>@local.test` 구매자와 `e2e-141 매출 …` 상품이 쌓인다. 단계별 스크린샷은 통과해도 `test-results/payment/<테스트>/*.png`에 남는다.

| 스펙 | 확인 |
|---|---|
| 홈 | 배너(방송 꺼짐 → 2장), 요즘 주목 상품 4개·다른 상품 보기·더보기 창(= 랭킹 API 순서), 이 상품 어때요(최신 5개), 인기템 10개와 `/ranking` 링크, 브랜드 TOP10 → 그 브랜드 상품만 |
| 검색 | 최근·급상승 검색어 펼침, 검색 실행(= API 건수), 최근 검색어 삭제와 새로고침 뒤 유지 |
| 카테고리 | 정렬 4종(= API 순서), 브랜드·세일·오늘출발·가격·직접 가격·결과 내 재검색 조합과 초기화, 카드 태그 |
| 상세·장바구니 | 브랜드 링크·분류·리뷰·배송 안내·정가 취소선, 옵션을 고르기 전 담기 불가, 수량·금액, 판매자 묶음·묶음 선택·소계·배송비 합계·상품 링크 |
| 결제 | 장바구니 → 쿠폰 선택 → 결제. 결제 금액 = 상품 − 할인 + 판매자 수 × 3,000원이고 화면 값 = `GET /orders/{n}`(서버) 값. 승인키 `pk-ok-*`(가짜 토스) |
| 환불 | 같은 구매자의 주문에서 ① 판매자 A 2개 중 1개 = 상품값만(배송비 없음, 환불 상세에 "배송비 환불" 줄 없음) ② 판매자 B 상품 전부 = 상품 − 쿠폰 + 3,000원(환불 상세 "배송비 환불" 줄) ③ A 남은 1개 = 상품 + 3,000원. 환불 합계 = 결제 금액 |
| 마이페이지 | 메뉴 링크·이동, 쿠폰·알림 숫자(= 서버), 주문 현황(고정값 1·2·0·0·0), 최근 주문 5건(주문이 6건인 `user@local.test`로 상한 확인, 읽기만 함) |
| 버그 | 알림을 누르면 읽음 처리(안 읽은 알림이 1 줄어듦), 탈퇴 비밀번호가 틀려 401이어도 로그인 유지 |
| 판매자 센터 | 상품 등록(브랜드명 자동 = 판매자 이름, Catalog `brandName`로 확인), 구매자가 2개를 사면 매출 분석에 주문 +1·수량 +2·매출 +상품 금액(배송비 제외), 1개 환불 시 환불·순매출 반영, 화면의 7일 요약·SKU 행이 서버 값과 같음 |

- `realServer.ts`의 `test`를 쓰는 스펙(`shopping-flow`, `seller-analytics`, `purchase`, `decline`, `order-screens`, `order-sheet-payment`, `item-refunds`, `mock2`)은 시나리오 동안 화면이 부른 실패한 `/api` 호출(응답 4xx·5xx, 전송 실패)이 0건이어야 통과한다. 테스트가 직접 만든 다른 브라우저 페이지는 `apiFailures.watch(page)`로 같은 목록에 넣는다(`seller-analytics`의 구매자). 일부러 실패시키는 호출(틀린 비밀번호의 탈퇴 401)만 `apiFailures.allow`로 한 건씩 허용한다. 테스트 코드가 `request`(APIRequestContext)로 직접 보내는 호출(검증용 조회, `mock2`의 장애 유도 승인, 환불 수량 초과 같은 의도한 거절)은 화면 호출이 아니므로 세지 않는다. 행동 기록(Analytics 8087) 호출도 화면 호출이라 포함된다.
- 금액은 샘플 주문과 섞이지 않도록 시나리오마다 새 구매자의 주문과 그 전후 차이로 비교한다. 분석 반영은 Kafka → ClickHouse 적재(10~15초)를 기다려야 해서 `seller-analytics.spec.ts`에서만 폴링한다(최대 90초). 집계 날짜 경계(UTC·KST)를 피하려고 어제~오늘 범위로 조회한다. 같은 시간에 다른 작업이 같은 판매자(소담결)로 결제하면 화면의 7일 요약 비교가 어긋날 수 있다.
- **재고와 재시드**: 시나리오는 실행마다 샘플 상품의 재고를 줄인다(주문이 재고를 잡고, 환불한 수량만 돌아온다). 시드 직후 재고는 소담결 시카 수분 크림 50ml 149개, 블러썸노트 앰버 핸드 & 바디 워시 300ml 180개, 진정 수딩 젤 200개라 수십 번 실행해도 모자라지 않는다. 재고가 모자라 주문이 막히면 `python3 local/sample/seed.py`를 다시 실행해도 재고는 돌아오지 않는다(상품 목록을 이름으로 대조해 이미 있는 상품은 건드리지 않는 멱등 스크립트라 새로 만들거나 되돌리지 않는다). 재고를 처음 값으로 되돌리려면 Infra README의 방식대로 새 볼륨(`docker compose -p <새 이름> …`)으로 환경을 다시 만들고 시드한다. 재시드는 이 테스트가 만든 구매자·주문·`e2e-141 매출 …` 상품도 지우지 않는다.
- 쿠폰은 SKU 단위(`skuIds`)로 만든다. 판매자 로그인은 `seller@local.test`/`seller`(소담결), `seller2@local.test`/`seller2`(블러썸노트).
- 확인하지 않은 것: **만료 결제**는 실서버에서 10분 TTL을 기다려야 해 재현이 어렵다. 화면 동작은 UI E2E(`checkout-ui`, `tests/orderSheets` 계열 단위 테스트)로만 확인한다. **카테고리 "더보기"**는 무한 스크롤(목록 끝 감지)이며 한 페이지가 12개인데 샘플 분류별 상품이 최대 8개라 다음 페이지를 불러오는 경로를 실서버에서 일으킬 수 없다(홈의 "더보기" 창·`/ranking` 링크는 확인). 결제창은 인증 대역이라 실제 토스·MOCK_2 확인 화면은 거치지 않는다(MOCK_2 전환은 `payment/mock2.spec.ts`).

## 실제 Backend 결제 E2E (`npm run e2e:payment`)

`tests/e2e/shopping/purchase.spec.ts`와 `tests/e2e/payment/*.spec.ts`를 실제 CommerceCore·Payment·로컬 가짜 PG(토스 Mock)로 실행한다(#87, #107). kind 환경은 쓰지 않는다. kind의 Payment는 PG Mock에 닿지 않는다. `/api` 요청은 가로채지 않고, 브라우저 PG 인증 대역(`127.0.0.1:57040`)만 Playwright가 응답한다(`tests/e2e/support/paymentAuthentication.ts`).

2026-12-11 확인 범위(새 주문 계약 이전 기록): 5단계(`npm run e2e:payment`)를 연속 5회, 외부 Vite 경로를 1회 실행해 매번 2건 통과·실패 0·스킵 0이었다. 1·3단계는 이미 떠 있던 compose와 미리 만든 인증 묶음·bootJar(Backend dev `6c254cba`에서 빌드한 것으로 추정, 이번에 다시 빌드하지 않음)를 재사용했고, 2·4단계(CDC, 상품 등록)는 실행하지 않았다(기존 상품 1 사용). 가짜 토스는 Infra#122 브랜치(`d3d8e3d`)였다.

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
- 가짜 토스 시나리오는 결제 키 접두사로 고른다: `installAuthenticationDouble(page, { paymentKeyPrefix: 'pk-decline' })`. 키는 `<접두사>-<uuid>`, 기본 접두사는 `shopping`(일반 승인). `outcome`은 `authenticated`(기본)·`cancelled`·`failed`.
- 판정은 화면 문구와 서버 주문 조회(`GET /api/commercecore/v1/orders/{n}`의 `status`·`paymentAmount`·`shippingFee`)로 한다. 새 주문 계약은 `/orders/{n}`(+`/checkout`·`/approval`·`/refunds`)이고, 장바구니·바로 구매는 주문서를 바로 열며(`/order-sheets/{n}`, 주문자 이름·연락처 입력란 없음), 결제 전 주문 취소 기능은 없다. 인증 대역은 "N원 결제하기"를 누르면 결제창 없이 인증·승인까지 이어간다. 공통 흐름은 `tests/e2e/support/orderSheet.ts`(`buyNow`·`pay`)에 있고 기본 상품은 샘플 "진정 수딩 젤"(100002, SKU 100005, 12,900원)이다(`SHOPPING_E2E_PRODUCT_ID`·`SHOPPING_E2E_SKU_ID`·`SHOPPING_E2E_OPTION`·`SHOPPING_E2E_PRICE`로 바꿈).
- `shopping/purchase.spec.ts`: 검색 → 상품 → 옵션·장바구니 담기 → 장바구니 주문 → 결제(`pk-ok`) → 완료 화면 새로고침 → 장바구니 비워짐 → 주문 내역 → 주문 상세. 승인 1회.
- `payment/decline.spec.ts`: `pk-decline-*` 승인 거절 → "결제가 거절됐어요. 다시 결제해 주세요." → 서버 PENDING, 새로고침 뒤에도 같고 승인 1회.
- `payment/order-sheet-payment.spec.ts`(#109): 시나리오마다 새 구매자로 바로 구매 주문서를 만든다.
  | 시나리오 | 확인 |
  |---|---|
  | 상품 상세 → 바로 구매 | 완료 화면 "주문이 완료되었어요"(`?completed=1`) → 새로고침 → "주문 상세 보기" → 배송비 줄·주문번호(복사 버튼 없음), 서버 PAID·배송비 3,000원, 승인 1회 |
  | 쿠폰 | `seller@local.test`가 SKU 단위(`skuIds`) 1,000원 쿠폰을 만들고 구매자가 받아 주문서에서 고른다. 결제창·승인 금액 = 할인 후 금액, 서버 PAID |
  | `pk-decline` → 다시 결제 | 거절 문구, sessionStorage의 인증 결과 삭제(새로고침 뒤도), 서버 PENDING → 기본 키로 다시 결제 → PAID. 결제창 2회, 승인 2회, pgOrderId·결제 키가 서로 다름 |
  | 인증 취소(`outcome: 'cancelled'`) | "결제를 취소했어요.", 승인 요청 0회, 서버 PENDING |
  | `pk-slow`, `pk-5xx` | 승인 응답 200·`PROCESSING`(승인 상태가 아직 확정 안 됨), 화면 "결제 결과를 확인하고 있어요" → 완료 화면, 서버 PAID, 승인 1회 |
  | `pk-mismatch` | 승인 응답 200·`PROCESSING`. 서버 상태가 30초 안에 PROCESSING(2026-12-19 환경에서는 계속 PROCESSING) 또는 보상 뒤 CANCELLED·EXPIRED면 각각 "결제 결과를 확인하고 있어요"·"주문이 취소되었어요"·"주문 기한이 지났어요"를 새로고침 뒤 단정하고, 완료 화면·PAID는 아님 |
  - 만료(PENDING TTL 10분)는 E2E에서 하지 않고 UI E2E·`tests/orders.test.ts` 계열 단위 테스트로 문구와 조회 중지만 확인한다.
  - `pk-slow`·`pk-5xx`·`pk-mismatch`는 Infra#122 가짜 토스가 필요하다.
- `payment/order-screens.spec.ts`(#117): ① 카드 거절로 결제 대기가 된 주문 → 마이페이지 최근 주문 "결제 대기" → 주문 내역 카드의 "이어서 결제" → 주문서, 취소·환불 내역에는 없음 ② 결제 완료 주문 → 주문 내역 카드(이어서 결제 없음)·주문 상세 링크 → 전체 환불 뒤 취소·환불 내역에 "환불 완료" 카드, 마이페이지 "전체 환불".
- `payment/item-refunds.spec.ts`(#89): 쿠폰(3,000원, SKU 단위)을 쓴 2개 주문 → 환불 신청 창(안내 문구) → 1개 환불(쿠폰은 USED, 배송비 없음) → 남은 1개(상품이 전부 환불되므로 배송비 3,000원 포함, 쿠폰 AVAILABLE로 복원, 환불 합계 = 결제 금액) → 환불 상세의 "배송비 환불" 줄 → 취소·환불 내역. 7일 지난 주문(`orders.paid_at`을 8일 앞으로 옮김, `tests/e2e/support/localDb.ts`)은 환불 신청 버튼 없이 재구매만. 서버: 다른 구매자 조회 404, 환불 가능 수량 초과 거절, 멱등 키 재전송은 같은 환불, 이미 환불한 항목 재환불 거절, 환불 뒤 Core DB의 SKU 재고 +1(Catalog 사본은 늦게 따라오므로 원본으로 확인).
- `payment/mock2.spec.ts`(#111, 새 주문 API `/orders/{n}/checkout`·`/approval`)는 토스 장애(503)를 일으켜 결제창이 MOCK_2가 되는지, 그 결제창으로 결제하면 주문이 PAID가 되는지(승인 키 `mock2-*`), 장애를 풀면 새 결제창이 다시 TOSS가 되고 그 결제도 주문 PAID가 되는지를 확인한다. 주문 조회에는 PG 이름이 없어 "MOCK_2"는 결제창(checkout 응답의 `pgProvider`)으로, 결제 결과는 주문 상태 PAID로 단정한다.
  - 2026-12-19 단독 실행 통과(약 40초), 끝난 뒤 토스 Mock에 priority 1 stub 0건. 이 환경의 `/tmp/start-apps.sh`에 두 설정을 넣어 Payment만 다시 띄웠다.
  - 준비: Payment를 `PAYMENT_PG_MOCK2_BASE_URL=http://localhost:59081`, `PAYMENT_PG_MOCK2_SECRET_KEY=local-mock-secret`와 함께 띄운다(3단계). 없으면 서킷이 열려도 결제창이 MOCK_2가 되지 않아 실패한다.
  - 흐름: 화면 구매자의 주문서를 먼저 만든 뒤, 토스 Mock WireMock admin(`127.0.0.1:59080/__admin`, `E2E_TOSS_MOCK_ADMIN_URL`로 변경 가능)에 우선순위 1 503 stub(`metadata.e2e = frontend-111-mock2`)을 넣는다. 새 구매자들로 API 승인을 보내 결제창이 MOCK_2가 될 때까지 실패시킨다(Payment `pgToss` 서킷 CLOSED→OPEN). 화면 구매자가 결제하면 결제창 `pgProvider` MOCK_2 → "테스트 결제사(MOCK_2) — 실제 결제 아님" 확인 화면 → 결제(`mock2-<uuid>` 키) → payment-return 콜백 → 승인 → "결제가 완료되었어요", 서버 PAID·APPROVED·MOCK_2. stub을 지운 뒤 새 결제창이 TOSS로 돌아오고 그 결제창 승인이 PAID·TOSS인지 확인한다.
  - 정리: 시작 전과 `afterAll`에서 같은 metadata의 stub을 모두 지우고 0건인지 확인한다. 테스트가 중간에 멈췄다면 `curl -s 127.0.0.1:59080/__admin/mappings`에서 priority 1 stub이 남았는지 보고 `curl -X DELETE 127.0.0.1:59080/__admin/mappings/<id>`로 지운다.
  - 서킷은 OPEN 30초 뒤 HALF_OPEN이 된다(Backend `payment-service` `application.yml`의 `resilience4j` `pg` 설정). 2026-12-11 실행에서는 실패 승인 4건 뒤 OPEN, stub 삭제 34초 뒤 TOSS로 돌아왔다. 서킷을 열려고 만든 구매자 주문은 이 테스트가 정리하지 않는다(로컬 회원·주문이 쌓인다).
  - MOCK_2 확인 화면은 개발 모드(`e2e:payment`의 Vite) 또는 `VITE_ENABLE_MOCK2_PG=true`일 때만 켜진다. 2026-12-11 확인: 기본 `npm run build`의 `dist/assets/*.js`에 `mock2-`·"실제 결제 아님" 0건(`MOCK_2:void 0`), `VITE_ENABLE_MOCK2_PG=true` 빌드에는 각각 포함.
  - `pgProvider`가 null이거나 모르는 값일 때 결제를 시작하지 않는 동작은 실제 Backend로 만들 수 없어 단위 테스트(`tests/orderSheets.test.ts`)로만 확인한다.
- #108 병합 뒤에는 `VITE_TOSS_WIDGET_CLIENT_KEY`가 있으면 앱이 인증 대역 대신 토스 위젯을 쓴다. `e2e:payment`가 띄우는 Vite는 이 값을 빈 값으로 덮어쓴다.
- Playwright 브라우저가 없으면 `npx playwright install chromium`. 이번 확인은 번들 chromium 없이 설치된 Chrome으로 실행했다(설정을 감싼 로컬 config에서 `use.channel: 'chrome'`, 커밋하지 않음).
