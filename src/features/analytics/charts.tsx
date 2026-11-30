import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { Link } from 'react-router-dom'
import { formatCompact, niceMax } from './metrics'
import styles from './analytics.module.css'

export interface ChartRow {
  key: string
  label: string
  value: number
  valueText: string
  /** 막대 이름 아래 작은 글씨(예: 입장 대비 비율) */
  sub?: string
  /** 올리거나 초점을 줄 때만 보이는 설명 */
  detail?: string
  to?: string
}

/**
 * 세로 막대 한 계열. 범례 없이 제목이 계열을 설명한다.
 * highlight 를 주면 그 막대만 브랜드 색, 나머지는 회색으로 둬 비교 대상을 드러낸다.
 * 값은 막대가 적을 때만 모두 적고, 많으면 가장 큰 값과 강조 막대만 적는다. 나머지는 툴팁과 표에 있다.
 */
export function ColumnChart({ label, rows, highlight, table = true, axis = formatCompact }: { label: string; rows: ChartRow[]; highlight?: string; table?: boolean; axis?: (value: number) => string }) {
  const [active, setActive] = useState<number | null>(null)
  if (!rows.some(row => row.value > 0)) return <p className={styles.empty}>조건에 맞는 데이터가 없어요.</p>
  const top = niceMax(Math.max(...rows.map(row => row.value)))
  const peak = rows.reduce((best, row, index) => (row.value > rows[best].value ? index : best), 0)
  const dense = rows.length > 8
  const current = active === null ? null : rows[active]
  const grid = { gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` } as CSSProperties

  return (
    <div className={styles.chartCard}>
      <div className={styles.columnChart}>
        <div className={styles.yAxis} aria-hidden="true">
          {[1, 0.5, 0].map(step => <span key={step} style={{ top: `${(1 - step) * 100}%` }}>{axis(top * step)}</span>)}
        </div>
        <div className={styles.columnPlot} style={grid} role="list" aria-label={label} onPointerLeave={() => setActive(null)}>
          {[0, 50, 100].map(level => <span key={level} className={styles.gridRule} style={{ top: `${level}%` }} aria-hidden="true" />)}
          {rows.map((row, index) => {
            const muted = highlight !== undefined && highlight !== row.key
            const showValue = !dense || index === peak || row.key === highlight
            const content = <>
              {showValue && <span className={styles.columnValue} style={{ bottom: `${(row.value / top) * 100}%` }}>{row.valueText}</span>}
              <span className={`${styles.columnBar} ${muted ? styles.muted : ''} ${active === index ? styles.hot : ''}`} style={{ height: `${(row.value / top) * 100}%` }} />
            </>
            const props = {
              className: styles.columnHit,
              'aria-label': `${row.label} ${row.valueText}${row.detail ? `, ${row.detail}` : ''}`,
              onPointerEnter: () => setActive(index), onFocus: () => setActive(index), onBlur: () => setActive(null),
            }
            return <div key={row.key} role="listitem" className={styles.columnSlot}>
              {row.to ? <Link to={row.to} {...props}>{content}</Link> : <span tabIndex={0} {...props}>{content}</span>}
            </div>
          })}
          {current && (
            <span className={styles.tooltip} role="status"
              style={(active! + 0.5) / rows.length > 0.6 ? { right: `${100 - ((active! + 0.5) / rows.length) * 100}%` } : { left: `${((active! + 0.5) / rows.length) * 100}%` }}>
              <strong>{current.valueText}</strong> {current.label}{current.detail && <><br />{current.detail}</>}
            </span>
          )}
        </div>
        <div className={styles.columnLabels} style={grid} aria-hidden="true">
          {rows.map((row, index) => (
            <span key={row.key} className={dense && index % Math.ceil(rows.length / 8) !== 0 ? styles.hiddenLabel : undefined}>
              {row.label}{row.sub && <small>{row.sub}</small>}
            </span>
          ))}
        </div>
      </div>
      {table && <ChartTable label={label} rows={rows} />}
    </div>
  )
}

/**
 * 꺾은선 추이 한 계열. 점은 순서대로 같은 간격에 놓는다(방송 순서). 끝 값만 글자로 적고,
 * 나머지는 십자선 툴팁(포인터·좌우 방향키)과 표로 읽는다. 시청 유지 곡선과 같은 모양을 쓴다.
 */
export function LineChart({ label, points, axis = formatCompact, title, height = 200, table = true }: { label: string; points: ChartRow[]; axis?: (value: number) => string; title?: string; height?: number; table?: boolean }) {
  const [active, setActive] = useState<number | null>(null)
  if (points.length < 2 || !points.some(point => point.value > 0)) return <p className={styles.empty}>추이를 그릴 방송이 2개 이상 필요해요.</p>
  const top = niceMax(Math.max(...points.map(point => point.value)))
  const x = (index: number) => (index / (points.length - 1)) * 100
  const y = (value: number) => 100 - (value / top) * 100
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index)},${y(point.value)}`).join(' ')
  const last = points.length - 1
  const current = active === null ? null : points[active]
  const ticks = [...new Set([0, 0.25, 0.5, 0.75, 1].map(step => Math.round(last * step)))]

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    setActive(Math.max(0, Math.min(last, Math.round(((event.clientX - box.left) / box.width) * last))))
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setActive(index => Math.max(0, Math.min(last, (index ?? last) + (event.key === 'ArrowLeft' ? -1 : 1))))
  }

  return (
    <div className={styles.chartCard}>
      {title && <h3 className={styles.chartTitle}>{title}</h3>}
      <div className={styles.chart}>
        <div className={styles.yAxis} aria-hidden="true">
          {[1, 0.5, 0].map(step => <span key={step} style={{ top: `${(1 - step) * 100}%` }}>{axis(top * step)}</span>)}
        </div>
        <div className={styles.plot} style={{ height }} tabIndex={0} role="group" aria-label={`${label}. 좌우 방향키로 방송별 값을 확인해요.`}
          onPointerMove={onPointerMove} onPointerLeave={() => setActive(null)} onKeyDown={onKeyDown} onBlur={() => setActive(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 50, 100].map(level => <line key={level} className={styles.gridLine} x1="0" x2="100" y1={level} y2={level} />)}
            <path className={styles.area} d={`${line} L100,100 L0,100 Z`} />
            <path className={styles.line} d={line} />
          </svg>
          <span className={styles.dot} style={{ left: '100%', top: `${y(points[last].value)}%` }} aria-hidden="true" />
          {active === null && <span className={styles.endLabel} style={{ top: `${y(points[last].value)}%` }} aria-hidden="true">{points[last].valueText}</span>}
          {current && (
            <>
              <span className={styles.crosshair} style={{ left: `${x(active!)}%` }} />
              <span className={styles.dot} style={{ left: `${x(active!)}%`, top: `${y(current.value)}%` }} />
              <span className={styles.tooltip} role="status" style={x(active!) > 55 ? { right: `${100 - x(active!)}%` } : { left: `${x(active!)}%` }}>
                <strong>{current.valueText}</strong> {current.label}{current.detail && <><br />{current.detail}</>}
              </span>
            </>
          )}
        </div>
        <div className={styles.xAxis} aria-hidden="true">
          {ticks.map(index => <span key={index}>{points[index].label}</span>)}
        </div>
      </div>
      {table && <ChartTable label={label} rows={points} />}
    </div>
  )
}

