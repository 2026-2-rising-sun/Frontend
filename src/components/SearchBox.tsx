import { useState, type FormEvent } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { SearchIcon } from './icons'
import { TRENDING_SEARCHES, loadRecent, pushRecent, saveRecent } from './recentSearches'
import styles from './SearchBox.module.css'

/** Figma "Search". 상품명 검색어를 홈의 ?q= 로 전달한다. 포커스하면 최근·급상승 검색어를 펼친다. */
export function SearchBox({ className }: { className?: string }) {
  const [params] = useSearchParams()
  const [value, setValue] = useState(params.get('q') ?? '')
  const [open, setOpen] = useState(false)
  const [recent, setRecent] = useState(loadRecent)
  const navigate = useNavigate()

  const update = (list: string[]) => { setRecent(list); saveRecent(list) }
  const search = (term: string) => {
    const q = term.trim()
    setOpen(false)
    if (q) update(pushRecent(recent, q))
    setValue(q)
    navigate(q ? `/?q=${encodeURIComponent(q)}` : '/')
  }
  const submit = (e: FormEvent) => { e.preventDefault(); search(value) }

  return (
    <form role="search" onSubmit={submit} className={[styles.root, className].filter(Boolean).join(' ')}
      onFocus={() => setOpen(true)} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
      onKeyDown={e => { if (e.key === 'Escape') setOpen(false) }}>
      <SearchIcon size={18} className={styles.icon} />
      <input
        type="search"
        className={styles.input}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onClick={() => setOpen(true)}
        placeholder="상품 검색"
        aria-label="상품 검색"
      />
      {open && <div className={styles.popover} role="region" aria-label="검색어 추천" onMouseDown={e => e.preventDefault()}>
        <section aria-labelledby="recent-searches">
          <div className={styles.popHead}>
            <h2 id="recent-searches" className={styles.popTitle}>최근 검색어</h2>
            {recent.length > 0 && <button type="button" className={styles.link} onClick={() => update([])}>전체 삭제</button>}
          </div>
          {recent.length ? <ul className={styles.list}>{recent.map(term => <li key={term} className={styles.item}>
            <button type="button" className={styles.term} onClick={() => search(term)}>{term}</button>
            <button type="button" className={styles.link} aria-label={`${term} 삭제`} onClick={() => update(recent.filter(item => item !== term))}>✕</button>
          </li>)}</ul> : <p className={styles.none}>최근 검색어가 없어요.</p>}
        </section>
        <section aria-labelledby="trending-searches">
          <h2 id="trending-searches" className={styles.popTitle}>급상승 검색어</h2>
          <ol className={styles.list}>{TRENDING_SEARCHES.map((term, i) => <li key={term} className={styles.item}>
            <button type="button" className={styles.term} onClick={() => search(term)}><span className={styles.num}>{i + 1}</span>{term}</button>
          </li>)}</ol>
        </section>
      </div>}
    </form>
  )
}
