#!/bin/bash
# 결제 QA용 Backend 5개 서비스(local 프로필 + MOCK_2 후보)를 띄운다. Infra local/.env 값은 출력하지 않는다.
# 인증 묶음은 Backend 문서 위치(build/local/msa-auth, git 제외)에 없으면 만든다. 로그: Backend/build/local/qa-payment/
ROOT=$(cd "$(dirname "$0")" && pwd); while [ "$ROOT" != / ] && ! { [ -d "$ROOT/Backend" ] && [ -d "$ROOT/Infra" ]; }; do ROOT=$(dirname "$ROOT"); done   # Backend·Infra가 있는 live-commerce
B=$ROOT/Backend; LOG=$B/build/local/qa-payment; AUTH=$B/build/local/msa-auth/env.json
mkdir -p "$LOG"
[ -f "$AUTH" ] || (cd "$B" && node scripts/local/auth-env.cjs create --access-ttl PT4H --refresh-ttl P1D --out build/local/msa-auth)
set -a; . "$ROOT/Infra/local/.env"; set +a
export POSTGRES_PORT=${POSTGRES_PORT:-5432} KAFKA_PORT=${KAFKA_PORT:-29092} REDIS_PORT=${REDIS_PORT:-6379}
export PAYMENT_PG_MOCK2_BASE_URL=http://localhost:59081 PAYMENT_PG_MOCK2_SECRET_KEY=local-mock-secret
cd "$LOG"   # Payment가 services/payment-service/.env를 읽지 않게 작업 폴더를 밖에 둔다
for s in member catalog commercecore payment notification; do
  nohup node "$B/scripts/local/auth-env.cjs" exec $s --env "$AUTH" -- java -jar "$B/services/$s-service/build/libs/$s-service-0.0.1-SNAPSHOT.jar" --spring.profiles.active=local > "$LOG/$s.log" 2>&1 &
done
for p in 8081 8082 8083 8085 8086; do for i in $(seq 1 90); do c=$(curl -s -o /dev/null -w '%{http_code}' localhost:$p/actuator/health); [ "$c" != 000 ] && break; sleep 2; done; echo "port $p -> $c (401/403이면 기동됨)"; done
