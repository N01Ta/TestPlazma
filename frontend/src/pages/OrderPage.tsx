import { useEffect, useState, type ReactNode } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { ApiError, fetchDemoStates, fetchOrder, isAbortError } from '../api/client'
import type { AppConfig, DemoStatesResponse, OrderResponse } from '../api/types'
import { ActionNote } from '../components/ActionNote'
import { AfterPayment } from '../components/AfterPayment'
import { DemoRail, type RailError } from '../components/DemoRail'
import { PayerDetails } from '../components/PayerDetails'
import { PaymentSlip } from '../components/PaymentSlip'
import { PositionsTable } from '../components/PositionsTable'
import { ProgressSteps } from '../components/ProgressSteps'
import { ErrorState, LoadingState } from '../components/States'
import { StatusHero } from '../components/StatusHero'
import { TotalsBlock } from '../components/TotalsBlock'
import styles from './OrderPage.module.css'

interface LoadResult {
  key: string
  order: OrderResponse | null
  error: ApiError | null
}

function requestKey(number: string, stateParam: string | undefined, attempt: number): string {
  return `${number}|${stateParam ?? ''}|${attempt}`
}

function OrderErrorScreen({
  error,
  number,
  config,
  onRetry,
}: {
  error: ApiError
  number: string
  config: AppConfig
  onRetry: () => void
}) {
  const knownOrderPath = `/orders/${encodeURIComponent(config.orderNumber)}`
  if (error.code === 'order_not_found') {
    return (
      <ErrorState
        title="Заявка не найдена"
        text={`В прототипе открыта только заявка №${config.orderNumber}. Проверьте номер или откройте её.`}
        actionLabel={`Открыть заявку №${config.orderNumber}`}
        actionTo={knownOrderPath}
      />
    )
  }
  if (error.code === 'state_not_found') {
    return (
      <ErrorState
        title="Демо-состояние не найдено"
        text="Такого состояния нет среди демо-сценариев. Откройте базовое состояние или выберите другое в полосе сверху."
        actionLabel="Открыть базовое состояние"
        actionTo={`/orders/${encodeURIComponent(number)}`}
      />
    )
  }
  return (
    <ErrorState
      title="Не удалось загрузить заявку"
      text="Проверьте соединение и попробуйте ещё раз."
      actionLabel="Повторить"
      onRetry={onRetry}
    />
  )
}

