import type { OrderResponse } from '../api/types'
import { getScenarioCopy } from '../domain/statusCopy'
import styles from './ActionNote.module.css'

interface ActionNoteProps {
  order: OrderResponse
}

/** "Что нужно от вас" — sits right under the invoice stub on phones and under the status summary on desktop. */
export function ActionNote({ order }: ActionNoteProps) {
  const copy = getScenarioCopy(order)
  return (
    <div className={`${styles.action} ${styles[`action_${copy.actionKind}`]}`}>
      <p className={styles.actionTitle}>{copy.actionTitle}</p>
      <p className={styles.actionText}>{copy.actionText}</p>
    </div>
  )
}
