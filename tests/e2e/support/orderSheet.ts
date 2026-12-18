import { expect, type Page } from '@playwright/test'
import { formatPrice } from '../../../src/lib/format'

// 옛 payment 스펙 공용 상품: 소담결 "진정 수딩 젤"(샘플 데이터, 옵션 150ml 하나). 환경이 다르면 SHOPPING_E2E_* 로 바꾼다.
export const SAMPLE = {
  productId: Number(process.env.SHOPPING_E2E_PRODUCT_ID ?? 100002),
  skuId: Number(process.env.SHOPPING_E2E_SKU_ID ?? 100005),
  option: process.env.SHOPPING_E2E_OPTION ?? '150ml',
  price: Number(process.env.SHOPPING_E2E_PRICE ?? 12900),
}
export const SHIPPING = 3000

/** 상품 상세에서 옵션을 고르고 "바로 구매"로 주문서(결제 대기 전 DRAFT)를 연다. 주문번호를 돌려준다. */
export async function buyNow(page: Page, quantity = 1) {
  await page.goto(`/products/${SAMPLE.productId}`)
  await page.getByRole('combobox').first().selectOption({ label: SAMPLE.option })
  for (let i = 1; i < quantity; i++) await page.getByRole('button', { name: '수량 늘리기' }).click()
  await page.getByRole('link', { name: '바로 구매', exact: true }).click()
  await expect(page).toHaveURL(/\/order-sheets\/[^/?]+$/)
  return new URL(page.url()).pathname.split('/').pop()!
}

/** 동의 체크 뒤 "N원 결제하기"를 누른다. 인증 대역을 설치했다면 결제창 없이 인증·승인까지 이어진다. */
export async function pay(page: Page, amount: number) {
  await page.getByLabel('주문 내용을 확인했으며 결제에 동의합니다').check()
  await page.getByRole('button', { name: `${formatPrice(amount)} 결제하기`, exact: true }).click()
}

/** 결제를 끝내고 "주문 상세 보기"로 상세 화면까지 간다. 호출 전에 installAuthenticationDouble(page)가 필요하다. */
export async function payAndOpenDetail(page: Page, amount: number) {
  await pay(page, amount)
  await expect(page.getByText('주문이 완료되었어요', { exact: true })).toBeVisible({ timeout: 30000 })
  await page.getByRole('link', { name: '주문 상세 보기', exact: true }).click()
  await expect(page.getByRole('heading', { name: '주문 상세', exact: true })).toBeVisible()
}
