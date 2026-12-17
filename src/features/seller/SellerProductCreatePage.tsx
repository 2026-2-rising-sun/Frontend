import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { Alert, Button, ButtonLink, Checkbox, ImageUpload, Input, Textarea } from '../../components/ui'
import { PRODUCT_DESCRIPTION_MAX, PRODUCT_NAME_MAX } from '../../domain/constraints'
import { ApiError } from '../../domain/errors'
import {
  INITIAL_SKU_MAX, OPTION_TYPES, OPTION_VALUE_MAX, normalizeProductRegistration, parseProductCreateResult,
  restoreProductRegistration, validateProductRegistration, type ProductCreateResult,
} from '../../domain/productRegistration'
import { optionText } from '../../domain/orders'
import { optionTypeLabel } from '../../domain/types'
import { formatPrice } from '../../lib/format'
import { useSession } from '../auth/useSession'
import { SellerSection } from './components/SellerSection'
import { createProductRegistrationAttempt, UnresolvedProductRegistrationError } from './productRegistrationAttempt'
import { useAction } from './useAction'
import styles from './seller.module.css'

/** 고르는 자리에서는 '옵션 종류'와 헷갈리지 않게 OTHER 를 기타라고 쓴다. */
const typeLabel = (type: string) => type === 'OTHER' ? '기타' : optionTypeLabel(type)
/** values 는 옵션 종류별 입력값이다. 고르지 않은 종류의 값은 보내지 않는다. */
const blankSku = () => ({ id: crypto.randomUUID(), values: {} as Record<string, string>, price: '', stock: '' })

export function SellerProductCreatePage() {
  const session = useSession()
  if (!session) return null
  return <ProductRegistrationForm key={session.memberId} sellerId={session.memberId} />
}

