import { Link } from 'react-router-dom'
import styles from './States.module.css'

export function LoadingState() {
  return (
    <div className={styles.state} role="status" aria-live="polite">
      <h1 className={styles.title}>Загружаем заявку…</h1>
      <p className={styles.text}>Секунду — показываем актуальные данные.</p>
    </div>
  )
}

interface ErrorStateProps {
  title: string
  text: string
  actionLabel?: string
  actionTo?: string
  onRetry?: () => void
}

export function ErrorState({ title, text, actionLabel, actionTo, onRetry }: ErrorStateProps) {
  return (
    <div className={styles.state} role="alert">
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.text}>{text}</p>
      {actionLabel && actionTo && (
        <Link className={styles.action} to={actionTo}>
          {actionLabel}
        </Link>
      )}
      {actionLabel && onRetry && (
        <button type="button" className={styles.action} onClick={onRetry}>
          {actionLabel}
        </button>
      )}
    </div>
  )
}
