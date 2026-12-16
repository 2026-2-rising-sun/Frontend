import { useEffect, useState } from 'react'
import { trackCopyClick, trackCopyImpression, visitorId } from '../../analytics'
import { useApi } from '../../app/apiContext'
import type { CopyGroup, ExperimentsPort } from '../../domain/experiments'
import { useSession } from '../auth/useSession'
import {
  FREE_SHIPPING_EXPERIMENT,
  createAssignmentCache,
  freeShippingLabel,
} from './copyExperiment'

const VISIBLE_RATIO = 0.5
const VISIBLE_MS = 1000
const { experimentKey, copyId } = FREE_SHIPPING_EXPERIMENT
const caches = new WeakMap<ExperimentsPort, ReturnType<typeof createAssignmentCache>>()

/** 앱 전체가 같은 그룹을 쓴다. 로그인 상태가 바뀌면 배정 기준(회원 ID, 방문자 ID)이 바뀌므로 다시 묻는다. 모르면 undefined. */
function useFreeShippingGroup(): CopyGroup | undefined {
  const { experiments } = useApi()
  const session = useSession()
  let cache = caches.get(experiments)
  if (!cache) {
    cache = createAssignmentCache(experiments, experimentKey)
    caches.set(experiments, cache)
  }
  const person = session ? `member:${session.memberId}` : 'visitor'
  const [result, setResult] = useState<{ person: string; group: CopyGroup | undefined }>()
  useEffect(() => {
    let alive = true
    void cache.get(person, visitorId).then((group) => {
      if (alive) setResult({ person, group })
    })
    return () => {
      alive = false
    }
  }, [cache, person])
  return result?.person === person ? result.group : cache.peek(person)
}

/**
 * 상품 카드 무료배송 칩의 문구와 기록. shown 은 이 카드가 무료배송 칩을 그리는지다.
 * observe 는 ref 로, onClick 은 그대로 상품 상세로 가는 카드 링크에 건다. 카드 절반 이상이 1초 넘게 보이면 노출을, 누르면 클릭을 기록한다.
 * 그룹을 모르면(불러오는 중, 실패) A 문구를 보이고 아무것도 기록하지 않는다. 한 방문 안의 중복 노출은 trackCopyImpression 이 거른다.
 */
export function useFreeShippingCopy(productId: string, shown: boolean) {
  const group = useFreeShippingGroup()
  const [element, setElement] = useState<Element | null>(null)
  const tracked = shown ? group : undefined
  useEffect(() => {
    if (!tracked || !element || typeof IntersectionObserver === 'undefined') return
    let timer: ReturnType<typeof setTimeout> | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        clearTimeout(timer)
        if (entry.isIntersecting && entry.intersectionRatio >= VISIBLE_RATIO)
          timer = setTimeout(
            () => trackCopyImpression(experimentKey, tracked, copyId, productId),
            VISIBLE_MS,
          )
      },
      { threshold: VISIBLE_RATIO },
    )
    observer.observe(element)
    return () => {
      clearTimeout(timer)
      observer.disconnect()
    }
  }, [element, tracked, productId])
  return {
    label: freeShippingLabel(group),
    observe: setElement,
    onClick: tracked ? () => trackCopyClick(experimentKey, tracked, copyId, productId) : undefined,
  }
}
