import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { RetentionPoint } from '../../domain/analytics'
import { formatCount, formatRatio, niceMax } from './metrics'
import styles from './analytics.module.css'

/**
 * 시청 유지 곡선. 단일 계열이라 범례 없이 제목이 계열을 설명한다.
 * SVG 는 늘려서 그리고 글자·표식은 HTML 로 올려 모바일에서도 크기가 유지된다.
 */
export function RetentionChart({ points }: { points: RetentionPoint[] }) {
  const [active, setActive] = useState<number | null>(null)
  if (!points.some(point => point.viewers > 0)) return <p className={styles.empty}>아직 시청 기록이 없어요.</p>
  const lastMinute = Math.max(1, points[points.length - 1].minute)
  const top = niceMax(Math.max(...points.map(point => point.viewers)))
  const x = (minute: number) => (minute / lastMinute) * 100
  const y = (viewers: number) => 100 - (viewers / top) * 100
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(point.minute)},${y(point.viewers)}`).join(' ')
  const start = points[0].viewers
  const current = active === null ? null : points[active]

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect()
    const minute = ((event.clientX - box.left) / box.width) * lastMinute
    setActive(points.reduce((best, point, index) => (Math.abs(point.minute - minute) < Math.abs(points[best].minute - minute) ? index : best), 0))
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    setActive(index => Math.max(0, Math.min(points.length - 1, (index ?? 0) + (event.key === 'ArrowLeft' ? -1 : 1))))
  }

  return (
    <div className={styles.chartCard}>
      <div className={styles.chart}>
        <div className={styles.yAxis} aria-hidden="true">
          {[1, 0.5, 0].map(step => <span key={step} style={{ top: `${(1 - step) * 100}%` }}>{formatCount(top * step)}</span>)}
        </div>
        <div className={styles.plot} tabIndex={0} role="group" aria-label="시청 유지 곡선. 좌우 방향키로 분 단위 값을 확인해요."
          onPointerMove={onPointerMove} onPointerLeave={() => setActive(null)} onKeyDown={onKeyDown} onBlur={() => setActive(null)}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {[0, 50, 100].map(level => <line key={level} className={styles.gridLine} x1="0" x2="100" y1={level} y2={level} />)}
            <path className={styles.area} d={`${line} L${x(points[points.length - 1].minute)},100 L${x(points[0].minute)},100 Z`} />
            <path className={styles.line} d={line} />
          </svg>
          {current && (
            <>
              <span className={styles.crosshair} style={{ left: `${x(current.minute)}%` }} />
              <span className={styles.dot} style={{ left: `${x(current.minute)}%`, top: `${y(current.viewers)}%` }} />
              <span className={styles.tooltip} role="status" style={x(current.minute) > 55 ? { right: `${100 - x(current.minute)}%` } : { left: `${x(current.minute)}%` }}>
                <strong>{formatCount(current.viewers)}</strong> {current.minute}분 · {formatRatio(current.viewers, start)}
              </span>
            </>
          )}
        </div>
        <div className={styles.xAxis} aria-hidden="true">
          {[0, 0.25, 0.5, 0.75, 1].map(step => <span key={step}>{Math.round(lastMinute * step)}분</span>)}
        </div>
      </div>
      <details className={styles.tableToggle}>
        <summary>표로 보기</summary>
        <div className={`${styles.tableScroll} ${styles.retentionTable}`}>
          <table className={styles.table}>
            <thead><tr><th scope="col">시청 시간</th><th scope="col">시청 수</th><th scope="col">입장 대비</th></tr></thead>
            <tbody>{points.map(point => <tr key={point.minute}><td>{point.minute}분 초과</td><td>{formatCount(point.viewers)}</td><td>{formatRatio(point.viewers, start)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
