import { ApiError } from './errors'
import { isProductCategory, optionTypeLabel, type ProductCategory, type SkuOption } from './types'
import { PRODUCT_DESCRIPTION_MAX, PRODUCT_NAME_MAX, validateImageFile } from './constraints'

export const INITIAL_SKU_MAX = 100
export const INITIAL_STOCK_MAX = 2147483647
export const OPTION_VALUE_MAX = 255
export const OPTION_TYPES = ['COLOR', 'SIZE', 'OTHER'] as const

export interface InitialSkuInput {
  /** 모든 SKU 가 같은 종류의 옵션을 가진다. SKU 가 하나면 비울 수 있다. */
  options: SkuOption[]
  price: number
  initialStock: number
}
export interface ProductRegistrationPayload {
  name: string
  description: string
  /** 고르기 전에는 null 이고, 그대로는 등록할 수 없다. */
  category: ProductCategory | null
  skus: InitialSkuInput[]
}
export interface ProductCreateInput extends ProductRegistrationPayload {
  image: File
  idempotencyKey: string
}
export interface ProductCreateResult {
  productId: string
  /** READY 면 등록은 끝났고 판매 준비가 진행 중이다. */
  status: typeof RESULT_STATUSES[number]
  skus: { skuId: string; options: SkuOption[]; price: number; available: number }[]
}
const RESULT_STATUSES = ['READY', 'ON_SALE', 'SOLD_OUT', 'PRIVATE'] as const

/** HTTP 요청과 재시도 지문에 같은 정규화 입력을 사용한다. */
export function normalizeProductRegistration(input: ProductRegistrationPayload): ProductRegistrationPayload {
  return {
    name: input.name.trim(), description: input.description.trim(), category: input.category,
    skus: input.skus.map(sku => ({ options: sku.options.map(({ type, value }) => ({ type, value: value.trim() })), price: sku.price, initialStock: sku.initialStock })),
  }
}

const isOptions = (value: unknown): value is SkuOption[] => Array.isArray(value) && value.every(option => typeof option === 'object' && option !== null
  && 'type' in option && 'value' in option && (OPTION_TYPES as readonly unknown[]).includes(option.type) && typeof option.value === 'string')

export function restoreProductRegistration(value: unknown): ProductRegistrationPayload {
  if (typeof value !== 'object' || value === null) throw new Error('등록 입력 기록을 읽지 못했어요.')
  const v = value as Record<string, unknown>
  if (typeof v.name !== 'string' || typeof v.description !== 'string' || typeof v.category !== 'string' || !isProductCategory(v.category) || !Array.isArray(v.skus)
    || !v.skus.length || v.skus.length > INITIAL_SKU_MAX) throw new Error('등록 입력 기록을 읽지 못했어요.')
  const skus = v.skus.map((sku: unknown) => {
    if (typeof sku !== 'object' || sku === null) throw new Error('판매 옵션 기록을 읽지 못했어요.')
    const s = sku as Record<string, unknown>
    if (!isOptions(s.options) || typeof s.price !== 'number' || typeof s.initialStock !== 'number') throw new Error('판매 옵션 기록을 읽지 못했어요.')
    return { options: s.options, price: s.price, initialStock: s.initialStock }
  })
  return { name: v.name, description: v.description, category: v.category, skus }
}

export function validateProductRegistration(input: ProductRegistrationPayload, image: File | null): string | null {
  if (!input.name || input.name.length > PRODUCT_NAME_MAX) return `상품명은 1~${PRODUCT_NAME_MAX}자로 입력해 주세요.`
  if (!input.description || input.description.length > PRODUCT_DESCRIPTION_MAX) return `상품 설명은 1~${PRODUCT_DESCRIPTION_MAX}자로 입력해 주세요.`
  if (!input.category) return '카테고리를 선택해 주세요.'
  if (!image) return '대표 이미지를 선택해 주세요.'
  const imageError = validateImageFile(image)
  if (imageError) return imageError
  if (!input.skus.length || input.skus.length > INITIAL_SKU_MAX) return `판매 옵션은 1~${INITIAL_SKU_MAX}개가 필요해요.`
  const types = input.skus[0].options.map(option => option.type)
  if (input.skus.length > 1 && !types.length) return '판매 옵션이 여러 개면 옵션 종류를 골라 주세요.'
  const combinations = new Set<string>()
  for (const [index, sku] of input.skus.entries()) {
    const prefix = `판매 옵션 ${index + 1}: `
    if (sku.options.map(option => option.type).join() !== types.join()) return prefix + '모든 판매 옵션은 같은 종류의 옵션을 가져야 해요.'
    const wrong = sku.options.find(option => !option.value || option.value.length > OPTION_VALUE_MAX)
    if (wrong) return prefix + `${optionTypeLabel(wrong.type)} 값은 1~${OPTION_VALUE_MAX}자로 입력해 주세요.`
    const combination = JSON.stringify(sku.options.map(option => option.value))
    if (combinations.has(combination)) return prefix + '같은 옵션 조합이 있어요.'
    combinations.add(combination)
    if (!Number.isSafeInteger(sku.price) || sku.price <= 0) return prefix + '가격은 1원 이상의 정수로 입력해 주세요.'
    if (!Number.isSafeInteger(sku.initialStock) || sku.initialStock < 0 || sku.initialStock > INITIAL_STOCK_MAX) return prefix + `초기 재고는 0~${INITIAL_STOCK_MAX}의 정수로 입력해 주세요.`
  }
  return null
}

/** 생성 응답과 저장된 결과를 검증한다. 잘못된 응답도 새 키 생성 근거가 아니다. */
export function parseProductCreateResult(value: unknown): ProductCreateResult {
  const fail = () => { throw new ApiError('UNKNOWN', '등록 결과를 확인하지 못했어요. 다시 시도해 주세요.') }
  const record = (v: unknown): Record<string, unknown> => typeof v === 'object' && v !== null ? v as Record<string, unknown> : fail()
  const id = (v: unknown): string => {
    if (typeof v === 'string' && /^[1-9]\d*$/.test(v)) return v
    if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return String(v)
    return fail()
  }
  const data = record(value)
  const status = RESULT_STATUSES.find(known => known === data.status)
  if (!status || !Array.isArray(data.skus) || !data.skus.length || data.skus.length > INITIAL_SKU_MAX) return fail()
  const skus = data.skus.map(value => {
    const sku = record(value)
    if (!isOptions(sku.options) || !Number.isSafeInteger(sku.price) || Number(sku.price) <= 0 || !Number.isInteger(sku.available) || Number(sku.available) < 0) return fail()
    return { skuId: id(sku.skuId), options: sku.options, price: sku.price as number, available: sku.available as number }
  })
  if (new Set(skus.map(sku => sku.skuId)).size !== skus.length) return fail()
  return { productId: id(data.productId), status, skus }
}
