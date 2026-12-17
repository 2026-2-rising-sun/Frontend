import { Select } from '../../components/ui'
import type { MemberCoupon } from '../../domain/coupons'
import { formatPrice } from '../../lib/format'
import styles from './coupons.module.css'

/** 품목 하나에 쓸 쿠폰을 고른다. coupons 는 이 품목에 쓸 수 있는 내 쿠폰이고, 못 읽었으면 undefined 다. */
export function CouponPicker({ name, value, coupons, disabled, onChange }: {
  name: string
  value: string | null
  coupons: MemberCoupon[] | undefined
  disabled?: boolean
  onChange: (memberCouponId: string | null) => void
}) {
  const options = (coupons ?? []).map(coupon => ({ value: coupon.id, label: `${coupon.name} · ${formatPrice(coupon.fixedDiscount)} 할인` }))
  // 내 쿠폰을 못 읽어도 이미 쓴 쿠폰은 보이고 뺄 수 있어야 한다.
  if (value && !options.some(option => option.value === value)) options.push({ value, label: '적용한 쿠폰' })
  if (coupons && !options.length) return <p className={styles.muted}>사용 가능한 쿠폰 없음</p>
  return <Select
    aria-label={`${name} 쿠폰`}
    value={value ?? ''}
    disabled={disabled || !options.length}
    onChange={id => onChange(id || null)}
    options={[{ value: '', label: '쿠폰 사용 안 함' }, ...options]}
  />
}
