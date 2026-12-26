import type { OrderResponse } from '../api/types'
import { POSITION_FORMS, pluralRu, positionsCount } from '../domain/plural'
import { summarizeShipping } from '../domain/shipping'
import { getScenarioCopy } from '../domain/statusCopy'
import styles from './AfterPayment.module.css'

interface AfterPaymentProps {
  order: OrderResponse
}

export function AfterPayment({ order }: AfterPaymentProps) {
  const copy = getScenarioCopy(order)
  const { groups, pendingIds } = summarizeShipping(order.items)
  const hasGroups = groups.length > 0

  return (
    <section className={styles.section} aria-labelledby="after-payment-title">
      <h2 id="after-payment-title" className={styles.heading}>
        После оплаты
      </h2>
      <div className={styles.panel}>
        <div className={`${styles.layout} ${hasGroups ? '' : styles.layoutSingle}`}>
          <p className={styles.intro}>{copy.afterPaymentIntro}</p>
          {hasGroups && (
            <dl className={styles.groups}>
              {groups.map((group) => (
                <div key={group.eta} className={styles.group}>
                  <dt className={styles.count}>
                    {group.count} {pluralRu(group.count, POSITION_FORMS)}
                  </dt>
                  <dd className={styles.eta}>{group.eta}</dd>
                </div>
              ))}
              {pendingIds.length > 0 && (
                <div className={`${styles.group} ${styles.pendingGroup}`}>
                  <dt className={styles.count}>
                    {pendingIds.length === 1
                      ? `Позиция ${pendingIds[0]}`
                      : `Ещё ${positionsCount(pendingIds.length)}`}
                  </dt>
                  <dd className={styles.eta}>
                    {pendingIds.length === 1
                      ? 'срок отгрузки появится после подбора'
                      : 'сроки появятся после подбора'}
                  </dd>
                </div>
              )}
            </dl>
          )}
        </div>
      </div>
    </section>
  )
}
