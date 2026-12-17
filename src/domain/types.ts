/**
 * 도메인 타입. 화면과 HTTP API 어댑터가 모두 공유하는 계약이다.
 * 이 파일은 어떤 구현(HTTP)도 import 하지 않는다.
 */

/** 상품 판매 상태 (Commerce 기준). 공개 목록에는 SELLING / SOLD_OUT 만 노출된다. */
export type ProductStatus = 'READY' | 'SELLING' | 'SOLD_OUT' | 'HIDDEN'

export interface Product {
  id: string
  name: string
  description: string
  /** 대표 이미지 URL. 없으면 화면에서 기본 이미지로 대체한다. */
  imageUrl: string | null
  /** 양의 정수, 원 단위 */
  price: number
  /** 주문 가능 재고 (예약분 제외). 0 이상 정수, 수량 미제공 시 null. */
  stock: number | null
  purchasable?: boolean
  linkId?: string
  missing?: boolean
  status: ProductStatus
  /** 상품 상세에만 있다. 주문할 때 고객이 본 버전으로 보낸다. 이전 Core 상품은 null 이며 주문할 수 없다. */
  version?: number | null
  /** 상품 상세에만 있다. 옵션이 없는 상품도 SKU 가 하나 있다. */
  skus?: ProductSku[]
  /** 이 상품을 소개한 방송 (있는 경우) */
  featuredLive?: { id: string; title: string } | null
  /** 1단계 상품 분류. null 은 미분류. */
  category?: ProductCategory | null
  /** 세부 분류 값(SUBCATEGORIES). 아직 계약에 없어 모의 서버만 보낸다. */
  subcategory?: string | null
  /** 아래는 아직 Backend 계약에 없는 표시용 정보다. 지금은 로컬 모의 서버만 보내고, 없으면 화면에서 숨긴다. */
  brand?: string | null
  /** 할인 전 가격. price(베리특가)보다 클 때만 값이 있다. */
  originalPrice?: number | null
  /** 리뷰 만족도 4단계별 인원 */
  satisfaction?: Satisfaction | null
  freeShipping?: boolean
  /** 라이브 방송 쿠폰 할인(베리특가). 방송이 정한 기간 안에서만 붙는다. */
  liveDeal?: LiveDeal | null
  /** 지금 주문 진행 중인 수 */
  orderingCount?: number | null
  /** 지금 상품을 보고 있는 사람 수 */
  viewingCount?: number | null
  /** 빠른 배송 종류. DAWN 은 새벽도착, TODAY 는 오늘출발이다. */
  delivery?: DeliveryType | null
  freeReturn?: boolean
  /** 총 내용량(예: 1400g, 1000ml, 5개). 단위가격(100g당 등) 계산에 쓴다. */
  netContent?: NetContent | null
  /** 한 번에 받는 묶음 수(2개 구성 등). 1이면 null. */
  packCount?: number | null
}

export type DeliveryType = 'DAWN' | 'TODAY'
export interface NetContent { amount: number; unit: 'g' | 'ml' | '개' }

/** 라이브 할인. discount 는 베리특가에서 빼는 금액(원), 기간은 양 끝 포함이다. */
export interface LiveDeal { broadcastId: string; broadcastTitle: string; discount: number; startsAt: string; endsAt: string }

/** SKU 옵션 하나. type 은 COLOR, SIZE, OTHER 이며 한 SKU 에 종류마다 값이 하나다. */
export interface SkuOption { type: string; value: string }
/** 옵션 조합 하나에 해당하는 판매 단위. 가격은 표시용이고 주문 금액은 Core 가 계산한다. */
export interface ProductSku { skuId: string; options: SkuOption[]; price: number }
const OPTION_TYPE_LABELS: Record<string, string> = { COLOR: '색상', SIZE: '사이즈', OTHER: '옵션' }
export const optionTypeLabel = (type: string) => OPTION_TYPE_LABELS[type] ?? type

/** 리뷰 만족도 4단계(매우 만족해요, 만족해요, 아쉬워요, 매우 아쉬워요)별 인원 */
export interface Satisfaction { veryGood: number; good: number; bad: number; veryBad: number }