function ProductRegistrationForm({ sellerId }: { sellerId: string }) {
  const api = useApi()
  const [initial] = useState(() => {
    try {
      const attempt = createProductRegistrationAttempt(window.sessionStorage, sellerId)
      const snapshot = attempt.snapshot()
      return { attempt, snapshot, payload: snapshot ? restoreProductRegistration(snapshot.payload) : null,
        result: snapshot?.result ? parseProductCreateResult(snapshot.result) : null, error: null }
    } catch (e) {
      return { attempt: null, snapshot: null, payload: null, result: null,
        error: e instanceof Error ? e.message : '등록 복구 기록을 읽지 못했어요.' }
    }
  })
  const [name, setName] = useState(initial.payload?.name ?? '')
  const [description, setDescription] = useState(initial.payload?.description ?? '')
  const [skus, setSkus] = useState(() => initial.payload?.skus.map(sku => ({ id: crypto.randomUUID(), values: Object.fromEntries(sku.options.map(option => [option.type, option.value])), price: String(sku.price), stock: String(sku.initialStock) })) ?? [blankSku()])
  const [types, setTypes] = useState<string[]>(initial.payload?.skus[0].options.map(option => option.type) ?? [])
  const [image, setImage] = useState<File | null>(null)
  const [result, setResult] = useState<ProductCreateResult | null>(initial.result)
  const [locked, setLocked] = useState(!!initial.snapshot && !initial.result)
  const [pendingFilename, setPendingFilename] = useState(initial.snapshot?.filename)
  const [validation, setValidation] = useState<string | null>(null)
  const [storageWarning, setStorageWarning] = useState<string | null>(null)
  const { busy, error, run, clearError } = useAction()
  const disabled = locked || busy !== null

  const updateSku = (id: string, field: 'price' | 'stock', value: string) => {
    setSkus(rows => rows.map(row => row.id === id ? { ...row, [field]: value } : row))
  }
  const updateOption = (id: string, type: string, value: string) => {
    setSkus(rows => rows.map(row => row.id === id ? { ...row, values: { ...row.values, [type]: value } } : row))
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const payload = normalizeProductRegistration({ name, description, skus: skus.map(sku => ({
      options: types.map(type => ({ type, value: sku.values[type] ?? '' })), price: sku.price.trim() ? Number(sku.price) : NaN,
      initialStock: sku.stock.trim() ? Number(sku.stock) : NaN,
    })) })
    const problem = validateProductRegistration(payload, image)
    setValidation(problem)
    if (problem || !image || !initial.attempt) return
    await run('register', async () => {
      let key: string
      try { key = await initial.attempt!.prepare(payload, image) }
      catch (e) {
        if (e instanceof UnresolvedProductRegistrationError) throw new ApiError('CONFLICT', e.message)
        throw e
      }
      setLocked(true)
      setPendingFilename(image.name)
      let created: ProductCreateResult
      try {
        created = await api.seller.products.create({ ...payload, image, idempotencyKey: key })
      } catch (e) {
        if (e instanceof ApiError && e.code === 'VALIDATION') {
          // 서버가 입력을 거절했으므로 수정 후 새로운 요청을 준비할 수 있다.
          initial.attempt!.finish(key)
          setLocked(false)
        }
        throw e
      }
      // 생성 성공은 상세 GET과 독립적이다. 저장소 장애도 성공을 실패로 되돌리지 않는다.
      setResult(created)
      try { initial.attempt!.complete(key, created) }
      catch { setStorageWarning('같은 상품을 다시 등록하지 마세요.') }
    })
  }

  const startNew = () => {
    try {
      const snapshot = initial.attempt?.snapshot()
      if (snapshot) initial.attempt!.finish(snapshot.key)
      setName(''); setDescription(''); setSkus([blankSku()]); setTypes([]); setImage(null)
      setResult(null); setLocked(false); setPendingFilename(undefined); setValidation(null); setStorageWarning(null); clearError()
    } catch { setStorageWarning('새로 등록하지 못했어요. 페이지를 새로고침해 주세요.') }
  }

  return <>
    <div className={styles.pageHead}>
      <Link to="/seller/products" className={styles.back}>← 상품 목록</Link>
      <h1 className="t-h1">{result ? '상품 등록 완료' : '상품 등록'}</h1>
    </div>
    {initial.error ? <Alert type="danger" title="이전 등록 내용을 불러오지 못했어요">상품 목록에서 등록됐는지 먼저 확인해 주세요.</Alert>
      : result ? <SellerSection title="등록 결과">
        <Alert type="success" title="상품을 등록했어요">상품 ID {result.productId}{result.status === 'READY' && ' · 곧 판매가 시작돼요.'}</Alert>
        {storageWarning && <Alert type="warning" title="확인해 주세요">{storageWarning}</Alert>}
        <h2 className="t-h4">{name}</h2>
        <ul className={styles.skuResults} aria-label="등록된 판매 옵션">
          {result.skus.map(sku => <li key={sku.skuId} className={styles.skuResult}>
            <strong>{optionText(sku.options) || '기본 옵션'}</strong>
            <span>옵션 ID {sku.skuId}</span>
            <span>{formatPrice(sku.price)}</span>
            <span>{sku.available === 0 ? '품절' : `재고 ${sku.available.toLocaleString()}개`}</span>
          </li>)}
        </ul>
        <div className={styles.actions}>
          <ButtonLink to="/seller/products" variant="secondary">상품 목록</ButtonLink>
          <ButtonLink to={`/seller/products/${encodeURIComponent(result.productId)}`} variant="secondary">상품 관리</ButtonLink>
          <Button onClick={startNew}>다른 상품 등록</Button>
        </div>
      </SellerSection> : <form onSubmit={submit} noValidate className={styles.registrationForm} aria-busy={busy !== null}>
        {locked && !busy && !error && <Alert type="warning" title="등록 결과를 확인하지 못했어요">{image ? '' : `이미지${pendingFilename ? `(${pendingFilename})` : ''}를 다시 선택하고 `}다시 시도를 눌러 주세요.</Alert>}
        {(error || validation) && <Alert type="danger" title={error?.code === 'CONFLICT' ? '이전 등록 내용과 달라요' : locked && !validation ? '등록 결과를 확인하지 못했어요' : '등록 내용을 확인해 주세요'}>
          {validation || (error?.code === 'CONFLICT' ? '처음에 고른 이미지로 다시 시도해 주세요.' : error?.message)}
        </Alert>}
        <SellerSection title="상품정보">
          <div className={styles.form}>
            <Input label="상품명" value={name} onChange={e => setName(e.target.value)} maxLength={PRODUCT_NAME_MAX} disabled={disabled} required />
            <Textarea label="상품 설명" value={description} onChange={e => setDescription(e.target.value)} maxLength={PRODUCT_DESCRIPTION_MAX} disabled={disabled} required />
            <ImageUpload label="대표 이미지" file={image} onChange={setImage} disabled={busy !== null} />
          </div>
        </SellerSection>
        <SellerSection title="판매 옵션" description="옵션이 여러 개면 종류를 먼저 골라 주세요.">
          <div className={styles.form}>
            <fieldset className={styles.optionTypes} disabled={disabled}>
              <legend>옵션 종류</legend>
              {OPTION_TYPES.map(type => <Checkbox key={type} label={typeLabel(type)} checked={types.includes(type)} onChange={e => setTypes(OPTION_TYPES.filter(t => t === type ? e.target.checked : types.includes(t)))} />)}
            </fieldset>
            {skus.map((sku, index) => <fieldset key={sku.id} className={styles.skuFields} disabled={disabled}>
              <legend>옵션 {index + 1}</legend>
              <div className={styles.skuGrid}>
              {types.map(type => <Input key={type} label={typeLabel(type)} aria-label={`${typeLabel(type)} ${index + 1}`} value={sku.values[type] ?? ''} onChange={e => updateOption(sku.id, type, e.target.value)} maxLength={OPTION_VALUE_MAX} required />)}
                <Input label="판매 가격(원)" aria-label={`판매 가격 ${index + 1}(원)`} inputMode="numeric" value={sku.price} onChange={e => updateSku(sku.id, 'price', e.target.value)} required />
                <Input label="재고(개)" aria-label={`초기 재고 ${index + 1}(개)`} inputMode="numeric" value={sku.stock} onChange={e => updateSku(sku.id, 'stock', e.target.value)} required />
              </div>
              {skus.length > 1 && <Button variant="secondary" size="S" onClick={() => setSkus(rows => rows.filter(row => row.id !== sku.id))} disabled={disabled} aria-label={`판매 옵션 ${index + 1} 삭제`}>삭제</Button>}
            </fieldset>)}
            <Button variant="secondary" onClick={() => setSkus(rows => [...rows, blankSku()])} disabled={disabled || skus.length >= INITIAL_SKU_MAX}>옵션 추가</Button>
          </div>
        </SellerSection>
        <div className={styles.actions}>
          <Button type="submit" disabled={busy !== null}>{busy ? '등록 중…' : locked ? '다시 시도' : '상품 등록'}</Button>
        </div>
      </form>}
  </>
}
