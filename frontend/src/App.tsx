import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { ApiError, fetchAppConfig, isAbortError } from './api/client'
import type { AppConfig } from './api/types'
import { ErrorState, LoadingState } from './components/States'
import { OrderPage } from './pages/OrderPage'
import styles from './App.module.css'

export default function App() {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    fetchAppConfig(controller.signal)
      .then((data) => {
        if (!active) return
        setConfig(data)
        setError(null)
      })
      .catch((err: unknown) => {
        if (!active || isAbortError(err)) return
        setError(
          err instanceof ApiError
            ? err
            : new ApiError(0, 'unknown_error', 'Не удалось загрузить настройки приложения'),
        )
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [attempt])

  if (!config) {
    return (
      <main className={styles.gate}>
        <div className={styles.card}>
          {error ? (
            <ErrorState
              title="Не удалось загрузить приложение"
              text="Проверьте соединение и попробуйте ещё раз."
              actionLabel="Повторить"
              onRetry={() => setAttempt((value) => value + 1)}
            />
          ) : (
            <LoadingState />
          )}
        </div>
      </main>
    )
  }

  const orderPath = `/orders/${encodeURIComponent(config.orderNumber)}`

  return (
    <Routes>
      <Route path="/" element={<Navigate to={orderPath} replace />} />
      <Route path="/orders/:number" element={<OrderPage config={config} />} />
      <Route path="*" element={<Navigate to={orderPath} replace />} />
    </Routes>
  )
}
