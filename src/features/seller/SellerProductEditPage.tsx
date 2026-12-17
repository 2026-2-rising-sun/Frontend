import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useApi } from '../../app/apiContext'
import { AsyncView } from '../../components/AsyncView'
import { Alert, Button, ButtonLink, ImageUpload, Input, Skeleton, StatusBadge, Textarea, productBadge } from '../../components/ui'
import { PRODUCT_DESCRIPTION_MAX, PRODUCT_NAME_MAX } from '../../domain/constraints'
import { ApiError } from '../../domain/errors'
import { optionText } from '../../domain/orders'
import { INITIAL_STOCK_MAX } from '../../domain/productRegistration'
import type { SellerProduct } from '../../domain/types'
import { useAsync } from '../../hooks/useAsync'
import { formatPrice } from '../../lib/format'
import { ActionAlert } from './components/ActionAlert'
import { SellerSection } from './components/SellerSection'
import { useAction } from './useAction'
import styles from './seller.module.css'

/** 기존 상품의 기본정보, 옵션별 가격·재고를 바꾸고 상품을 삭제한다. 신규 등록은 별도 화면에서 처리한다. */
export function SellerProductEditPage() {
  const { productId = '' } = useParams()
  const api = useApi()
  // 저장 후 상품을 다시 불러오면 섹션이 새로 만들어지므로, 성공 안내는 이 화면이 들고 있는다.
  const [flash, setFlash] = useState<string | null>(null)
  const product = useAsync(() => api.seller.products.get(productId), [api, productId])

  return (
    <>
      <div className={styles.pageHead}>
        <Link to="/seller/products" className={styles.back}>
          ← 상품 목록
        </Link>
        <h1 className="t-h1">상품 수정</h1>
      </div>
      {flash && <Alert type="success" title={flash} />}
      {product.error && product.data && <Alert type="warning" title="최신 상품을 확인하지 못했어요"><Button variant="secondary" size="S" onClick={product.reload} disabled={product.loading}>다시 조회</Button></Alert>}
      <AsyncView state={product} skeleton={<Skeleton height={320} radius={14} />}>
        {(p) => <ProductEditor product={p} reload={product.reload} onDone={setFlash} />}
      </AsyncView>
    </>
  )
}

interface EditorProps {
  product: SellerProduct
  reload: () => void
  /** 성공 안내를 화면 상단에 띄운다 */
  onDone: (message: string | null) => void
}

function ProductEditor({ product, reload, onDone }: EditorProps) {
  const registering = product.status === 'READY'
  return (
    <>
      <section className={styles.productOverview} aria-label="상품 설정 현황">
        <div className={styles.cardHead}><h2 className="t-h4">{product.name}</h2><StatusBadge status={productBadge(product.status)} /></div>
        <p>{registering ? '판매를 준비하고 있어요. 잠시 뒤 자동으로 판매가 시작돼요.' : product.status === 'SOLD_OUT' ? '현재 품절이에요. 재고를 추가하면 다시 판매할 수 있어요.' : '변경할 항목으로 바로 이동하세요. 각 항목에서 따로 저장할 수 있어요.'}</p>
        <nav className={styles.sectionLinks} aria-label="상품 설정 바로가기"><a href="#basic-info">1. 기본정보</a><a href="#sale-info">2. 가격·재고</a><a href="#delete">3. 상품 삭제</a></nav>
        {(product.status === 'SELLING' || product.status === 'SOLD_OUT') && <div className={styles.actions}><ButtonLink to={`/products/${product.id}`} variant="tonal">공개 상세 보기</ButtonLink></div>}
      </section>
      <div id="basic-info" className={styles.editorSection}><BasicInfoSection key={product.version} product={product} reload={reload} onDone={onDone} /></div>
      <div id="sale-info" className={styles.editorSection}>
        <SellerSection title="가격·재고" description="가격은 새로 생기는 주문부터 적용되고, 이미 만든 주문 금액은 바뀌지 않아요. 화면의 재고는 주문과 변경 내용이 1분 남짓 늦게 보일 수 있어요.">
          <div className={styles.form}>
            {registering && <Alert type="info" title="아직 가격과 재고를 바꿀 수 없어요">상품의 판매 준비가 끝나면 바꿀 수 있어요. 잠시 뒤 다시 조회해 주세요.<Button variant="secondary" size="S" onClick={reload}>다시 조회</Button></Alert>}
            {product.skus.map(sku => <SkuFields key={`${sku.skuId}:${sku.price}`} product={product} sku={sku} disabled={registering} reload={reload} onDone={onDone} />)}
          </div>
        </SellerSection>
      </div>
      <div id="delete" className={styles.editorSection}><DeleteSection product={product} reload={reload} onDone={onDone} /></div>
    </>
  )
}