/** Catalog 공개 목록의 1단계 상품 분류 (catalog-service.yaml ProductCategory) */
export type ProductCategory = 'FASHION' | 'BEAUTY' | 'FOOD' | 'LIVING' | 'DIGITAL' | 'KIDS' | 'ETC'
/** 화면에 보여 주는 분류와 순서. 계약의 KIDS, ETC 는 고객 화면에서 쓰지 않는다. */
export const PRODUCT_CATEGORIES: { value: ProductCategory; label: string }[] = [
  { value: 'FOOD', label: '식품' },
  { value: 'LIVING', label: '생활' },
  { value: 'DIGITAL', label: '가전' },
  { value: 'BEAUTY', label: '뷰티' },
  { value: 'FASHION', label: '패션' },
]
/** 분류 이름. 미분류(null)나 화면에서 쓰지 않는 분류면 null. */
export const categoryLabel = (value: ProductCategory | null | undefined) => PRODUCT_CATEGORIES.find(category => category.value === value)?.label ?? null
const CONTRACT_CATEGORIES: readonly string[] = ['FASHION', 'BEAUTY', 'FOOD', 'LIVING', 'DIGITAL', 'KIDS', 'ETC']
export const isProductCategory = (value: string | null | undefined): value is ProductCategory => CONTRACT_CATEGORIES.includes(value ?? '')

/** 상품 정렬. RANKING 은 최근 7일 상세 조회수가 많은 순서다. */
export type ProductSort = 'RANKING' | 'LATEST' | 'PRICE_ASC' | 'PRICE_DESC'
export type ProductStatusFilter = 'ALL' | 'SELLING' | 'SOLD_OUT'

/** 목록 조회는 일정 개수씩(페이지 단위) 가져온다. page 는 0부터 시작. */
export interface PageParams {
  page?: number
  cursor?: string | null
  size?: number
}

export interface Paged<T> {
  items: T[]
  page: number
  size: number
  totalCount: number
  nextCursor?: string | null
  hasNext: boolean
}

export interface ProductListParams extends PageParams {
  status?: ProductStatusFilter
  sort?: ProductSort
  /** 상품명 검색어 */
  query?: string
  /** 생략하면 미분류를 포함한 전체 */
  category?: ProductCategory
  /** 아래는 아직 계약에 없는 필터다. 지금은 로컬 모의 서버만 적용한다. */
  /** 세부 분류 값. category 와 함께 쓴다. */
  subcategory?: string
  freeShipping?: boolean
  /** 베리특가(price) 기준 원 단위 범위. 양 끝 포함. */
  minPrice?: number
  maxPrice?: number
}

/** 방송 상태. READY = 준비 중(예정), LIVE = 진행 중, ENDED = 종료 */
export type LiveStatus = 'READY' | 'LIVE' | 'ENDED'

export interface LiveSummary {
  id: string
  title: string
  thumbnailUrl: string | null
  status: LiveStatus
  /** ISO 8601 (KST 표시는 화면에서 처리) */
  scheduledAt: string
  startedAt: string | null
  endedAt: string | null
  hostName: string
}

export interface LiveDetail extends LiveSummary {
  description: string
  /** 영상 재생 URL. 준비되지 않았으면 null. */
  playbackUrl: string | null
  thumbnailId?: string | null
  videoStatus?: 'READY' | 'NOT_READY' | 'UNAVAILABLE' | null
  playbackAllowed?: boolean
  channelArn?: string
}

/** 관리 기능은 SELLER 역할만 이용한다. */

/** 판매자가 관리하는 상품. READY 면 Core 에 등록하는 중이라 아직 주문할 수 없고 가격·재고도 바꿀 수 없다. */
export interface SellerProduct {
  id: string
  /** 이름·설명·사진이 바뀔 때마다 오른다. 수정·삭제할 때 화면이 본 값을 함께 보낸다. */
  version: number
  name: string
  description: string
  category: ProductCategory | null
  imageUrl: string | null
  status: ProductStatus
  /** available 은 표시용 재고다. 주문과 재고 변경이 1분 남짓 늦게 보일 수 있다. */
  skus: (ProductSku & { available: number })[]
}

export interface ProductBasicInput {
  name: string
  description: string
  /** 보내지 않으면 지금 분류를 그대로 둔다. */
  category?: ProductCategory
  /** 대표 이미지 파일(선택). 화면에서 형식·용량을 확인한 뒤 전달한다. */
  image?: File | null
}

export interface LiveInput {
  hostName?: string
  description?: string
  thumbnailId?: string
  thumbnail?: File | null
  title: string
  channelArn: string
  /** 예정 시작 시각 (ISO 8601, 화면은 한국 시간으로 입력) */
  scheduledAt: string
  /** AWS IVS 시청(재생) 연결 정보. 송출용 비밀 정보(스트림 키 등)는 입력하지 않는다. */
  playbackUrl: string
}

export interface SellerLive extends LiveDetail {
  version: number
  /** 연결 상품 (노출 순서대로, 공개 상태와 무관하게 모두) */
  products: Product[]
}
