# 판매자 방송통계·비즈니스 Grafana 로컬에서 보기

이 브랜치의 화면을 다른 맥에서 똑같이 띄우는 방법이다. 데이터는 모두 합성이다.

## 필요한 것

| 항목 | 조건 |
|---|---|
| macOS 도구 | git, Python 3.9 이상 |
| Docker Desktop | 메모리 8GB 이상 권장 |
| Java | 21 |
| Node | 22.18 이상 |
| 디스크 | 약 12GB 여유 |

## 처음 실행

```bash
git clone https://github.com/2026-2-rising-sun/Frontend.git
cd Frontend
git checkout 'feat/#90-seller-broadcast-stats'
./scripts/seller-demo.sh up
```

- `Frontend` 옆에 `Backend`·`Infra`를 받아 같은 이름의 브랜치로 맞춘다.
- 합성 데이터 적재에 수 분이 걸린다. 첫 실행은 이미지·의존성 다운로드가 더해진다.
- 이미 받아 둔 저장소에 커밋하지 않은 변경이 있으면 멈춘다.

## 다시 시작·종료

| 명령 | 내용 |
|---|---|
| `./scripts/seller-demo.sh start` | 적재한 데이터로 다시 시작 |
| `./scripts/seller-demo.sh down` | 모두 내리기(데이터 유지) |
| `./scripts/seller-demo.sh up` | 데이터를 새로 적재 |

## 볼 화면

| 화면 | 주소 |
|---|---|
| 웹 | http://127.0.0.1:5183 |
| 판매자 콘솔 | 로그인 화면 "개발용 테스트 계정" → "판매자 계정 입력" → 판매자 콘솔 → 방송통계 |
| Grafana | 스크립트가 끝날 때 출력하는 주소(합성 데이터 마지막 30일로 기간 고정) |

## 브랜치

| 저장소 | 브랜치 | 담긴 것 |
|---|---|---|
| Frontend | `feat/#90-seller-broadcast-stats` | 방송통계 화면, 시청 행동 수집, 실행 스크립트 |
| Backend | 같은 이름 | 시청 행동·결제 귀속 저장, 판매자 통계 API, 방송 소유자 |
| Infra | 같은 이름 | 합성 데이터, Grafana 대시보드, 데모 스택 |

## 실제 서비스와 다른 점

| 항목 | 내용 |
|---|---|
| 상품 목록·상세 | 데모 모의 서버가 응답(ID·가격·재고는 데모 DB) |
| 브랜드·정가·만족도·기획전·선착순 쿠폰·알림 | 꾸민 값 |
| 결제 | payment 서비스를 띄우지 않아 주문서까지 |
| 세일 화면 | 유효 쿠폰이 없어 비어 있음 |
| 예정 방송 | 실행한 날 기준으로 만들어 날짜가 달라진다 |

자세한 데모 구성은 Infra `local/business-demo/README.md`.