function BasicInfoSection({ product, reload, onDone }: EditorProps) {
  const api = useApi()
  const { busy, error, run } = useAction()
  const [name, setName] = useState(product.name)
  const [description, setDescription] = useState(product.description)
  const [image, setImage] = useState<File | null>(null)
  const [attempted, setAttempted] = useState(false)

  const nameError = !name.trim() ? '상품명을 입력해 주세요.' : name.length > PRODUCT_NAME_MAX ? `${PRODUCT_NAME_MAX}자 이하로 입력해 주세요.` : ''
  const descError = !description.trim() ? '상품 설명을 입력해 주세요.' : description.length > PRODUCT_DESCRIPTION_MAX ? `${PRODUCT_DESCRIPTION_MAX}자 이하로 입력해 주세요.` : ''

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setAttempted(true)
    onDone(null)
    if (nameError || descError) return
    if (await run('save', () => api.seller.products.updateBasicInfo(product.id, { name, description, image, version: product.version }))) {
      setImage(null)
      onDone('기본정보를 저장했어요.')
      reload()
    }
  }

  return (
    <SellerSection title="기본정보" description="상품명·설명·대표 이미지. 가격·재고는 아래에서 관리해요.">
      <form className={styles.form} onSubmit={submit} noValidate>
        <ActionAlert error={error} onReload={reload} />
        <Input label="상품명" value={name} onChange={(e) => setName(e.target.value)} maxLength={PRODUCT_NAME_MAX + 20} placeholder="예: 무선 노이즈캔슬링 이어폰" error={attempted ? nameError || undefined : undefined} />
        <Textarea label="상품 설명" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={PRODUCT_DESCRIPTION_MAX} error={attempted ? descError || undefined : undefined} />
        <ImageUpload
          label="대표 이미지"
          file={image}
          onChange={setImage}
          registered={!!product.imageUrl}
          disabled={busy !== null}
          note="저장할 때 대표 이미지를 업로드합니다."
        />
        <div className={styles.actions}>
          <Button type="submit" disabled={busy !== null}>
            {busy === 'save' ? '저장 중…' : '기본정보 저장'}
          </Button>
        </div>
      </form>
    </SellerSection>
  )
}

