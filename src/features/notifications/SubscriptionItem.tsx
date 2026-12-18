import { liveEnabled } from '../../app/liveEnabled'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { Button } from '../../components/ui'
import type { AlertKind, AlertSubscription } from '../../domain/notifications'
import { optionText } from '../../domain/orders'
import { useAsync } from '../../hooks/useAsync'
import { formatFullDateTime } from '../../lib/format'
import styles from './notifications.module.css'

export function SubscriptionItem({ kind, item, busy, onRemove }: { kind: AlertKind; item: AlertSubscription; busy: boolean; onRemove: () => void }) {
  const api = useApi()
  const broadcastDisabled = kind === 'broadcast' && !liveEnabled
  const target = useAsync(async () => {
    if (broadcastDisabled) return null
    if (kind === 'broadcast') return (await api.lives.get(item.targetId)).title
    if (!item.productId) return null
    const product = await api.products.get(item.productId)
    const options = product.skus?.find(sku => sku.skuId === item.targetId)?.options ?? []
    return options.length ? `${product.name} · ${optionText(options)}` : product.name
  }, [api, kind, item.targetId, item.productId, broadcastDisabled])
  const label = kind === 'broadcast' ? '방송' : '상품'
  const unavailable = target.error?.code === 'NOT_FOUND' || target.error?.code === 'FORBIDDEN'
  const name = target.error ? undefined : target.data
  const title = name || `${label} #${item.targetId}`
  const path = kind === 'broadcast' ? `/lives/${encodeURIComponent(item.targetId)}` : item.productId && `/products/${encodeURIComponent(item.productId)}`
  const linked = !broadcastDisabled && !unavailable && !!path
  return <li className={styles.subscription}>
    <div className={styles.item}>
      <p className={styles.title}>{linked ? <Link to={path}>{title}</Link> : title}</p>
      {target.error && <p className={styles.meta}>{unavailable ? '지금은 볼 수 없어요.' : <>이름을 불러오지 못했어요. <button type="button" className={styles.retry} disabled={busy || target.loading} onClick={target.reload}>다시 시도</button></>}</p>}
      <time className={styles.meta} dateTime={item.createdAt}>{formatFullDateTime(item.createdAt)} 신청</time>
    </div>
    <Button size="S" variant="secondary" disabled={busy} onClick={onRemove}>알림 해제</Button>
  </li>
}
