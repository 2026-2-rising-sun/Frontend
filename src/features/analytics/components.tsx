import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { Alert, Button } from '../../components/ui'
import type { Metrics } from '../../domain/analytics'
import type { AsyncState } from '../../hooks/useAsync'
import { CompareBars } from './charts'
import { DEFINITIONS, SALES_NOTE, formatCompact, nextSort, pageWindow, type Change, type Sort } from './metrics'
import styles from './analytics.module.css'

export function AnalyticsTabs() {
  const link = ({ isActive }: { isActive: boolean }) => [styles.tab, isActive && styles.tabActive].filter(Boolean).join(' ')
  return (
    <nav className={styles.tabs} aria-label="방송통계 화면">
      <NavLink to="/seller/analytics" end className={link}>방송 실적</NavLink>
      <NavLink to="/seller/analytics/insights" className={link}>관계 인사이트</NavLink>
    </nav>
  )
}

export function Section({ title, note, aside, children }: { title: string; note?: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className={styles.section} aria-label={title}>
      <div className={styles.sectionHead}>
        <div className={styles.sectionTitle}>
          <h2 className="t-h4">{title}</h2>
          {note && <p className={styles.note}>{note}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  )
}

export function MetricCard({ metric, value, unit, hint, change, compare }: { metric: keyof Metrics; value: string; unit?: string; hint?: string; change?: Change; compare?: { current: number; previous: number } }) {
  const { label, text } = DEFINITIONS[metric]
  return (
    <div className={styles.metric} title={text}>
      <dt className={styles.metricLabel}>{label}{hint && <span className={styles.metricHint}> ({hint})</span>}</dt>
      <dd className={styles.metricValue}>{value}{unit && <small>{unit}</small>}</dd>
      {compare && <CompareBars {...compare} format={value => `${formatCompact(value)}${unit ?? ''}`} />}
      {change && <dd className={`${styles.change} ${styles[change.direction]}`}>{change.text}</dd>}
    </div>
  )
}

/** 지표 정의. 화면에 필요한 지표만 넘긴다. */
export function Definitions({ metrics }: { metrics: (keyof Metrics)[] }) {
  return (
    <footer className={styles.footnote}>
      <p>{SALES_NOTE}</p>
      <p>매출은 로그인한 판매자 본인 상품만, 시청 지표는 방송 전체 값이에요.</p>
      <details>
        <summary>지표 설명</summary>
        <dl className={styles.definitions}>
          {metrics.map(key => <div key={key}><dt>{DEFINITIONS[key].label}</dt><dd>{DEFINITIONS[key].text}</dd></div>)}
        </dl>
      </details>
    </footer>
  )
}

/** 이전 결과를 남겨 둔 채 다시 조회에 실패한 경우를 알린다. */
export function StaleAlert({ state }: { state: AsyncState<unknown> }) {
  if (!state.error || !state.data) return null
  return (
    <Alert type="warning" title="최신 결과를 불러오지 못했어요">
      {state.error.message} 아래는 이전에 불러온 결과예요.
      <Button size="S" variant="secondary" onClick={state.reload}>다시 시도</Button>
    </Alert>
  )
}

export function SortHeader<K extends string>({ column, label, sort, onSort, className }: { column: K; label: string; sort: Sort<K> | null; onSort: (sort: Sort<K>) => void; className?: string }) {
  const direction = sort?.key === column ? sort.direction : null
  return (
    <th scope="col" className={className} aria-sort={direction ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={styles.sortButton} onClick={() => onSort(nextSort(sort, column))}>
        {label}<span aria-hidden="true">{direction === 'asc' ? ' ▲' : direction === 'desc' ? ' ▼' : ' ↕'}</span>
      </button>
    </th>
  )
}

export function Pagination({ page, totalPages, onChange }: { page: number; totalPages: number; onChange: (page: number) => void }) {
  if (totalPages <= 1) return null
  return (
    <nav className={styles.pagination} aria-label="페이지 이동">
      <button type="button" className={styles.pageButton} aria-label="이전 페이지" disabled={page <= 0} onClick={() => onChange(page - 1)}>‹</button>
      {pageWindow(page, totalPages).map(index => (
        <button key={index} type="button" className={[styles.pageButton, index === page && styles.pageCurrent].filter(Boolean).join(' ')}
          aria-current={index === page ? 'page' : undefined} aria-label={`${index + 1}페이지`} onClick={() => onChange(index)}>{index + 1}</button>
      ))}
      <button type="button" className={styles.pageButton} aria-label="다음 페이지" disabled={page >= totalPages - 1} onClick={() => onChange(page + 1)}>›</button>
    </nav>
  )
}

/** 가로 막대 목록. 값은 글자로도 함께 적어 색이나 길이에만 기대지 않는다. */
export function BarList({ label, rows }: { label: string; rows: { key: string; label: string; value: number; valueText: string; note: string }[] }) {
  const max = Math.max(0, ...rows.map(row => row.value))
  return (
    <ul className={styles.bars} aria-label={label}>
      {rows.map(row => (
        <li key={row.key} className={styles.barRow} title={`${row.label}: ${row.valueText} · ${row.note}`}>
          <span className={styles.barLabel}>{row.label}</span>
          <strong className={styles.barValue}>{row.valueText}</strong>
          <span className={styles.barTrack} aria-hidden="true"><span className={styles.barFill} style={{ width: `${max > 0 ? (row.value / max) * 100 : 0}%` }} /></span>
          <span className={styles.barNote}>{row.note}</span>
        </li>
      ))}
    </ul>
  )
}
