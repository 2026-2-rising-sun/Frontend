import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, Input, Select, Skeleton } from '../../components/ui'
import type { InsightGroup, InsightGroupBy, InsightQuery, Insights } from '../../domain/analytics'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice } from '../../lib/format'
import seller from '../seller/seller.module.css'
import { ColumnChart, LineChart } from './charts'
import { AnalyticsTabs, BarList, Definitions, Section, SortHeader, StaleAlert } from './components'
import { ENGAGEMENT_LABEL, FUNNEL_LABEL, GROUP_HEADING, GROUP_OPTIONS, VIEWER_OPTIONS, formatCount, formatMonthDay, formatPct, formatRatio, insightQuery, ratio, sortRows, type Sort } from './metrics'
import styles from './analytics.module.css'

export function SellerInsightsPage() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const query = insightQuery(params)
  // 다시 조회하는 동안 남아 있는 결과는 그 결과를 만든 조건으로 읽는다.
  const insights = useAsync(async () => ({ query, data: await api.seller.analytics.insights(query) }), [api, params.toString()])
  const result = insights.data
  // 조건이 바뀌거나 서버 기본 기간을 받으면 입력값을 다시 맞춘다.
  const formKey = `${params.toString()}|${result?.data.from}|${result?.data.to}`

  return <>
    <header className={seller.pageHead}>
      <p className={seller.eyebrow}>SELLER CENTER</p>
      <div><h1 className="t-h1">관계 인사이트</h1><p className={seller.pageDescription}>시청 행동과 구매의 관계를 조건별로 좁혀 보세요.</p></div>
    </header>
    <AnalyticsTabs />
    <FilterForm key={formKey} query={query} defaults={result?.data} options={result?.data.filters}
      onApply={next => setParams(Object.fromEntries(Object.entries(next).filter((entry): entry is [string, string] => !!entry[1])))}
      onReset={() => setParams({})} />
    <StaleAlert state={insights} />
    <AsyncView state={insights} skeleton={<Skeleton height={480} radius={14} />}>
      {({ query: applied, data }) => (
        <div className={`${styles.results} ${insights.loading ? styles.busy : ''}`} aria-busy={insights.loading}>
          <p className={styles.note} role="status">
            {insights.loading ? '조건에 맞는 결과를 불러오고 있어요…' : `${data.from} ~ ${data.to} (방송 시작일 기준, 한국 시간)에 시작한 방송의 결과예요.`}
          </p>
          {applied.viewer === 'GUEST' && <Alert type="info" title="비회원의 구매는 방송에 연결할 수 없어 0으로 표시돼요." />}
          <Funnel data={data} productFiltered={!!applied.productId} />
          <BroadcastTrends query={applied} guest={applied.viewer === 'GUEST'} />
          <Groups key={applied.groupBy} groups={data.groups} groupBy={applied.groupBy} />
          <Relations relations={data.relations} guest={applied.viewer === 'GUEST'} />
        </div>
      )}
    </AsyncView>
    <Definitions metrics={['attributedAmount', 'attributedOrders']} />
  </>
}

