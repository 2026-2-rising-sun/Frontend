import { useId, type SelectHTMLAttributes } from 'react'
import { ChevronDownIcon } from '../icons'
import styles from './Select.module.css'

type SelectProps<T extends string> = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange' | 'value' | 'id'> & {
  value: T
  options: readonly { value: T; label: string; disabled?: boolean }[]
  onChange: (value: T) => void
} & ({ label: string } | { label?: undefined; 'aria-label': string }) // 보이는 이름이 없으면 aria-label 로 이름을 준다.

/** Figma "Select". 접근성을 위해 네이티브 select 를 스타일링해서 사용한다. */
export function Select<T extends string>({ value, options, onChange, className, label, ...rest }: SelectProps<T>) {
  const id = useId()
  const field = (
    <div className={[styles.root, className].filter(Boolean).join(' ')}>
      <select id={id} className={styles.select} value={value} onChange={(e) => onChange(e.target.value as T)} {...rest}>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <ChevronDownIcon size={18} className={styles.icon} />
    </div>
  )
  return label ? <div className={styles.labeled}><label htmlFor={id} className={styles.label}>{label}</label>{field}</div> : field
}
