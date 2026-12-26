import { useId } from 'react'
import type { DemoStatesResponse, OrderResponse } from '../api/types'
import { ChevronDownIcon } from './icons'
import styles from './DemoRail.module.css'

export interface RailError {
  message: string
  canRetry: boolean
}

interface DemoRailProps {
  states: DemoStatesResponse | null
  statesError: string | null
  selectedId: string
  order: OrderResponse | null
  isSwitching: boolean
  railError: RailError | null
  announcement: string
  onSelect: (id: string) => void
  onRetry: () => void
}

export function DemoRail({
  states,
  statesError,
  selectedId,
  order,
  isSwitching,
  railError,
  announcement,
  onSelect,
  onRetry,
}: DemoRailProps) {
  const selectId = useId()
  const descId = useId()

  let description: string
  if (statesError) {
    description = 'Список демо-состояний недоступен.'
  } else if (!states) {
    description = 'Загружаем состояния…'
  } else if (isSwitching) {
    description = 'Обновляем состояние…'
  } else {
    const shownId = order?.demo.stateId ?? selectedId
    const current = states.states.find((state) => state.id === shownId)
    description =
      current?.description ??
      'Выберите состояние, чтобы посмотреть заявку на другом этапе обработки.'
  }

  return (
    <aside className={styles.rail} aria-label="Демо-режим прототипа">
      <div className={styles.inner} aria-busy={isSwitching || undefined}>
        <p className={styles.badge}>Прототип · учебные данные</p>
        <div className={styles.control}>
          <label className={styles.label} htmlFor={selectId}>
            Демо-состояние
          </label>
          <div className={styles.selectWrap}>
            <select
              id={selectId}
              className={styles.select}
              value={selectedId}
              onChange={(event) => onSelect(event.target.value)}
              disabled={!states}
              aria-describedby={descId}
            >
              {!states && (
                <option value={selectedId}>{statesError ? 'Недоступно' : 'Загрузка…'}</option>
              )}
              {states?.states.map((state) => (
                <option key={state.id} value={state.id}>
                  {state.title}
                </option>
              ))}
            </select>
            <ChevronDownIcon className={styles.chevron} />
          </div>
        </div>
        <p id={descId} className={`${styles.description} ${isSwitching ? styles.updating : ''}`}>
          {description}
        </p>
        {railError && (
          <p className={styles.errorRow} role="alert">
            <span>{railError.message}</span>
            {railError.canRetry && (
              <button type="button" className={styles.retry} onClick={onRetry}>
                Повторить
              </button>
            )}
          </p>
        )}
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </aside>
  )
}
