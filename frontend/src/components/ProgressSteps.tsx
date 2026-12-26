import type { OrderResponse } from '../api/types'
import { getProgressSteps } from '../domain/statusCopy'
import { CheckIcon } from './icons'
import styles from './ProgressSteps.module.css'

interface ProgressStepsProps {
  order: OrderResponse
}

export function ProgressSteps({ order }: ProgressStepsProps) {
  const steps = getProgressSteps(order)
  return (
    <section className={styles.section} aria-labelledby="processing-title">
      <h2 id="processing-title" className={styles.heading}>
        Как идёт обработка
      </h2>
      <ol className={styles.steps}>
        {steps.map((step) => (
          <li
            key={step.key}
            className={`${styles.step} ${styles[step.state]}`}
            aria-current={step.state === 'current' ? 'step' : undefined}
          >
            <div className={styles.rail} aria-hidden="true">
              <span className={styles.marker}>
                {step.state === 'done' && <CheckIcon size={13} />}
              </span>
              <span className={styles.connector} />
            </div>
            <div className={styles.content}>
              <p className={styles.label}>
                {step.label}
                <span className={styles.stateWord}>{step.stateWord}</span>
              </p>
              <p className={styles.caption}>{step.caption}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  )
}
