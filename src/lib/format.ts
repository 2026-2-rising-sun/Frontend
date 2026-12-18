const KST = 'Asia/Seoul'

export const formatPrice = (value: number) => `${value.toLocaleString('ko-KR')}원`

const shortFormatter = new Intl.DateTimeFormat('ko-KR', {
  timeZone: KST,
  month: 'long',
  day: 'numeric',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const fullFormatter = new Intl.DateTimeFormat('ko-KR', {
  timeZone: KST,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

/** 한국 시간 기준. 예: 9월 20일 (일) 20:00 */
export const formatDateTime = (iso: string) => shortFormatter.format(new Date(iso))

/** 한국 시간 기준. 예: 2026. 09. 19. 20:33 */
export const formatFullDateTime = (iso: string) => fullFormatter.format(new Date(iso))

const timeFormatter = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

/** 한국 시간 기준 시각. 예: 20:33:12 */
export const formatTime = (date: Date) => timeFormatter.format(date)

const kstParts = new Intl.DateTimeFormat('en-CA', {
  timeZone: KST,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

/** ISO 시각 → <input type="datetime-local"> 값(한국 시간). 예: 2026-09-20T20:00 */
export const toKstInputValue = (iso: string) => {
  const p = Object.fromEntries(kstParts.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

/** <input type="datetime-local"> 값(한국 시간으로 입력) → ISO 8601. 값이 비었으면 빈 문자열. */
export const fromKstInputValue = (value: string) => (value ? new Date(`${value}:00+09:00`).toISOString() : '')

const scheduleFormatter = new Intl.DateTimeFormat('ko-KR', { timeZone: KST, month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit', hour12: true })

/** 한국 시간 기준 방송 편성 시각. 예: 11. 15(일) 오후 7:00 */
export const formatScheduleTime = (iso: string) => {
  const p = Object.fromEntries(scheduleFormatter.formatToParts(new Date(iso)).map((x) => [x.type, x.value]))
  return `${p.month}. ${p.day}(${p.weekday}) ${p.dayPeriod} ${p.hour}:${p.minute}`
}

/** 할인 기간 표시용 "11/3 17:00" (한국 시간, 24시간제) */
export const formatDealTime = (iso: string) => {
  const [date, time] = toKstInputValue(iso).split('T')
  const [, month, day] = date.split('-').map(Number)
  return `${month}/${day} ${time}`
}

const orderDateFormatter = new Intl.DateTimeFormat('ko-KR', {
  timeZone: KST,
  year: '2-digit',
  month: '2-digit',
  day: '2-digit',
  weekday: 'short',
})

/** 주문 목록 날짜(한국 시간). 예: 26.12.07(월) */
export const formatOrderDate = (iso: string) => {
  const p = Object.fromEntries(
    orderDateFormatter.formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  )
  return `${p.year}.${p.month}.${p.day}(${p.weekday})`
}

/** 오늘의 한국 날짜. 예: 2026-12-18 */
export const kstToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: KST }).format(new Date())

/** YYYY-MM-DD 날짜에 일수를 더한다. */
export const shiftDate = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10)