const toInt = (value: string) => (value.trim() === '' ? NaN : Number(value))
/** 서버가 재고 변경을 거절했다고 확실히 답한 경우. 그 밖에는 이미 적용됐을 수 있다. */
const REJECTED = ['VALIDATION', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT']

function SkuFields({ product, sku, disabled, reload, onDone }: EditorProps & { sku: SellerProduct['skus'][number]; disabled: boolean }) {
  const api = useApi()
  const { busy, error, run } = useAction()
  const [price, setPrice] = useState(String(sku.price))
  const [delta, setDelta] = useState('')
  const name = optionText(sku.options) || '기본 옵션'
  const priceError = price !== '' && !(Number.isSafeInteger(toInt(price)) && toInt(price) > 0) ? '1원 이상의 정수로 입력해 주세요.' : undefined
  const deltaError = delta !== '' && !(Number.isInteger(toInt(delta)) && Math.abs(toInt(delta)) <= INITIAL_STOCK_MAX) ? '증감 수량을 정수로 입력해 주세요.' : undefined

  const changePrice = async () => {
    onDone(null)
    if (await run('price', () => api.seller.products.changePrice(product.id, sku.skuId, toInt(price)))) {
      onDone('가격을 변경했어요. 새 주문부터 적용돼요.')
      reload()
    }
  }
  const adjustStock = async () => {
    onDone(null)
    const changed = await run('stock', async () => {
      try { await api.seller.products.adjustStock(product.id, sku.skuId, toInt(delta)) }
      catch (e) {
        if (e instanceof ApiError && REJECTED.includes(e.code)) throw e
        // 이미 적용됐을 수 있다. 같은 수량을 그대로 다시 보내지 않도록 입력을 비운다.
        setDelta('')
        if (e instanceof ApiError && e.code === 'SERVICE_UNAVAILABLE') throw e
        throw new ApiError('UNKNOWN', '재고가 변경됐는지 확인하지 못했어요. 다시 요청하면 두 번 적용될 수 있으니 현재 재고를 먼저 확인해 주세요.')
      }
    })
    if (changed) {
      setDelta('')
      onDone('재고를 변경했어요. 화면의 재고에는 1분 남짓 뒤에 반영돼요.')
      reload()
    }
  }

  return (
    <fieldset className={styles.skuFields} disabled={disabled || busy !== null}>
      <legend>{name}</legend>
      <p className={styles.hint}>SKU ID {sku.skuId} · 현재 가격 {formatPrice(sku.price)} · 재고 {sku.available.toLocaleString()}개</p>
      <ActionAlert error={error} onReload={reload} />
      <div className={styles.formRow}>
        <Input label="판매 가격(원)" aria-label={`${name} 판매 가격(원)`} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} error={priceError} />
        <div className={styles.actions}>
          <Button variant="secondary" aria-label={`${name} 가격 변경`} disabled={!!priceError || price === '' || toInt(price) === sku.price} onClick={changePrice}>
            {busy === 'price' ? '변경 중…' : '가격 변경'}
          </Button>
        </div>
      </div>
      <div className={styles.formRow}>
        <Input label="재고 증감량(개)" aria-label={`${name} 재고 증감량(개)`} inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value)} error={deltaError} helper="추가는 양수, 감소는 음수로 입력하세요." />
        <div className={styles.actions}>
          <Button variant="secondary" aria-label={`${name} 재고 변경`} disabled={!!deltaError || delta === '' || toInt(delta) === 0} onClick={adjustStock}>
            {busy === 'stock' ? '변경 중…' : '재고 변경'}
          </Button>
        </div>
      </div>
    </fieldset>
  )
}

function DeleteSection({ product, reload }: EditorProps) {
  const api = useApi()
  const navigate = useNavigate()
  const { busy, error, run } = useAction()
  const [asking, setAsking] = useState(false)
  const remove = async () => {
    if (await run('delete', () => api.seller.products.remove(product.id, product.version))) navigate('/seller/products', { replace: true })
  }
  return (
    <SellerSection title="상품 삭제" description="삭제하면 판매가 끝나고 되돌릴 수 없어요. 이전 주문 내역은 그대로 남아요.">
      <div className={styles.form}>
        <ActionAlert error={error} onReload={reload} />
        {asking
          ? <Alert type="warning" title="이 상품을 삭제할까요?">
            <div className={styles.actions}>
              <Button disabled={busy !== null} onClick={remove}>{busy ? '삭제 중…' : '삭제하기'}</Button>
              <Button variant="secondary" disabled={busy !== null} onClick={() => setAsking(false)}>취소</Button>
            </div>
          </Alert>
          : <div className={styles.actions}><Button variant="secondary" onClick={() => setAsking(true)}>상품 삭제</Button></div>}
      </div>
    </SellerSection>
  )
}
