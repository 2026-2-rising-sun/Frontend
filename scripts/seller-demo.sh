#!/usr/bin/env bash
# 판매자 콘솔 방송통계와 비즈니스 Grafana 를 이 브랜치의 코드로 로컬에 띄운다(macOS).
# Backend·Infra 는 같은 이름의 브랜치를 Frontend 옆 폴더에 받아 쓴다. 안내: docs/seller-analytics-demo.md
#   ./scripts/seller-demo.sh up      처음 실행: 코드 받기, 합성 데이터 적재, 웹·Grafana 시작
#   ./scripts/seller-demo.sh start   이미 적재한 데이터로 다시 시작
#   ./scripts/seller-demo.sh down    모두 내리기(데이터는 남는다)
set -euo pipefail

BRANCH='feat/#90-seller-broadcast-stats'
FRONTEND_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BACKEND_DIR="${BACKEND_DIR:-$(dirname "$FRONTEND_DIR")/Backend}"
INFRA_DIR="${INFRA_DIR:-$(dirname "$FRONTEND_DIR")/Infra}"
export FRONTEND_DIR BACKEND_DIR
DEMO="$INFRA_DIR/local/business-demo"
# 합성 데이터의 마지막 30일. 대시보드 기본값(최근 30일)은 시간이 지나면 비므로 기간을 고정한 주소를 쓴다.
GRAFANA_URL="http://127.0.0.1:${DEMO_GRAFANA_PORT:-13300}/d/business?from=2026-10-29T15:00:00.000Z&to=2026-11-29T14:59:59.000Z"

die() { echo "오류: $*" >&2; exit 1; }

preflight() {
  local tool
  for tool in git docker node npm python3; do
    command -v "$tool" >/dev/null || die "$tool 이(가) 없다."
  done
  docker info >/dev/null 2>&1 || die "Docker 가 실행 중이 아니다. Docker Desktop 을 켠다."
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)' \
    || die "Node 22.18 이상이 필요하다(지금 $(node -v))."
  [ -n "${JAVA_HOME:-}" ] || /usr/libexec/java_home -v 21 >/dev/null 2>&1 || die "Java 21 이 필요하다."
}

prepare_repo() { # 저장소이름 폴더
  local name="$1" dir="$2"
  [ -d "$dir/.git" ] || git clone "https://github.com/2026-2-rising-sun/$name.git" "$dir"
  git -C "$dir" fetch origin "$BRANCH"
  [ -z "$(git -C "$dir" status --porcelain --untracked-files=no)" ] \
    || die "$dir 에 커밋하지 않은 변경이 있다. 정리한 뒤 다시 실행한다."
  git -C "$dir" checkout "$BRANCH" 2>/dev/null || git -C "$dir" checkout -b "$BRANCH" --track "origin/$BRANCH"
  git -C "$dir" merge --ff-only "origin/$BRANCH"
}

print_urls() {
  echo
  echo "웹      : http://127.0.0.1:${DEMO_WEB_PORT:-5183}"
  echo "          로그인 화면 '개발용 테스트 계정' > '판매자 계정 입력' 후 판매자 콘솔 > 방송통계"
  echo "Grafana : $GRAFANA_URL"
}

case "${1:-up}" in
  up)
    preflight
    prepare_repo Backend "$BACKEND_DIR"
    prepare_repo Infra "$INFRA_DIR"
    (cd "$FRONTEND_DIR" && npm ci)
    "$DEMO/run.sh" web-down
    "$DEMO/run.sh" up
    "$DEMO/run.sh" web
    print_urls
    ;;
  start)
    preflight
    [ -x "$DEMO/run.sh" ] || die "먼저 ./scripts/seller-demo.sh up 을 실행한다."
    docker compose -f "$DEMO/docker-compose.yml" up -d --wait postgres grafana
    "$DEMO/run.sh" web
    print_urls
    ;;
  down) "$DEMO/run.sh" down ;;
  *) die "알 수 없는 명령: $1 (up|start|down)" ;;
esac
