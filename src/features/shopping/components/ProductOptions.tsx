import { Select } from '../../../components/ui'
import { formatPrice } from '../../../lib/format'
import type { OptionGroup } from '../productOptions'
import styles from './ProductOptions.module.css'

/** 옵션 값 이름. 추가 금액이 있으면 함께 적는다. 예: "2개 세트 (+35,000원)" */
function optionLabel({ value, extraPrice }: OptionGroup['values'][number]) {
  return extraPrice ? `${value} (${extraPrice > 0 ? '+' : '-'}${formatPrice(Math.abs(extraPrice))})` : value
}

/** 상품 상세의 옵션 선택. 종류(색상, 사이즈 등)마다 하나씩 고른다. chosen 은 종류별로 고른 값이다. */
export function ProductOptions({ groups, chosen, onChange, disabled }: { groups: OptionGroup[]; chosen: Record<string, string>; onChange: (chosen: Record<string, string>) => void; disabled?: boolean }) {
  return <fieldset className={styles.options} disabled={disabled}>
    <legend className={styles.legend}>옵션 선택</legend>
    {groups.map(group => <label key={group.type} className={styles.field}>
      <span className={styles.name}>{group.name}</span>
      <Select aria-label={group.name} className={styles.select} value={chosen[group.type] ?? ''}
        options={[{ value: '', label: `${group.name} 선택`, disabled: true }, ...group.values.map(value => ({ value: value.value, label: optionLabel(value) }))]}
        onChange={value => onChange({ ...chosen, [group.type]: value })} />
    </label>)}
  </fieldset>
}
