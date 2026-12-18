import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { ProductSort } from '../../../domain/types'
import { Chip } from '../../../components/ui/Chip'
import { Input } from '../../../components/ui/Input'
import { PRICE_RANGES, SORT_OPTIONS, type ProductFilter } from '../productFilter'
import styles from './ProductListToolbar.module.css'

const CloseIcon = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>

/** 상품 목록 위 정렬 버튼. 누르면 정렬 창이 열린다. 제목 줄 오른쪽에 둔다. */
export function SortButton({ sort, onChange }: { sort: ProductSort; onChange: (sort: ProductSort) => void }) {
  const [open, setOpen] = useState(false)
  const label = SORT_OPTIONS.find(option => option.value === sort)?.label
  return <>
    <button type="button" className={styles.sortButton} aria-haspopup="dialog" aria-label={`정렬: ${label}`} onClick={() => setOpen(true)}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4" /></svg>
      {label}
    </button>
    {open && <SortDialog sort={sort} onClose={() => setOpen(false)} onChange={value => { onChange(value); setOpen(false) }} />}
  </>
}

/** 화면에 붙자마자 모달로 여는 dialog. 정리 단계에서 close() 를 부르지 않는다(다시 연 창까지 닫히는 것을 막기 위해). */
function useModal() {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { const node = ref.current; if (node && !node.open) node.showModal() }, [])
  return ref
}

function SortDialog({ sort, onChange, onClose }: { sort: ProductSort; onChange: (sort: ProductSort) => void; onClose: () => void }) {
  const dialog = useModal()
  return <dialog ref={dialog} className={styles.sortDialog} aria-labelledby="sort-title" onClose={onClose} onClick={event => { if (event.target === dialog.current) onClose() }}>
    <div className={styles.dialogHead}>
      <h2 id="sort-title" className={styles.dialogTitle}>상품 정렬</h2>
      <button type="button" className={styles.iconButton} aria-label="닫기" onClick={onClose}><CloseIcon /></button>
    </div>
    <fieldset className={styles.radios}>
      <legend className="sr-only">정렬 기준</legend>
      {SORT_OPTIONS.map(option => <label key={option.value} className={styles.radio}>
        <input type="radio" name="sort" value={option.value} checked={option.value === sort} onChange={() => onChange(option.value)} />
        <span className={styles.radioText}>
          <span>{option.label}</span>
          {option.description && <span className={styles.radioHint}>{option.description}</span>}
        </span>
      </label>)}
    </fieldset>
  </dialog>
}

type Change = (filter: ProductFilter) => void

/** 브랜드·혜택·가격·결과 내 재검색을 한 표로 보여 준다. 칩을 누르면 바로 적용된다. */
export function FilterTable({ filter, brands, onChange }: { filter: ProductFilter; brands: string[]; onChange: Change }) {
  const hasPrice = filter.minPrice !== undefined || filter.maxPrice !== undefined
  // 초기화를 누르면 아직 적용하지 않은 입력칸도 비우려고 폼 key 에 붙인다.
  const [resetCount, setResetCount] = useState(0)
  return <div className={styles.table} role="group" aria-label="상품 필터">
    <div className={styles.row}>
      <div className={styles.rowHead}>브랜드</div>
      <div className={styles.rowBody}>
        <Chip selected={!filter.brand} onClick={() => onChange({ ...filter, brand: undefined })}>전체</Chip>
        {brands.map(brand => <Chip key={brand} selected={filter.brand === brand} onClick={() => onChange({ ...filter, brand })}>{brand}</Chip>)}
      </div>
    </div>
    <div className={styles.row}>
      <div className={styles.rowHead}>혜택</div>
      <div className={styles.rowBody}>
        <Chip selected={filter.onSale} onClick={() => onChange({ ...filter, onSale: !filter.onSale })}>세일</Chip>
        <Chip selected={filter.today} onClick={() => onChange({ ...filter, today: !filter.today })}>오늘출발</Chip>
      </div>
    </div>
    <div className={styles.row}>
      <div className={styles.rowHead}>가격</div>
      <div className={styles.rowBody}>
        <Chip selected={!hasPrice} onClick={() => onChange({ ...filter, minPrice: undefined, maxPrice: undefined })}>전체</Chip>
        {PRICE_RANGES.map(range => <Chip key={range.label} selected={range.min === filter.minPrice && range.max === filter.maxPrice} onClick={() => onChange({ ...filter, minPrice: range.min, maxPrice: range.max })}>{range.label}</Chip>)}
        {/* 입력 중인 값은 이 폼만 갖고, 주소의 가격이 바뀌면 폼만 새로 만든다. 표 전체를 다시 만들면 포커스를 잃는다. */}
        <CustomPrice key={`${resetCount}:${filter.minPrice ?? ''}-${filter.maxPrice ?? ''}`} filter={filter} onChange={onChange} />
      </div>
    </div>
    <div className={styles.row}>
      <div className={styles.rowHead}>결과 내 재검색</div>
      <div className={styles.rowBody}>
        <KeywordForm key={`${resetCount}:${filter.keyword ?? ''}`} filter={filter} onChange={onChange} />
      </div>
    </div>
    <div className={styles.footer}>
      <button type="button" className={styles.resetAll} onClick={() => { setResetCount(count => count + 1); onChange({ sort: filter.sort }) }}>초기화</button>
    </div>
  </div>
}

function CustomPrice({ filter, onChange }: { filter: ProductFilter; onChange: Change }) {
  const custom = !PRICE_RANGES.some(range => range.min === filter.minPrice && range.max === filter.maxPrice)
  const [min, setMin] = useState(custom && filter.minPrice !== undefined ? String(filter.minPrice) : '')
  const [max, setMax] = useState(custom && filter.maxPrice !== undefined ? String(filter.maxPrice) : '')
  const [error, setError] = useState<string | null>(null)
  const apply = (event: FormEvent) => {
    event.preventDefault()
    const low = min.trim() === '' ? undefined : Number(min.replaceAll(',', '')), high = max.trim() === '' ? undefined : Number(max.replaceAll(',', ''))
    if ([low, high].some(n => n !== undefined && (!Number.isInteger(n) || n < 0))) { setError('가격은 0 이상 숫자로 입력해 주세요.'); return }
    if (low !== undefined && high !== undefined && low > high) { setError('최소 가격이 최대 가격보다 클 수 없어요.'); return }
    setError(null)
    onChange({ ...filter, minPrice: low, maxPrice: high })
  }
  return <>
    <form className={styles.custom} onSubmit={apply}>
      <Input compact label="최소 가격(원)" inputMode="numeric" placeholder="최소" value={min} onChange={event => setMin(event.target.value)} />
      <span aria-hidden="true">~</span>
      <Input compact label="최대 가격(원)" inputMode="numeric" placeholder="최대" value={max} onChange={event => setMax(event.target.value)} />
      <button type="submit" className={styles.apply}>적용</button>
    </form>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </>
}

function KeywordForm({ filter, onChange }: { filter: ProductFilter; onChange: Change }) {
  const [keyword, setKeyword] = useState(filter.keyword ?? '')
  return <form className={styles.custom} onSubmit={event => { event.preventDefault(); onChange({ ...filter, keyword: keyword.trim() || undefined }) }}>
    <Input compact label="결과 내 재검색" placeholder="상품명을 입력하세요" value={keyword} onChange={event => setKeyword(event.target.value)} />
    <button type="submit" className={styles.apply}>검색</button>
  </form>
}
