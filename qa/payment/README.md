# 결제 연동 수동 QA (Frontend#87)

> 이 폴더는 `qa/#87-payment-integration` 브랜치에만 있는 수동 QA 도구다. PR에는 포함되지 않는다.
> 아래 명령의 경로는 `live-commerce/` 기준이다.

## 브랜치
- Frontend: `qa/#87-payment-integration` (#107~#111 병합) — worktree `Frontend/.claude/worktrees/qa-87`
- Infra: `fix/#122-toss-mock-echo-request` — worktree `Infra/.claude/worktrees/122-toss-mock-echo` (compose가 여기서 떠 있음)
- Backend: dev `6c254cba` jar (`Backend/services/*/build/libs`)

## 켜기 / 끄기
| 대상 | 켜기 | 끄기 |
|---|---|---|
| Infra (DB·Kafka·가짜 토스) | `cd Infra/.claude/worktrees/122-toss-mock-echo && docker compose --env-file ../../../local/.env -f local/docker-compose.yml up -d --wait` | 같은 위치에서 `... stop` (`down -v` 금지) |
| Backend 5개 | `Frontend/.claude/worktrees/qa-87/qa/payment/start-backend.sh` | `.../qa/payment/stop-backend.sh` |
| 인증 대역 (57040) | `node Frontend/.claude/worktrees/qa-87/qa/payment/auth-double.mjs` | 터미널에서 Ctrl+C |
| 화면 (5174) | qa-87 폴더에서 `VITE_TOSS_WIDGET_CLIENT_KEY= VITE_PG_AUTH_DOUBLE_URL=http://127.0.0.1:57040 VITE_LIVE_ENABLED=false npx vite --host 127.0.0.1 --port 5174 --strictPort` | 터미널에서 Ctrl+C |

- 접속: http://localhost:5174 · 계정 `user@local.test` / `user` (판매자 `seller@local.test` / `seller`)
- 상품: `/products/1` (E2E 검증 상품, 30,000원)
- 구매자당 진행 중 주문은 1건. 거절·처리 중 주문이 남아 있으면 끝내거나 취소한 뒤 다음 시나리오를 한다.

## 시나리오 고르는 법
주문서 화면 주소(`/order-sheets/{번호}`) 뒤에 붙이고 "결제 인증하기"를 누른다.

| 붙일 것 | 가짜 토스 결과 |
|---|---|
| (없음) | 정상 승인 |
| `?authDoubleScenario=declined` | 카드 거절 |
| `?authDoubleScenario=pending` | 12초 늦게 승인 |
| `?authDoubleScenario=late` | 승인 5xx(결과 불명) → 조회로 승인 |
| `?authDoubleOutcome=cancelled` | 사용자가 인증 창을 닫음 |
| `?authDoubleOutcome=failed` | 인증 실패 |

## 수동 QA 리스트
자동 E2E(14건)는 통과했다. 아래는 사람이 눈으로 확인할 것과 자동으로 못 한 것이다.

### A. 기본 결제
- [ ] A1 상품 상세 → 바로 구매 → 주문서 → 결제 인증 → "결제가 완료되었어요" → 내 주문에 결제 완료로 보임
- [ ] A2 장바구니 담기 → 장바구니 결제 → 완료
- [ ] A3 쿠폰 선택 시 결제 금액이 할인 후 금액으로 바뀌고 그 금액으로 완료

### B. 실패·대기 (화면 문구와 버튼이 자연스러운지)
- [ ] B1 `declined` → "카드 승인이 거절됐어요" 안내, "같은 인증 결과로 승인 다시 확인" 버튼 없음 → 주소에서 쿼리 지우고 다시 결제 → 완료
- [ ] B2 `pending` → "결제 결과를 확인하고 있어요" → 새로고침 없이 완료로 바뀜
- [ ] B3 `late` → 처리 중 → 완료
- [ ] B4 `authDoubleOutcome=cancelled` → 결제 대기 그대로, 다시 결제 가능
- [ ] B5 `authDoubleOutcome=failed` → 실패 안내, 주문은 결제 대기
- [ ] B6 결제 전 "주문 취소" → 취소됨
- [ ] B7 처리 중(B2)에 새로고침·뒤로가기 → 처리 중 화면으로 복구되고 결제가 두 번 나가지 않음

### C. 내 주문·옛 주문 화면
- [ ] C1 결제 전 주문서가 있을 때 내 주문 목록 → "주문서에서 결제하기"로 주문서 화면 이동
- [ ] C2 결제 완료 주문 → "통합 결제 결과 확인" → 주문서 화면(404 아님)
- [ ] C3 옛 방식 주문(있다면) → 결제 버튼 없음, 안내 문구와 "전체 주문 취소"가 이해되는지

### D. 사람이 판단할 것
- [ ] D1 새 문구 톤: 거절, "결제사 연결이 원활하지 않아요", "주문 취소를 처리하고 있어요", "결제 확인이 늦어 자동 취소하고 있어요", "결과 다시 확인"
- [ ] D2 모바일 폭(375px)에서 주문서·결과 화면 레이아웃
- [ ] D3 "테스트 인증 대역 — 실제 PG 인증 아님" 표시가 개발 환경에서만 보이는 게 맞는지

### E. 키·추가 환경이 필요한 것 (자동 검증 안 함)
- [ ] E1 실제 토스 위젯: 화면을 `VITE_TOSS_WIDGET_CLIENT_KEY=test_gck_...`로, `VITE_PG_AUTH_DOUBLE_URL` 없이 띄움 → 토스 위젯 → 테스트 카드 → 완료 (승인은 가짜 토스가 처리)
- [ ] E2 실제 토스 끝까지: Backend Payment를 `local,toss-real` 프로필 + 같은 쌍의 `test_gsk_`로 띄우고 E1 반복 → 토스 개발자센터에 결제 기록 확인
- [ ] E3 MOCK_2 확인 화면을 눈으로: qa-87 worktree에서 `SHOPPING_E2E_PRODUCT_ID=1 npx playwright test tests/e2e/payment/mock2.spec.ts --headed` (`E2E_MODE=payment`, Chromium 필요 — 없으면 `channel: 'chrome'` 설정 사용)
- [ ] E4 키도 대역도 없이 화면을 띄우면 "결제 인증 연결 준비 중" + 결제 버튼 비활성
- [ ] E5 운영 빌드(`npm run build && npx vite preview`)에서 개발용 대역·MOCK_2 화면이 나오지 않음 (번들 검사로는 확인함)
