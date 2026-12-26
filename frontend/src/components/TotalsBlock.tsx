import type { OrderResponse } from '../api/types'
import { getTotalsCopy } from '../domain/totalsCopy'
import styles from './TotalsBlock.module.css'

interface TotalsBlockProps {
  order: OrderResponse
}

export function TotalsBlock({ order }: TotalsBlockProps) {
  const copy = getTotalsCopy(order)
  return (
    <section className={styles.section} aria-labelledby="totals-title">
      <div className={styles.explain}>
        <h2 id="totals-title" className={styles.title}>
          Итог заявки
        </h2>
        <p className={styles.lead}>{copy.lead}</p>
        <p className={styles.note}>{copy.note}</p>
        <p className={styles.equation}>{copy.equation}</p>
      </div>
      <div className={styles.totalBox}>
        <p className={styles.totalLabel}>{copy.label}</p>
        {copy.value ? (
          <p className={styles.totalValue}>{copy.value}</p>
        ) : (
          <p className={styles.totalEmpty}>{copy.emptyText}</p>
        )}
        <p className={styles.totalCaption}>{copy.caption}</p>
      </div>
    </section>
  )
}