function ChartTable({ label, rows }: { label: string; rows: ChartRow[] }) {
  const extra = rows.some(row => row.sub || row.detail)
  return (
    <details className={styles.tableToggle}>
      <summary>표로 보기</summary>
      <div className={styles.tableScroll}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>{label}</caption>
          <thead><tr><th scope="col">항목</th><th scope="col" className={styles.number}>값</th>{extra && <th scope="col">비고</th>}</tr></thead>
          <tbody>{rows.map(row => (
            <tr key={row.key}><th scope="row">{row.label}</th><td className={styles.number}>{row.valueText}</td>{extra && <td>{[row.sub, row.detail].filter(Boolean).join(' · ')}</td>}</tr>
          ))}</tbody>
        </table>
      </div>
    </details>
  )
}

/** 같은 단위의 두 값을 항목마다 나란히 놓은 가로 막대. 범례가 계열을 밝히고 막대 끝에 값을 적는다. */
export function PairBars({ label, series, rows, format }: { label: string; series: [string, string]; rows: { key: string; label: string; values: [number, number] }[]; format: (value: number) => string }) {
  const max = Math.max(0, ...rows.flatMap(row => row.values))
  if (max === 0) return <p className={styles.empty}>아직 거래가 없어요.</p>
  return (
    <div className={styles.chartCard}>
      <ul className={styles.legend} aria-hidden="true">
        {series.map((name, index) => <li key={name}><span className={`${styles.swatch} ${index ? styles.muted : ''}`} />{name}</li>)}
      </ul>
      <ul className={styles.pairs} aria-label={label}>
        {rows.map(row => (
          <li key={row.key} className={styles.pair} aria-label={`${row.label}: ${series[0]} ${format(row.values[0])}, ${series[1]} ${format(row.values[1])}`}>
            <span className={styles.pairName}>{row.label}</span>
            {row.values.map((value, index) => (
              <span key={index} className={styles.pairRow} aria-hidden="true">
                <span className={`${styles.pairBar} ${index ? styles.muted : ''}`} style={{ width: `${(value / max) * 100}%` }} />
                <span className={styles.pairValue}>{format(value)}</span>
              </span>
            ))}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** 지표 카드 안의 이번·직전 비교 막대. 숫자는 카드가 크게 보여 주므로 직전 값만 작게 적는다. */
export function CompareBars({ current, previous, format }: { current: number; previous: number; format: (value: number) => string }) {
  const max = Math.max(current, previous)
  const width = (value: number) => `${max > 0 ? (value / max) * 100 : 0}%`
  return (
    <dd className={styles.compare} aria-label={`이번 ${format(current)}, 직전 ${format(previous)}`}>
      <span className={styles.compareRow} aria-hidden="true"><span>이번</span><span className={styles.compareTrack}><span className={styles.compareFill} style={{ width: width(current) }} /></span></span>
      <span className={styles.compareRow} aria-hidden="true"><span>직전</span><span className={styles.compareTrack}><span className={`${styles.compareFill} ${styles.muted}`} style={{ width: width(previous) }} /></span><small>{format(previous)}</small></span>
    </dd>
  )
}
