const KEY = 'recentSearches'
const MAX = 10

/** 급상승 검색어(고정). 실제 집계 API 가 생기면 교체한다. */
export const TRENDING_SEARCHES = ['수분 크림', '니트', '텀블러', '립 틴트', '무드등', '후드', '캔들', '곰인형', '선크림', '헤드폰']

/** 새 검색어를 맨 앞에 두고 중복을 없애 최대 10개만 남긴다. */
export const pushRecent = (list: string[], term: string): string[] => [term, ...list.filter(item => item !== term)].slice(0, MAX)

export function loadRecent(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string').slice(0, MAX) : []
  } catch { return [] }
}

export function saveRecent(list: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list)) } catch { /* 저장소를 못 써도 검색은 된다 */ }
}
