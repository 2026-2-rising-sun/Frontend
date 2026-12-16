import styles from './OrderNumber.module.css'

/** 주문번호는 고객센터 문의 때만 필요해 작은 글씨로만 보여 준다(복사 버튼 없음). */
export function OrderNumber({ value }: { value: string }) {
  return (
    <div className={styles.root}>
      <span className={styles.label}>주문번호</span>
      <span className={styles.value}>{value}</span>
    </div>
  )
}
