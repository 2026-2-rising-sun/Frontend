import { ApiError } from '../../domain/errors'
import { isCopyGroup, type ExperimentsPort } from '../../domain/experiments'
import type { HttpClient } from './client'

/** 로그인했으면 토큰이 붙어 회원 ID로 배정된다(이때 visitorId 는 서버가 무시한다). 모르는 그룹은 실패로 본다. */
export function createExperiments(request: HttpClient): ExperimentsPort {
  return {
    async assignment(experimentKey, visitorId) {
      const dto = await request<{ experimentKey?: string; group?: unknown } | undefined>(
        `/catalog/v1/experiments/${encodeURIComponent(experimentKey)}/assignment`,
        { query: { visitorId } },
      )
      if (!isCopyGroup(dto?.group)) throw new ApiError('UNKNOWN', '실험 그룹을 확인하지 못했어요.')
      return dto.group
    },
  }
}
