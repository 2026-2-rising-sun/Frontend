/** 문구 A/B 그룹(ADR 0482). A 는 지금 문구, B 는 바꾼 문구다. */
export type CopyGroup = 'A' | 'B'
export const isCopyGroup = (value: unknown): value is CopyGroup => value === 'A' || value === 'B'

export interface ExperimentsPort {
  /** 이 사람이 볼 그룹. 로그인했으면 회원 ID로, 아니면 visitorId 로 서버가 정한다. 같은 사람은 늘 같은 그룹이다 */
  assignment(experimentKey: string, visitorId: string): Promise<CopyGroup>
}
