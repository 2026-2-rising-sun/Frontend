/** Catalog 에 기획전 API 가 없어 메뉴, 홈, 화면 주소를 끈다. API 가 생기면 VITE_EXHIBITIONS_ENABLED=true 로 켠다. */
export const exhibitionsEnabled = import.meta.env.VITE_EXHIBITIONS_ENABLED === 'true'
