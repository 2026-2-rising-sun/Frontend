import { useNavigate } from 'react-router-dom'
import { Chip } from '../../components/ui'
import { BRANDS } from '../shopping/brands'
import styles from './HomeSections.module.css'

/** 브랜드 TOP 10. 누르면 그 브랜드의 대표 카테고리 목록에 브랜드 필터를 걸어 보여 준다. */
export function HomeBrands() {
  const navigate = useNavigate()
  return <section className={styles.section} aria-labelledby="brands-heading">
    <h2 id="brands-heading" className={styles.title}>주목해야 할 브랜드 TOP 10</h2>
    <div className={styles.brands}>
      {BRANDS.map(({ name, category }, i) => <Chip key={name} onClick={() => navigate(`/categories/${category.toLowerCase()}?brand=${encodeURIComponent(name)}`)}>{i + 1} {name}</Chip>)}
    </div>
  </section>
}
