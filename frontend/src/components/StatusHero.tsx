import type { OrderResponse } from '../api/types'
import { getScenarioCopy } from '../domain/statusCopy'
import styles from './StatusHero.module.css'

interface StatusHeroProps {
  order: OrderResponse
}

export function StatusHero({ order }: StatusHeroProps) {
  const copy = getScenarioCopy(order)
  return (
    <section className={styles.hero} aria-labelledby="status-title">
      <p className={styles.meta}>
        <span className={styles.metaDot} aria-hidden="true" />
        Статус обработки
      </p>
      <h2 id="status-title" className={styles.headline}>
        {copy.headline}
      </h2>
      <p className={styles.summary}>{copy.summary}</p>
      <div className={`${styles.action} ${styles[`action_${copy.actionKind}`]}`}>
        <p className={styles.actionTitle}>{copy.actionTitle}</p>
        <p className={styles.actionText}>{copy.actionText}</p>
      </div>
    </section>
  )
}
