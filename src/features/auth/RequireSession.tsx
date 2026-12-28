import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { Button, ResultState } from '../../components/ui'
import { useSession } from './useSession'
export function RequireSession({ children }: { children: ReactNode }) {
  const { auth } = useApi(); const session = useSession(); const location = useLocation()
  // 늦게 끝난 확인이 로그인 만료면 세션은 그대로 비어 있어 화면이 다시 그려지지 않는다. 확인 대기 여부를 따로 구독해 로그인 화면으로 보낸다.
  const unverified = useSyncExternalStore(auth.subscribe, auth.needsRestore, auth.needsRestore)
  const [checking, setChecking] = useState(false)
  if (session) return children
  if (unverified) return <ResultState type="error" title="로그인 상태를 확인하지 못했어요" message="서버 연결을 확인하고 다시 시도해 주세요."
    action={<Button disabled={checking} onClick={() => { setChecking(true); void auth.restore().catch(() => {}).finally(() => setChecking(false)) }}>{checking ? '확인 중…' : '다시 시도'}</Button>} />
  return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
}
