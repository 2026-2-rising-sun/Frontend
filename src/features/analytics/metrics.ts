import type { EngagementSegment, FunnelStage, InsightGroupBy, InsightQuery, Metrics, ViewerSegment } from '../../domain/analytics'

export const formatCount = (value: number) => value.toLocaleString('ko-KR')
/** 그래프 축 이름용 짧은 날짜(한국 시간). 예: 11/28 */
export const formatMonthDay = (iso: string) => {
  const parts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' }).formatToParts(new Date(iso))
  return `${parts.find(part => part.type === 'month')?.value}/${parts.find(part => part.type === 'day')?.value}`
}

/** 축 눈금·작은 글씨용 짧은 수. 1만 이상은 만, 1억 이상은 억 단위 */
export function formatCompact(value: number): string {
  const short = (n: number) => n.toLocaleString('ko-KR', { maximumFractionDigits: n >= 100 ? 0 : 1 })
  if (value >= 1e8) return `${short(value / 1e8)}억`
  if (value >= 1e4) return `${short(value / 1e4)}만`
  return formatCount(Math.round(value))
}
export const formatPct =(value: number) => `${value.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}%`
/** 분모가 0이면 비율을 만들지 않는다. */
export const ratio = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : null)
export const formatRatio = (part: number, whole: number) => { const value = ratio(part, whole); return value === null ? '-' : formatPct(value) }

/** 초 → m:ss, 1시간 이상은 h:mm:ss */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`
}

export interface Change { direction: 'up' | 'down' | 'same' | 'none'; text: string }

/** 직전 종료 방송 대비 변화. 직전 값이 0이면 비율을 계산하지 않는다. */
export function changeFrom(current: number, previous: number | undefined): Change {
  if (previous === undefined) return { direction: 'none', text: '직전 방송 없음' }
  if (previous === 0) return current > 0 ? { direction: 'up', text: '직전 0에서 증가 ▲' } : { direction: 'same', text: '직전 대비 0%' }
  const pct = Math.round(((current - previous) / previous) * 1000) / 10
  if (pct === 0) return { direction: 'same', text: '직전 대비 0%' }
  return { direction: pct > 0 ? 'up' : 'down', text: `직전 대비 ${formatPct(Math.abs(pct))} ${pct > 0 ? '▲' : '▼'}` }
}

export interface Sort<K> { key: K; direction: 'asc' | 'desc' }

/** 같은 열을 다시 누르면 방향을 바꾸고, 새 열은 큰 값부터 보여준다. */
export const nextSort = <K>(sort: Sort<K> | null, key: K): Sort<K> => ({ key, direction: sort?.key === key && sort.direction === 'desc' ? 'asc' : 'desc' })

/** sort 가 없으면 서버 순서를 유지한다. */
export function sortRows<T>(rows: readonly T[], sort: Sort<keyof T> | null): T[] {
  if (!sort) return [...rows]
  const sign = sort.direction === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const x = a[sort.key]
    const y = b[sort.key]
    return sign * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'ko-KR', { numeric: true }))
  })
}

/** 현재 페이지를 가운데에 둔 페이지 번호(0부터) 묶음 */
export function pageWindow(page: number, totalPages: number, size = 5): number[] {
  const start = Math.max(0, Math.min(page - Math.floor(size / 2), totalPages - size))
  return Array.from({ length: Math.max(0, Math.min(size, totalPages - start)) }, (_, index) => start + index)
}

export const DEFINITIONS: Record<keyof Metrics, { label: string; text: string }> = {
  enterCount: { label: '누적 시청수', text: 'LIVE 방송 화면에 들어온 횟수' },
  viewerCount: { label: '누적 시청자 수', text: '중복을 뺀 시청자 수. 같은 사람이 두 번 들어와도 1명' },
  likeCount: { label: '좋아요 수', text: '좋아요를 누른 회원 수' },
  chatCount: { label: '채팅 수', text: '입력된 채팅의 총 개수' },
  avgWatchSeconds: { label: '평균 지속 시청 시간', text: '총 지속 시청 시간 ÷ 방송 화면 PV' },
  alertCount: { label: '방송 알림 설정 수', text: '알림을 켠 회원 수' },
  shareCount: { label: '공유 수', text: '공유 버튼을 누른 횟수' },
  attributedAmount: { label: '방송 거래액', text: '방송 상품을 클릭한 뒤 24시간 안에 주문한 금액(last-click)' },
  attributedOrders: { label: '방송 거래 건수', text: '방송 거래에 해당하는 주문 항목 수' },
  attributedQuantity: { label: '방송 거래 상품 수량', text: '방송 거래로 팔린 상품 수량' },
  productAmount: { label: '상품 총 거래액', text: '시청 여부와 관계없이 방송 시간 중 결제된 방송 상품 금액' },
  productOrders: { label: '상품 총 거래 건수', text: '방송 시간 중 결제된 방송 상품 주문 항목 수' },
  productQuantity: { label: '상품 총 거래 상품 수량', text: '방송 시간 중 결제된 방송 상품 수량' },
}

export const SALES_NOTE = '환불, 취소는 차감하지 않아요. 방송 거래는 방송 상품 클릭 후 24시간 안의 주문(last-click)이에요.'

export const FUNNEL_LABEL: Record<FunnelStage, string> = { ENTER: '방송 입장', IMPRESSION: '상품 노출', DETAIL_CLICK: '상품 상세 클릭', BUY_CLICK: '바로 구매 클릭', PURCHASE: '구매' }
export const ENGAGEMENT_LABEL: Record<EngagementSegment, string> = { CHAT: '채팅 참여', LIKE_ONLY: '좋아요만', NONE: '참여 없음' }
export const VIEWER_OPTIONS: { value: ViewerSegment; label: string }[] = [{ value: 'ALL', label: '전체 시청자' }, { value: 'MEMBER', label: '로그인 회원' }, { value: 'GUEST', label: '비회원' }]
export const GROUP_OPTIONS: { value: InsightGroupBy; label: string }[] = [{ value: 'BROADCAST', label: '방송별' }, { value: 'PRODUCT', label: '상품별' }, { value: 'WEEKDAY', label: '요일별' }, { value: 'HOUR', label: '시간대별' }]
export const GROUP_HEADING: Record<InsightGroupBy, string> = { BROADCAST: '방송', PRODUCT: '상품', WEEKDAY: '요일', HOUR: '시간대' }

/** 주소의 검색 조건 → 조회 조건. 알 수 없는 값은 기본값으로 본다. */
export function insightQuery(params: URLSearchParams): InsightQuery {
  return {
    from: params.get('from') ?? undefined,
    to: params.get('to') ?? undefined,
    broadcastId: params.get('broadcastId') ?? undefined,
    productId: params.get('productId') ?? undefined,
    viewer: VIEWER_OPTIONS.find(item => item.value === params.get('viewer'))?.value ?? 'ALL',
    groupBy: GROUP_OPTIONS.find(item => item.value === params.get('groupBy'))?.value ?? 'BROADCAST',
  }
}

/** 0부터 시작하는 눈금의 위쪽 끝을 읽기 쉬운 값으로 올린다. */
export function niceMax(value: number): number {
  if (value <= 4) return 4
  const unit = 10 ** Math.floor(Math.log10(value))
  return ([1, 2, 4, 5, 10].find(step => step * unit >= value) ?? 10) * unit
}