function FilterForm({ query, defaults, options, onApply, onReset }: { query: InsightQuery; defaults?: Insights; options?: Insights['filters']; onApply: (query: InsightQuery) => void; onReset: () => void }) {
  const [draft, setDraft] = useState<InsightQuery>({ ...query, from: query.from ?? defaults?.from, to: query.to ?? defaults?.to })
  const invalidRange = !!draft.from && !!draft.to && draft.from > draft.to
  const set = (patch: Partial<InsightQuery>) => setDraft(value => ({ ...value, ...patch }))
  const submit = (event: FormEvent) => { event.preventDefault(); if (!invalidRange) onApply(draft) }
  const broadcasts = (options?.broadcasts ?? []).map(item => ({ value: item.broadcastId, label: `${item.title} (${item.broadcastId})` }))
  const products = (options?.products ?? []).map(item => ({ value: item.productId, label: `${item.name} (${item.productId})` }))
  // 목록에 없는 선택값(조회 실패 등)도 화면에 남겨 사용자가 바꿀 수 있게 한다.
  const choices = (list: { value: string; label: string }[], selected: string | undefined, all: string) => [
    { value: '', label: all },
    ...(selected && !list.some(item => item.value === selected) ? [{ value: selected, label: `#${selected}` }] : []),
    ...list,
  ]
  return (
    <form className={styles.filters} onSubmit={submit} aria-label="조회 조건">
      <Input label="시작일" type="date" value={draft.from ?? ''} max={draft.to} onChange={event => set({ from: event.target.value || undefined })} />
      <Input label="종료일" type="date" value={draft.to ?? ''} min={draft.from} error={invalidRange ? '종료일은 시작일 이후여야 해요.' : undefined} onChange={event => set({ to: event.target.value || undefined })} />
      <div className={styles.field}><span aria-hidden="true">방송</span><Select aria-label="방송" value={draft.broadcastId ?? ''} options={choices(broadcasts, draft.broadcastId, '전체 방송')} onChange={value => set({ broadcastId: value || undefined })} /></div>
      <div className={styles.field}><span aria-hidden="true">상품</span><Select aria-label="상품" value={draft.productId ?? ''} options={choices(products, draft.productId, '전체 상품')} onChange={value => set({ productId: value || undefined })} /></div>
      <div className={styles.field}><span aria-hidden="true">시청자 구분</span><Select aria-label="시청자 구분" value={draft.viewer} options={VIEWER_OPTIONS} onChange={viewer => set({ viewer })} /></div>
      <div className={styles.field}><span aria-hidden="true">묶음 기준</span><Select aria-label="묶음 기준" value={draft.groupBy} options={GROUP_OPTIONS} onChange={groupBy => set({ groupBy })} /></div>
      <div className={styles.filterActions}>
        <Button type="button" variant="secondary" onClick={() => { setDraft({ viewer: 'ALL', groupBy: 'BROADCAST', from: defaults?.from, to: defaults?.to }); onReset() }}>초기화</Button>
        <Button type="submit" disabled={invalidRange}>조회</Button>
      </div>
    </form>
  )
}

function Funnel({ data, productFiltered }: { data: Insights; productFiltered: boolean }) {
  const entered = data.funnel.find(step => step.stage === 'ENTER')?.viewers ?? 0
  return (
    <Section title="구매 단계" note={`단계별 고유 시청자 수예요.${productFiltered ? ' 상품 조건은 그 상품을 연결한 방송만 보고, 상품 노출 이후 단계를 그 상품으로 좁혀요.' : ''}`}>
      <ColumnChart label="단계별 시청자 수" rows={data.funnel.map((step, index) => ({
        key: step.stage,
        label: FUNNEL_LABEL[step.stage],
        value: step.viewers,
        valueText: `${formatCount(step.viewers)}명`,
        sub: index === 0 ? '기준' : `입장 대비 ${formatRatio(step.viewers, entered)}`,
        detail: index === 0 ? undefined : `이전 단계 대비 ${formatRatio(step.viewers, data.funnel[index - 1].viewers)}`,
      }))} />
    </Section>
  )
}

/**
 * 같은 조건의 방송별 묶음을 방송 순서대로 이어 거래액·전환율·시청자 수 추이를 그린다.
 * 단위가 달라 한 축에 겹치지 않고 그래프를 셋으로 나눈다. 날짜는 방송 목록에서 찾는다.
 */
function BroadcastTrends({ query, guest }: { query: InsightQuery; guest: boolean }) {
  const api = useApi()
  const trend = useAsync(async () => {
    const [insights, list] = await Promise.all([api.seller.analytics.insights({ ...query, groupBy: 'BROADCAST' }), api.seller.analytics.overview({ size: 100 })])
    const started = new Map(list.items.map(item => [item.broadcastId, item.startedAt]))
    // 방송별 묶음은 최근 방송부터 온다.
    return [...insights.groups].reverse().map(group => ({ ...group, date: started.get(group.key) }))
  }, [api, JSON.stringify(query)])
  const point = (group: InsightGroup & { date?: string }, value: number, valueText: string) => ({
    key: group.key, label: group.date ? formatMonthDay(group.date) : group.key, value, valueText, detail: `${group.label} (${group.key})`,
  })
  return (
    <Section title="방송별 추이" note="조건에 맞는 방송을 시작한 순서대로 이었어요. 단위가 달라 지표마다 그래프를 나눴어요.">
      <AsyncView state={trend} skeleton={<Skeleton height={240} radius={14} />}>
        {groups => (
          <div className={styles.multiples}>
            <LineChart title="방송 거래액" label="방송별 방송 거래액 추이" height={140} table={false}
              points={groups.map(group => point(group, group.amount, formatPrice(group.amount)))} />
            {!guest && <LineChart title="구매 전환율" label="방송별 구매 전환율 추이" height={140} table={false} axis={value => formatPct(value)}
              points={groups.map(group => point(group, ratio(group.buyers, group.viewers) ?? 0, formatRatio(group.buyers, group.viewers)))} />}
            <LineChart title="시청자 수" label="방송별 시청자 수 추이" height={140} table={false}
              points={groups.map(group => point(group, group.viewers, `${formatCount(group.viewers)}명`))} />
          </div>
        )}
      </AsyncView>
    </Section>
  )
}

