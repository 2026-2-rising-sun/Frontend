/**
 * 메인 배너 사진(stub). Infra 샘플 상품 사진(라이선스·내용 검수 완료)의 폭 1920 판이다.
 * 서버가 배너 사진(imageUrl)을 주면 그것을 쓰고, 없을 때만 bannerId 로 이 사진을 쓴다. 실서버와 모의 서버가 같은 사진을 보게 한다.
 */
export const BANNER_PHOTOS: Record<string, string> = {
  'promo-today': 'https://images.unsplash.com/photo-1544486864-3087e2e20d91?q=85&fm=jpg&crop=entropy&cs=srgb&w=1920',
  'promo-sale': 'https://images.pexels.com/photos/29359836/pexels-photo-29359836.jpeg?auto=compress&cs=tinysrgb&w=1920',
  'promo-ranking': 'https://images.unsplash.com/photo-1562819606-b7a0ebd7e7c5?q=85&fm=jpg&crop=entropy&cs=srgb&w=1920',
}
