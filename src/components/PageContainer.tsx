import type { ReactNode } from 'react'
import styles from './PageContainer.module.css'

interface PageContainerProps {
  children: ReactNode
  /** 로그인처럼 입력 하나만 있는 화면의 좁은 폭 */
  narrow?: boolean
  className?: string
}

/** 반응형 콘텐츠 폭. 모바일 16px → 태블릿 24px → 데스크톱 최대 1200px 로 정렬. */
export function PageContainer({ children, narrow, className }: PageContainerProps) {
  return <div className={[styles.container, narrow && styles.narrow, className].filter(Boolean).join(' ')}>{children}</div>
}
