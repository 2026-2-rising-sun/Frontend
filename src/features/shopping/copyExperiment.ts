import type { CopyGroup, ExperimentsPort } from '../../domain/experiments'

/** 상품 카드 무료배송 문구 실험(Backend#474 R4, ADR 0482). 문구나 비율을 바꾸면 새 실험 키로 다시 시작한다. */
export const FREE_SHIPPING_EXPERIMENT = {
  experimentKey: 'benefit-label-v1',
  copyId: 'free-shipping',
} as const
export const FREE_SHIPPING_COPY: Record<CopyGroup, string> = { A: '무료배송', B: '배송비 0원' }

/** 그룹을 모르면(불러오는 중, 실패) 지금 문구(A)를 보인다. */
export const freeShippingLabel = (group: CopyGroup | undefined) => FREE_SHIPPING_COPY[group ?? 'A']

/**
 * 사람(회원 또는 방문자)마다 배정을 한 번만 묻고 앱이 떠 있는 동안 기억한다.
 * 실패도 모름(undefined)으로 기억해 같은 사람으로는 다시 묻지 않는다. peek 은 이미 받은 값을 바로 준다.
 */
export function createAssignmentCache(experiments: ExperimentsPort, experimentKey: string) {
  const pending = new Map<string, Promise<CopyGroup | undefined>>()
  const settled = new Map<string, CopyGroup | undefined>()
  return {
    peek: (person: string) => settled.get(person),
    get(person: string, visitorId: () => string): Promise<CopyGroup | undefined> {
      let group = pending.get(person)
      if (!group) {
        group = Promise.resolve()
          .then(() => experiments.assignment(experimentKey, visitorId()))
          .catch(() => undefined)
          .then((value) => {
            settled.set(person, value)
            return value
          })
        pending.set(person, group)
      }
      return group
    },
  }
}
