import { useRef, useState } from 'react'
import { useApi } from '../../../app/apiContext'
import { Button } from '../../../components/ui'
import { reportInteraction } from '../interactions'
import { shareBroadcast, type ShareResult } from '../share'
import styles from './ShareButton.module.css'

/** 방송 공유. 공유 수는 버튼을 누른 횟수라서 공유 결과와 관계없이 먼저 기록한다. */
export function ShareButton({ liveId, title }: { liveId: string; title: string }) {
  const api = useApi()
  const [result, setResult] = useState<ShareResult | null>(null)
  const lock = useRef(false)
  const url = `${window.location.origin}/lives/${encodeURIComponent(liveId)}`
  async function share() {
    if (lock.current) return
    lock.current = true; setResult(null)
    reportInteraction(api, liveId, { type: 'SHARE' })
    try { setResult(await shareBroadcast({ title, url })) }
    finally { lock.current = false }
  }
  return (
    <div className={styles.root}>
      <Button variant="secondary" size="S" onClick={() => void share()}>공유하기</Button>
      <p role="status" className={styles.message}>
        {result === 'copied' ? '방송 링크를 복사했어요.' : result === 'failed' ? `링크를 복사하지 못했어요. 직접 복사해 주세요: ${url}` : ''}
      </p>
    </div>
  )
}