export function OrderPage({ config }: { config: AppConfig }) {
  const { number = '' } = useParams<{ number: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const rawStateParam = searchParams.get('state') ?? undefined
  const stateParam = config.demoMode ? rawStateParam : undefined

  const [attempt, setAttempt] = useState(0)
  const [states, setStates] = useState<DemoStatesResponse | null>(null)
  const [statesError, setStatesError] = useState<string | null>(null)
  const [result, setResult] = useState<LoadResult | null>(null)

  const currentKey = requestKey(number, stateParam, attempt)
  const settled = result?.key === currentKey
  const displayedOrder = result?.order && result.order.number === number ? result.order : null
  const errorForCurrent = settled ? (result?.error ?? null) : null
  const isSwitching = !settled && displayedOrder !== null
  const isInitialLoading = !settled && displayedOrder === null

  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const key = requestKey(number, stateParam, attempt)

    fetchOrder(number, stateParam, controller.signal)
      .then((data) => {
        if (!active) return
        setResult({ key, order: data, error: null })
      })
      .catch((err: unknown) => {
        if (!active || isAbortError(err)) return
        const apiError =
          err instanceof ApiError
            ? err
            : new ApiError(0, 'unknown_error', 'Не удалось загрузить заявку')
        setResult((previous) => ({
          key,
          order:
            previous?.order && previous.order.number === number ? previous.order : null,
          error: apiError,
        }))
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [number, stateParam, attempt])

  useEffect(() => {
    if (!config.demoMode) return
    const controller = new AbortController()
    fetchDemoStates(controller.signal)
      .then((data) => {
        setStates(data)
        setStatesError(null)
      })
      .catch((err: unknown) => {
        if (isAbortError(err)) return
        setStatesError('Не удалось загрузить список демо-состояний.')
      })
    return () => controller.abort()
  }, [attempt, config.demoMode])

  useEffect(() => {
    document.title = displayedOrder
      ? `Заявка №${displayedOrder.number} — ${config.appName}`
      : config.appName
  }, [displayedOrder, config.appName])

  const stateParamIsValid = Boolean(states?.states.some((state) => state.id === stateParam))
  const selectedId =
    stateParamIsValid && !errorForCurrent && stateParam
      ? stateParam
      : (displayedOrder?.demo.stateId ?? states?.default ?? config.defaultStateId)

  const handleSelectState = (id: string) => {
    if (!config.demoMode || !states) return
    const next = new URLSearchParams(searchParams)
    if (id === states.default) next.delete('state')
    else next.set('state', id)
    setSearchParams(next)
  }

  const handleRetry = () => {
    setAttempt((value) => value + 1)
  }

  let railError: RailError | null = null
  if (config.demoMode) {
    if (errorForCurrent && displayedOrder) {
      railError =
        errorForCurrent.code === 'state_not_found' || errorForCurrent.code === 'demo_disabled'
          ? { message: 'Такого демо-состояния нет — показано предыдущее.', canRetry: false }
          : { message: 'Не удалось обновить состояние. Показано предыдущее.', canRetry: true }
    } else if (statesError) {
      railError = { message: statesError, canRetry: true }
    }
  }

  const stateTitle = displayedOrder
    ? (states?.states.find((state) => state.id === displayedOrder.demo.stateId)?.title ??
      displayedOrder.demo.stateId)
    : ''
  const announcement = config.demoMode && displayedOrder ? `Показано состояние: ${stateTitle}` : ''

  let content: ReactNode
  if (displayedOrder) {
    content = (
      <article
        key={`${displayedOrder.number}:${displayedOrder.demo.stateId}`}
        className={`${styles.sheet} ${isSwitching ? styles.sheetSwitching : ''}`}
        aria-labelledby="order-title"
        aria-busy={isSwitching || undefined}
      >
        <header className={styles.header}>
          <div>
            <p className={styles.kicker}>Кабинет покупателя</p>
            <h1 id="order-title" className={styles.title}>
              Заявка №{displayedOrder.number}
            </h1>
          </div>
          <p className={styles.headerMeta}>
            Плательщик: <span>{displayedOrder.payer.name}</span>
          </p>
        </header>
        <div className={styles.hero}>
          <StatusHero order={displayedOrder} />
          <PaymentSlip order={displayedOrder} />
          <ActionNote order={displayedOrder} />
        </div>
        <ProgressSteps order={displayedOrder} />
        <PositionsTable order={displayedOrder} />
        <TotalsBlock order={displayedOrder} />
        <AfterPayment order={displayedOrder} />
        <PayerDetails order={displayedOrder} />
      </article>
    )
  } else if (isInitialLoading) {
    content = (
      <article className={styles.sheet}>
        <LoadingState />
      </article>
    )
  } else if (errorForCurrent) {
    content = (
      <article className={styles.sheet}>
        <OrderErrorScreen
          error={errorForCurrent}
          number={number}
          config={config}
          onRetry={handleRetry}
        />
      </article>
    )
  } else {
    content = (
      <article className={styles.sheet}>
        <LoadingState />
      </article>
    )
  }

  return (
    <div className={styles.app}>
      <a className="skip-link" href="#main-content">
        К содержанию
      </a>
      {config.demoMode && (
        <DemoRail
          states={states}
          statesError={statesError}
          selectedId={selectedId}
          order={displayedOrder}
          isSwitching={isSwitching}
          railError={railError}
          announcement={announcement}
          onSelect={handleSelectState}
          onRetry={handleRetry}
        />
      )}
      <main id="main-content" className={styles.main}>
        {content}
      </main>
      <footer className={styles.siteFooter}>
        <p>
          {config.appName}. Учебный прототип: все реквизиты, товары, суммы и документы —
          учебные; счёт не предназначен для оплаты.
        </p>
        {config.repoUrl && (
          <p>
            <a href={config.repoUrl} target="_blank" rel="noreferrer">
              Исходный код на GitHub
            </a>
          </p>
        )}
      </footer>
    </div>
  )
}
