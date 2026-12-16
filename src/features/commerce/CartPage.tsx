import { useRef, useState } from 'react'
import { useApi } from '../../app/apiContext'
import { PageContainer } from '../../components/PageContainer'
import { AsyncView } from '../../components/AsyncView'
import {
  Alert,
  Button,
  ButtonLink,
  Checkbox,
  QuantityStepper,
  ResultState,
  Skeleton,
  Thumbnail,
} from '../../components/ui'
import { useAsync } from '../../hooks/useAsync'
import type { Api, CartItem } from '../../domain/ports'
import type { Product } from '../../domain/types'
import { formatPrice } from '../../lib/format'
import styles from './CartPage.module.css'
import { ActivePaymentGroup } from './ActivePaymentGroup'

type CartEntry = { item: CartItem; product?: Product }
async function readCart(api: Api): Promise<CartEntry[]> {
  const items = await api.cart.list()
  return Promise.all(
    items.map(async (item) => {
      if (item.unitPrice !== undefined) return { item }
      try {
        return { item, product: await api.products.get(item.productId) }
      } catch {
        return { item }
      }
    }),
  )
}

export function CartPage() {
  const api = useApi()
  const data = useAsync(() => readCart(api), [api])
  return (
    <PageContainer narrow>
      <h1 className="t-h1">장바구니</h1>
      <p>선택한 상품을 한 번에 결제할 수 있어요.</p>
      <ActivePaymentGroup />
      <AsyncView state={data} skeleton={<Skeleton height={200} />}>
        {(entries) => <CartContents key={data.updatedAt?.getTime()} initial={entries} />}
      </AsyncView>
    </PageContainer>
  )
}

function CartContents({ initial }: { initial: CartEntry[] }) {
  const api = useApi()
  const [entries, setEntries] = useState(initial)
  const [selected, setSelected] = useState<string[]>(initial.map((e) => e.item.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)

  async function change(id?: string, quantity?: number) {
    if (inFlight.current) return
    if (
      quantity !== undefined &&
      (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 2147483647)
    )
      return
    inFlight.current = true
    setBusy(true)
    setError('')
    let mutationError = ''
    try {
      if (id !== undefined) {
        try {
          if (quantity === undefined) await api.cart.remove(id)
          else await api.cart.update(id, quantity)
        } catch (e) {
          mutationError = e instanceof Error ? e.message : '처리하지 못했어요.'
        }
      }
      // 실패한 변경도 서버에 반영되었을 수 있으므로, 쓰기를 재시도하지 않고 전체를 조회한다.
      const refreshed = await readCart(api)
      setEntries(refreshed)
      setSelected((current) => current.filter((id) => refreshed.some((e) => e.item.id === id)))
      setError(mutationError)
    } catch (e) {
      setError(
        [mutationError, e instanceof Error ? e.message : '장바구니를 확인하지 못했어요.']
          .filter(Boolean)
          .join(' '),
      )
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const selectedEntries = entries.filter((e) => selected.includes(e.item.id))
  const total = selectedEntries.reduce(
    (sum, { item, product }) => sum + (item.unitPrice ?? product?.price ?? 0) * item.quantity,
    0,
  )
  const pricesKnown =
    selectedEntries.every(({ item, product }) =>
      Number.isSafeInteger(item.unitPrice ?? product?.price),
    ) && Number.isSafeInteger(total)
  const purchasable = selectedEntries.every(({ item }) => item.purchasable !== false)
  return (
    <>
      {error && (
        <Alert type="danger" title="장바구니를 다시 확인해 주세요">
          {error}
          <Button
            variant="secondary"
            onClick={() => {
              void change()
            }}
            disabled={busy}
          >
            다시 조회
          </Button>
        </Alert>
      )}
      {!entries.length ? (
        <ResultState type="empty" title="장바구니가 비어 있어요" />
      ) : (
        <>
          <Checkbox
            label="전체 선택"
            checked={selected.length === entries.length}
            disabled={busy}
            onChange={(e) =>
              setSelected(e.target.checked ? entries.map((entry) => entry.item.id) : [])
            }
          />
          {entries.map(({ item, product }) => (
            <CartRow
              key={item.id}
              item={item}
              product={product}
              busy={busy}
              selected={selected.includes(item.id)}
              onSelect={(checked) =>
                setSelected((current) =>
                  checked ? [...current, item.id] : current.filter((id) => id !== item.id),
                )
              }
              change={change}
            />
          ))}
          <section className={styles.total} aria-label="장바구니 합계" aria-live="polite">
            <span>선택 상품 {selectedEntries.length}개 합계</span>
            <strong>{pricesKnown ? formatPrice(total) : '가격 확인 필요'}</strong>
            <small>최종 결제 금액은 주문서에서 확인해 주세요.</small>
          </section>
          <ButtonLink
            to={`/checkout/cart?itemIds=${encodeURIComponent([...selected].sort().join(','))}`}
            aria-disabled={busy || !!error || !selected.length || !pricesKnown || !purchasable}
            onClick={(e) => {
              if (busy || error || !selected.length || !pricesKnown || !purchasable)
                e.preventDefault()
            }}
          >
            선택 상품 주문
          </ButtonLink>
        </>
      )}
    </>
  )
}

function CartRow({
  item,
  product,
  busy,
  selected,
  onSelect,
  change,
}: {
  item: CartItem
  product?: Product
  busy: boolean
  selected: boolean
  onSelect: (checked: boolean) => void
  change: (id?: string, quantity?: number) => Promise<void>
}) {
  const name = item.productName ?? product?.name ?? '조회할 수 없는 상품'
  const price = item.unitPrice === undefined ? product?.price : item.unitPrice
  const image = item.mainImageUrl === undefined ? product?.imageUrl : item.mainImageUrl
  const stock = item.available === undefined ? product?.stock : item.available
  const amount = price === undefined || price === null ? undefined : price * item.quantity
  const hasDetails = item.unitPrice !== undefined || product !== undefined
  return (
    <section className={styles.card}>
      <Checkbox
        label={`${name} 선택`}
        checked={selected}
        disabled={busy}
        onChange={(e) => onSelect(e.target.checked)}
      />
      {hasDetails ? (
        <div className={styles.summary}>
          <Thumbnail src={image ?? null} alt={name} />
          <div className={styles.details}>
            <h2 className="t-h4">{name}</h2>
            <p>
              {price === undefined || price === null
                ? '가격 확인 필요'
                : `개당 ${formatPrice(price)}`}
            </p>
            <p aria-label="상품 금액" aria-live="polite">
              <strong>
                {amount !== undefined && Number.isSafeInteger(amount)
                  ? formatPrice(amount)
                  : '가격 확인 필요'}
              </strong>
            </p>
          </div>
        </div>
      ) : (
        <p>현재 구매할 수 없는 상품이에요.</p>
      )}
      {item.purchasable === false && <p>현재 구매할 수 없는 상품이에요.</p>}
      <div className={styles.actions}>
        <QuantityStepper
          value={item.quantity}
          min={1}
          max={Math.min(Math.max(stock ?? 1, 1), 2147483647)}
          onChange={(quantity) => {
            void change(item.id, quantity)
          }}
          disabled={busy || !hasDetails}
        />
        <Button
          variant="secondary"
          onClick={() => {
            void change(item.id)
          }}
          disabled={busy}
        >
          삭제
        </Button>
      </div>
    </section>
  )
}
