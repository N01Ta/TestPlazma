import type { OrderResponse } from '../api/types'
import { formatKopecks } from './money'
import { POSITION_FORMS, formatIdRanges, pluralRu, positionsCount } from './plural'
import { matchedPositionsDative } from './statusCopy'

export interface TotalsCopy {
  lead: string
  note: string
  equation: string
  label: string
  /** Formatted total, or null when nothing has been evaluated yet. */
  value: string | null
  emptyText: string | null
  caption: string
}

export function getTotalsCopy(order: OrderResponse): TotalsCopy {
  const { matchedCount: matched, pendingCount: pending, totalCount: total, evaluatedKopecks } =
    order.totals
  const invoice = order.payment.invoice
  const currency = order.currency
  const pendingItems = order.items.filter((item) => item.status === 'pending')
  const pendingIds = pendingItems.map((item) => item.id)

  let lead: string
  if (pending === 0) {
    lead = `В итог вошли все ${total} ${pluralRu(total, POSITION_FORMS)}.`
  } else if (matched === 0) {
    lead = 'Пока ни одна позиция не подобрана — итог ещё не сформирован.'
  } else {
    lead = `В итог вошли ${matched} из ${total} позиций.`
  }

  let note: string
  if (pending === 0) {
    note = 'Все позиции подобраны: сумма окончательная и больше не изменится.'
  } else if (pending === 1) {
    const item = pendingItems[0]
    const tail = invoice
      ? 'Когда товар подберут, сумма увеличится, а счёт обновится.'
      : 'Когда товар подберут, сумма увеличится — он войдёт в счёт, когда его сформируем.'
    note = `Позиция ${item.id} — ${item.clientName}, ${item.quantity} ${item.unit} — ждёт подбора. Её цены пока нет, поэтому она не входит в итог. ${tail}`
  } else {
    const tail = invoice
      ? 'Когда товары подберут, сумма увеличится, а счёт обновится.'
      : 'Когда товары подберут, сумма увеличится — они войдут в счёт, когда его сформируем.'
    note = `Позиции ${formatIdRanges(pendingIds)} ждут подбора: их цены пока неизвестны, поэтому они не входят в итог. ${tail}`
  }

  const equation = `${positionsCount(matched)} в итоге + ${positionsCount(pending)} в подборе = ${positionsCount(total)} в заявке`

  let label: string
  let value: string | null
  let emptyText: string | null = null
  let caption: string
  if (matched === 0) {
    label = 'Итог'
    value = null
    emptyText = 'Пока не сформирован'
    caption = 'Цены появятся, когда подберём первые позиции.'
  } else if (!invoice) {
    label = `Сумма по ${matchedPositionsDative(matched)}`
    value = formatKopecks(evaluatedKopecks, currency)
    caption = 'Предварительная сумма · счёт ещё не выставлен'
  } else if (pending > 0) {
    label = `Итог по ${matchedPositionsDative(matched)}`
    value = formatKopecks(evaluatedKopecks, currency)
    caption = 'Счёт выставлен на подобранные позиции · итог может измениться'
  } else {
    label = `Итог по всем ${total} ${pluralRu(total, ['позиции', 'позициям', 'позициям'])}`
    value = formatKopecks(evaluatedKopecks, currency)
    caption = 'Итог окончательный · все позиции подобраны'
  }

  return { lead, note, equation, label, value, emptyText, caption }
}