type GroupRow = InsightGroup & { conversion: number }
const GROUP_COLUMNS = [
  ['viewers', '시청자 수'],
  ['impressions', '상품 노출'],
  ['clicks', '상품 클릭'],
  ['buyers', '구매자 수'],
  ['orders', '방송 거래 건수'],
  ['amount', '방송 거래액'],
] as const

function Groups({ groups, groupBy }: { groups: InsightGroup[]; groupBy: InsightGroupBy }) {
  const [sort, setSort] = useState<Sort<keyof GroupRow> | null>(null)
  const heading = GROUP_HEADING[groupBy]
  // 상품별 묶음의 viewers 는 그 상품을 보거나 누른 사람이다.
  const columns = GROUP_COLUMNS.map(([key, label]) => [key, key === 'viewers' && groupBy === 'PRODUCT' ? '상품을 본 사람' : label] as const)
  // 시청자가 없는 묶음은 정렬에서 가장 낮게 두고 '-' 로 표시한다.
  const rows: GroupRow[] = groups.map(group => ({ ...group, conversion: ratio(group.buyers, group.viewers) ?? -1 }))
  return (
    <Section title={`${heading}별 비교`} note="그래프에서 볼 지표를 고르고, 표는 열 이름을 누르면 정렬해요.">
      {rows.length > 0 && <GroupChart rows={rows} groupBy={groupBy} heading={heading} />}
      {!rows.length ? <p className={styles.empty}>조건에 맞는 데이터가 없어요.</p> : (
        <div className={styles.tableScroll} tabIndex={0} role="group" aria-label={`${heading}별 비교 표`}>
          <table className={styles.table}>
            <thead>
              <tr>
                {/* 요일·시간대 열은 이름 대신 시간 순서를 담은 key 로 정렬한다. */}
                <SortHeader column={groupBy === 'WEEKDAY' || groupBy === 'HOUR' ? 'key' : 'label'} label={heading} sort={sort} onSort={setSort} className={styles.sticky} />
                {columns.map(([key, label]) => <SortHeader key={key} column={key} label={label} sort={sort} onSort={setSort} className={styles.number} />)}
                <SortHeader column="conversion" label="구매 전환율" sort={sort} onSort={setSort} className={styles.number} />
              </tr>
            </thead>
            <tbody>
              {sortRows(rows, sort).map(row => (
                <tr key={row.key}>
                  <th scope="row" className={`${styles.sticky} ${styles.name}`}>{row.label}</th>
                  {columns.map(([key]) => <td key={key} className={styles.number}>{key === 'amount' ? formatPrice(row.amount) : formatCount(row[key])}</td>)}
                  <td className={styles.number}>{formatRatio(row.buyers, row.viewers)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

const CHART_METRICS = [
  { key: 'amount', label: '방송 거래액', format: (row: GroupRow) => formatPrice(row.amount), value: (row: GroupRow) => row.amount },
  { key: 'conversion', label: '구매 전환율', format: (row: GroupRow) => formatRatio(row.buyers, row.viewers), value: (row: GroupRow) => Math.max(0, row.conversion) },
  { key: 'viewers', label: '시청자 수', format: (row: GroupRow) => `${formatCount(row.viewers)}명`, value: (row: GroupRow) => row.viewers },
] as const
const TOP = 10

/** 요일·시간대는 시간 순서대로 세로 막대, 방송·상품은 이름이 길어 상위 10개를 가로 막대로 보여준다. */
function GroupChart({ rows, groupBy, heading }: { rows: GroupRow[]; groupBy: InsightGroupBy; heading: string }) {
  const [metricKey, setMetricKey] = useState<(typeof CHART_METRICS)[number]['key']>('amount')
  const metric = CHART_METRICS.find(item => item.key === metricKey)!
  const timeline = groupBy === 'WEEKDAY' || groupBy === 'HOUR'
  const detail = (row: GroupRow) => `시청 ${formatCount(row.viewers)} · 구매 ${formatCount(row.buyers)} · ${formatPrice(row.amount)}`
  return <>
    <div className={styles.toggle} role="group" aria-label="그래프 지표">
      {CHART_METRICS.map(item => <button key={item.key} type="button" aria-pressed={item.key === metricKey} onClick={() => setMetricKey(item.key)}>{item.label}</button>)}
    </div>
    {timeline ? (
      <ColumnChart label={`${heading}별 ${metric.label}`} table={false} axis={metric.key === 'conversion' ? value => formatPct(value) : undefined}
        rows={sortRows(rows, { key: 'key', direction: 'asc' }).map(row => ({ key: row.key, label: row.label, value: metric.value(row), valueText: metric.format(row), detail: detail(row) }))} />
    ) : (
      <div className={styles.panel}>
        <BarList label={`${heading}별 ${metric.label} 상위 ${TOP}개`} rows={[...rows].sort((a, b) => metric.value(b) - metric.value(a)).slice(0, TOP).map(row => ({
          // 이름이 같은 방송이 있을 수 있어 방송코드를 붙인다.
          key: row.key, label: groupBy === 'BROADCAST' ? `${row.label} (${row.key})` : row.label, value: metric.value(row), valueText: metric.format(row), note: detail(row),
        }))} />
        {rows.length > TOP && <p className={styles.note}>상위 {TOP}개만 그렸어요. 전체는 아래 표에 있어요.</p>}
      </div>
    )}
  </>
}

function Relations({ relations, guest }: { relations: Insights['relations']; guest: boolean }) {
  const conversion = (rows: { key: string; label: string; viewers: number; buyers: number; conversionPct: number }[], label: string) => {
    if (guest) return <p className={styles.empty}>비회원은 구매를 연결할 수 없어 전환율을 계산하지 않아요.</p>
    if (!rows.some(row => row.viewers > 0)) return <p className={styles.empty}>조건에 맞는 데이터가 없어요.</p>
    return <BarList label={label} rows={rows.map(row => ({
      key: row.key, label: row.label, value: row.conversionPct,
      valueText: row.viewers > 0 ? formatPct(row.conversionPct) : '-',
      note: `구매 ${formatCount(row.buyers)}건 / 시청 ${formatCount(row.viewers)}건`,
    }))} />
  }
  return (
    <div className={styles.relations}>
      <p className={`${styles.note} ${styles.wide}`}>시청 시간·참여 전환은 방송마다 따로 세어요. 같은 사람이 두 방송을 보면 시청 2건이에요.</p>
      <Section title="시청 시간과 전환" note="시청 시간 구간별 구매 전환율">
        <div className={styles.panel}>{conversion(relations.watchTime.map(row => ({ ...row, key: row.bucket, label: row.bucket })), '시청 시간 구간별 구매 전환율')}</div>
      </Section>
      <Section title="참여와 전환" note="채팅·좋아요 참여별 구매 전환율">
        <div className={styles.panel}>{conversion(relations.engagement.map(row => ({ ...row, key: row.segment, label: ENGAGEMENT_LABEL[row.segment] })), '참여 유형별 구매 전환율')}</div>
      </Section>
      <Section title="쿠폰과 객단가" note="쿠폰 사용 여부별 방송 거래 1건당 금액">
        <div className={styles.panel}>
          {!relations.coupon.some(row => row.orders > 0) ? <p className={styles.empty}>{guest ? '비회원은 구매를 연결할 수 없어 객단가를 계산하지 않아요.' : '조건에 맞는 주문이 없어요.'}</p> : (
            <BarList label="쿠폰 사용 여부별 객단가" rows={relations.coupon.map(row => ({
              key: String(row.used), label: row.used ? '쿠폰 사용' : '쿠폰 미사용', value: row.avgAmount,
              valueText: row.orders > 0 ? formatPrice(Math.round(row.avgAmount)) : '-',
              note: `주문 ${formatCount(row.orders)}건 · 합계 ${formatPrice(row.amount)}`,
            }))} />
          )}
        </div>
      </Section>
    </div>
  )
}
