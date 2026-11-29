import type { Api, InteractionInput } from '../../domain/ports'
import type { LiveStatus } from '../../domain/types'
import { browserViewerId } from '../../lib/viewerId'

/** 상호작용을 기다리지 않고 보낸다. 어떤 실패도 화면·이동에 영향을 주지 않는다. */
export function reportInteraction(api: Api, liveId: string, input: Omit<InteractionInput, 'viewerId'>): void {
  try { void Promise.resolve(api.lives.trackInteraction(liveId, { ...input, viewerId: browserViewerId() })).catch(() => undefined) }
  catch { /* 지표 수집 실패는 무시한다 */ }
}

/**
 * LIVE 상태의 시청 화면에 들어온 것을 화면 마운트·방송마다 한 번만 보낸다.
 * reported 는 이 화면이 마지막으로 보낸 방송 ID 다. 이전 방송의 늦은 데이터는 ID 가 달라 무시한다.
 */
export function reportEnterOnce(api: Api, liveId: string, live: { id: string; status: LiveStatus } | undefined, reported: { current: string | null }): void {
  if (live?.id !== liveId || live.status !== 'LIVE' || reported.current === liveId) return
  reported.current = liveId
  reportInteraction(api, liveId, { type: 'BROADCAST_ENTER' })
}

/** 요소가 절반 이상 보일 때 한 번만 알린다. IntersectionObserver 가 없으면 바로 알린다. 반환값은 정리 함수. */
export function onceVisible(element: Element | null, callback: () => void, observerFactory: typeof IntersectionObserver | undefined = globalThis.IntersectionObserver): () => void {
  if (!element) return () => undefined
  if (!observerFactory) { callback(); return () => undefined }
  const observer = new observerFactory(entries => {
    if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.5)) { observer.disconnect(); callback() }
  }, { threshold: 0.5 })
  observer.observe(element)
  return () => observer.disconnect()
}

const DISMISSED_KEY = (liveId: string) => `shoppinglive:dismissed-promotions:${liveId}`

/** 이 탭에서 닫은 프로모션 ID 목록. 저장소를 못 쓰면 빈 목록. */
export function loadDismissedPromotions(liveId: string, storage: Pick<Storage, 'getItem'> | undefined = safeSession()): string[] {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(DISMISSED_KEY(liveId)) ?? '[]')
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []
  } catch { return [] }
}

/** 닫은 프로모션을 sessionStorage 에 남긴다. 실패해도 호출자는 메모리 상태로 숨긴다. */
export function saveDismissedPromotions(liveId: string, ids: string[], storage: Pick<Storage, 'setItem'> | undefined = safeSession()): void {
  try { storage?.setItem(DISMISSED_KEY(liveId), JSON.stringify(ids)) } catch { /* 메모리 상태만 사용한다 */ }
}

function safeSession(): Storage | undefined {
  try { return globalThis.sessionStorage } catch { return undefined }
}
