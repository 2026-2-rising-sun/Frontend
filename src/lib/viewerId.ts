const KEY = 'shoppinglive:viewer-id'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
let fallbackId: string | undefined

/** 브라우저 식별자. 시청자 수 heartbeat 와 방송 상호작용 기록이 같은 값을 쓴다. */
export function browserViewerId(): string {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved && UUID.test(saved)) return saved
    const id = crypto.randomUUID()
    localStorage.setItem(KEY, id)
    return id
  } catch { return fallbackId ??= crypto.randomUUID() }
}
