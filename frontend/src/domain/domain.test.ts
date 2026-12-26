import { describe, expect, it } from 'vitest'
import type { OrderItem, OrderResponse } from '../api/types'
import { getOrder, STATE_IDS } from '../test/fixtures'
import { getItemsSummary } from './items'
import { formatKopecks } from './money'
import { formatIdRanges, pluralRu, positionsCount } from './plural'
import { perUnitLabel, splitEta, summarizeShipping } from './shipping'
import {
  getPaymentDetail,
  getProgressSteps,
  getScenarioCopy,
  getSlipTotalCaption,
} from './statusCopy'
import { getTotalsCopy } from './totalsCopy'

const NBSP = '\u00A0'
const money = (kopecks: number) => formatKopecks(kopecks)

function makePending(item: OrderItem): OrderItem {
  return {
    ...item,
    status: 'pending',
    supplierName: null,
    supplierSku: null,
    unitPriceKopecks: null,
    lineTotalKopecks: null,
    shippingEta: null,
  }
}

/** Synthetic orders for lifecycle branches that are not part of the educational demo data. */
function syntheticReceived(): OrderResponse {
  const base = getOrder('partial')
  return {
    ...base,
    processing: { status: 'received', matchedCount: 0, totalCount: 10, pendingCount: 10 },
    payment: { status: 'not_billed', invoice: null },
    items: base.items.map(makePending),
    totals: {
      evaluatedKopecks: 0,
      matchedCount: 0,
      totalCount: 10,
      pendingCount: 10,
      isFinal: false,
      mayChange: true,
    },
    demo: { stateId: 'received', isDefault: false, isDemo: true },
  }
}

function syntheticSourcing(): OrderResponse {
  const base = getOrder('partial')
  return {
    ...base,
    processing: { status: 'sourcing', matchedCount: 4, totalCount: 10, pendingCount: 6 },
    payment: { status: 'not_billed', invoice: null },
    items: base.items.map((item) => (item.id <= 4 ? item : makePending(item))),
    totals: {
      evaluatedKopecks: 5_473_400,
      matchedCount: 4,
      totalCount: 10,
      pendingCount: 6,
      isFinal: false,
      mayChange: true,
    },
    demo: { stateId: 'sourcing', isDefault: false, isDemo: true },
  }
}

function syntheticOfferReady(): OrderResponse {
  const base = getOrder('partial')
  const invoice = base.payment.invoice!
  return {
    ...base,
    processing: { status: 'offer_ready', matchedCount: 10, totalCount: 10, pendingCount: 0 },
    payment: { status: 'unpaid', invoice: { ...invoice, isFinal: true } },
    totals: {
      evaluatedKopecks: 13_178_600,
      matchedCount: 10,
      totalCount: 10,
      pendingCount: 0,
      isFinal: true,
      mayChange: false,
    },
    demo: { stateId: 'ready', isDefault: false, isDemo: true },
  }
}

describe('formatKopecks', () => {
  it('formats the base total and line amounts with non-breaking spaces', () => {
    expect(money(13_178_600)).toBe(`131${NBSP}786,00${NBSP}₽`)
    expect(money(203_800)).toBe(`2${NBSP}038,00${NBSP}₽`)
    expect(money(862_100)).toBe(`8${NBSP}621,00${NBSP}₽`)
    expect(money(90_500)).toBe(`905,00${NBSP}₽`)
    expect(money(5_000_000)).toBe(`50${NBSP}000,00${NBSP}₽`)
    expect(money(8_178_600)).toBe(`81${NBSP}786,00${NBSP}₽`)
  })

  it('rejects fractional kopecks instead of silently rounding floats', () => {
    expect(() => formatKopecks(10.5)).toThrow(RangeError)
    expect(() => formatKopecks(Number.NaN)).toThrow(RangeError)
  })

  it('handles zero and negative values', () => {
    expect(money(0)).toBe(`0,00${NBSP}₽`)
    expect(money(-100)).toBe(`−1,00${NBSP}₽`)
  })

  it('uses the currency from the order instead of hardcoding rubles', () => {
    expect(formatKopecks(13_178_600, 'EUR')).toBe(`131${NBSP}786,00${NBSP}€`)
    expect(formatKopecks(13_178_600, 'USD')).toBe(`131${NBSP}786,00${NBSP}$`)
    expect(formatKopecks(13_178_600, 'KZT')).toBe(`131${NBSP}786,00${NBSP}KZT`)
  })

  it('never contains a breakable space', () => {
    const formatted = money(13_178_600)
    expect(formatted).not.toContain(' ')
    expect(formatted).toContain(NBSP)
    expect(formatted.match(/\u00A0/g)).toHaveLength(2)
  })
})

describe('pluralRu and ranges', () => {
  it('declines позиция for Russian numerals', () => {
    expect(pluralRu(1, ['позиция', 'позиции', 'позиций'])).toBe('позиция')
    expect(pluralRu(2, ['позиция', 'позиции', 'позиций'])).toBe('позиции')
    expect(pluralRu(4, ['позиция', 'позиции', 'позиций'])).toBe('позиции')
    expect(pluralRu(5, ['позиция', 'позиции', 'позиций'])).toBe('позиций')
    expect(pluralRu(11, ['позиция', 'позиции', 'позиций'])).toBe('позиций')
    expect(pluralRu(12, ['позиция', 'позиции', 'позиций'])).toBe('позиций')
    expect(pluralRu(21, ['позиция', 'позиции', 'позиций'])).toBe('позиция')
    expect(pluralRu(22, ['позиция', 'позиции', 'позиций'])).toBe('позиции')
    expect(pluralRu(0, ['позиция', 'позиции', 'позиций'])).toBe('позиций')
    expect(positionsCount(9)).toBe('9 позиций')
  })

  it('formats id lists into compact ranges', () => {
    expect(formatIdRanges([1, 2, 3, 5, 6, 10])).toBe('1–3, 5, 6, 10')
    expect(formatIdRanges([5, 6, 7, 8, 9, 10])).toBe('5–10')
    expect(formatIdRanges([10])).toBe('10')
    expect(formatIdRanges([1, 2])).toBe('1, 2')
    expect(formatIdRanges([3, 1, 2])).toBe('1–3')
    expect(formatIdRanges([])).toBe('')
  })
})

describe('shipping helpers', () => {
  it('groups matched positions by their exact ETA and separates pending ones', () => {
    for (const stateId of STATE_IDS) {
      expect(summarizeShipping(getOrder(stateId).items)).toEqual({
        groups: [
          { eta: '2-3 рабочих дня после оплаты', count: 7 },
          { eta: '5-7 рабочих дней после оплаты', count: 2 },
        ],
        pendingIds: [10],
      })
    }
    expect(summarizeShipping(syntheticReceived().items)).toEqual({
      groups: [],
      pendingIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    })
    expect(summarizeShipping(syntheticSourcing().items)).toEqual({
      groups: [{ eta: '2-3 рабочих дня после оплаты', count: 4 }],
      pendingIds: [5, 6, 7, 8, 9, 10],
    })
  })

  it('splits the ETA into a main phrase and a quiet tail', () => {
    expect(splitEta('2-3 рабочих дня после оплаты')).toEqual({
      main: '2-3 рабочих дня',
      tail: 'после оплаты',
    })
    expect(splitEta('5-7 рабочих дней после оплаты')).toEqual({
      main: '5-7 рабочих дней',
      tail: 'после оплаты',
    })
    expect(splitEta('завтра')).toEqual({ main: 'завтра', tail: null })
    expect(perUnitLabel('шт.')).toBe('за шт.')
  })
})

describe('scenario copy for demo states', () => {
  it('describes the base state exactly', () => {
    const order = getOrder('partial')
    const copy = getScenarioCopy(order)
    expect(copy.headline).toBe('Счёт готов, подбор продолжается')
    expect(copy.summary).toBe(
      '9 из 10 позиций подобраны и включены в счёт. Последняя позиция ещё в подборе — итог может измениться.',
    )
    expect(copy.actionKind).toBe('optional')
    expect(copy.actionTitle).toBe('Можно оплатить уже сейчас')
    expect(copy.actionText).toBe(
      'Оплатите счёт — или дождитесь, пока подберут последнюю позицию: тогда итог станет окончательным.',
    )
    expect(copy.slipEmptyCaption).toBeNull()
    expect(copy.afterPaymentIntro).toBe('Отгрузка начнётся после оплаты счёта. Сроки по позициям:')
  })

  it('covers every demo state with a non-empty headline, summary and action', () => {
    for (const stateId of STATE_IDS) {
      const copy = getScenarioCopy(getOrder(stateId))
      expect(copy.headline).toBe('Счёт готов, подбор продолжается')
      expect(copy.summary.length).toBeGreaterThan(20)
      expect(copy.actionTitle.length).toBeGreaterThan(3)
      expect(copy.actionText.length).toBeGreaterThan(10)
      expect(copy.afterPaymentIntro.length).toBeGreaterThan(10)
    }
  })

  it('describes partial payment while sourcing continues', () => {
    const copy = getScenarioCopy(getOrder('partial_partial'))
    expect(copy.summary).toBe(
      `Счёт на ${money(13_178_600)} оплачен частично: ${money(5_000_000)} из ${money(13_178_600)}. Последняя позиция ещё в подборе — итог может измениться.`,
    )
    expect(copy.actionKind).toBe('optional')
    expect(copy.actionTitle).toBe(`Доплатите ${money(8_178_600)}`)
    expect(copy.actionText).toBe(
      'Или дождитесь, пока подберут последнюю позицию: тогда итог и сумма к доплате обновятся.',
    )
    expect(copy.afterPaymentIntro).toBe('Отгрузка начнётся после полной оплаты счёта. Сроки по позициям:')
  })

  it('separates payment from processing in partial_paid', () => {
    const copy = getScenarioCopy(getOrder('partial_paid'))
    expect(copy.headline).toBe('Счёт готов, подбор продолжается')
    expect(copy.summary).toBe(
      `Счёт на ${money(13_178_600)} оплачен, но одна позиция ещё в подборе. Когда цена последней позиции появится, итог увеличится — понадобится доплата.`,
    )
    expect(copy.actionKind).toBe('none')
    expect(copy.afterPaymentIntro).toBe('Счёт на подобранные позиции оплачен. Сроки по ним:')
  })

  it('keeps copy for lifecycle branches that can be enabled with data only', () => {
    const received = getScenarioCopy(syntheticReceived())
    expect(received.headline).toBe('Заявка получена')
    expect(received.actionKind).toBe('none')
    expect(received.slipEmptyCaption).toContain('Счёт появится')

    const sourcing = getScenarioCopy(syntheticSourcing())
    expect(sourcing.headline).toBe('Подбираем товары')
    expect(sourcing.summary).toContain('Уже подобрано 4 из 10 позиций')
    expect(sourcing.actionKind).toBe('none')

    const ready = getScenarioCopy(syntheticOfferReady())
    expect(ready.headline).toBe('Предложение готово')
    expect(ready.summary).toBe(
      `Все 10 позиций подобраны. Итог окончательный — ${money(13_178_600)}. Счёт готов к оплате.`,
    )
    expect(ready.actionKind).toBe('required')
    expect(ready.actionTitle).toBe('Оплатите счёт')
    expect(ready.actionText).toBe('После оплаты передадим заказ на отгрузку.')
  })

  it('falls back gracefully for combinations missing from demo data', () => {
    const odd: OrderResponse = {
      ...getOrder('partial'),
      payment: { status: 'not_billed', invoice: null },
    }
    const copy = getScenarioCopy(odd)
    expect(copy.headline).toBe('Счёт готов, подбор продолжается')
    expect(copy.actionKind).toBe('none')
    expect(copy.summary).toContain('Подобрано 9 из 10 позиций')
  })
})

describe('slip and progress helpers', () => {
  it('builds the amount caption and payment detail', () => {
    for (const stateId of STATE_IDS) {
      expect(getSlipTotalCaption(getOrder(stateId))).toBe(
        'Итог по 9 подобранным позициям из 10 · может измениться',
      )
    }
    expect(getSlipTotalCaption(syntheticReceived())).toBeNull()
    expect(getSlipTotalCaption(syntheticOfferReady())).toBe(
      'Итог окончательный · все позиции подобраны',
    )

    expect(getPaymentDetail(getOrder('partial'))).toBeNull()
    expect(getPaymentDetail(getOrder('partial_paid'))).toBeNull()
    expect(getPaymentDetail(getOrder('partial_partial'))).toBe(
      `Оплачено ${money(5_000_000)} · осталось доплатить ${money(8_178_600)}`,
    )
  })

  it('maps processing status to the three-step progression', () => {
    for (const stateId of STATE_IDS) {
      const steps = getProgressSteps(getOrder(stateId))
      expect(steps.map((step) => step.state)).toEqual(['done', 'current', 'pending'])
      expect(steps[1].caption).toBe(
        'Подобрано 9 из 10 позиций, счёт на подобранные позиции уже готов.',
      )
      expect(steps[2].caption).toBe('Когда подберём все позиции, итог станет окончательным.')
      expect(steps.map((step) => step.stateWord)).toEqual(['пройдено', 'сейчас', 'далее'])
    }

    expect(getProgressSteps(syntheticReceived()).map((step) => step.state)).toEqual([
      'current',
      'pending',
      'pending',
    ])
    const sourcing = getProgressSteps(syntheticSourcing())
    expect(sourcing.map((step) => step.state)).toEqual(['done', 'current', 'pending'])
    expect(sourcing[1].caption).toBe('Подобрано 4 из 10 позиций, счёт ещё не выставлен.')

    const ready = getProgressSteps(syntheticOfferReady())
    expect(ready.map((step) => step.state)).toEqual(['done', 'done', 'done'])
    expect(ready[2].caption).toBe('Итог окончательный, счёт готов к оплате.')
  })
})

describe('totals copy', () => {
  it('explains the base total and the pending position', () => {
    const totals = getTotalsCopy(getOrder('partial'))
    expect(totals.lead).toBe('В итог вошли 9 из 10 позиций.')
    expect(totals.note).toBe(
      'Позиция 10 — Тройник DN160/110 45°, 4 шт. — ждёт подбора. Её цены пока нет, поэтому она не входит в итог. Когда товар подберут, сумма увеличится, а счёт обновится.',
    )
    expect(totals.equation).toBe(
      '9 позиций в итоге + 1 позиция в подборе = 10 позиций в заявке',
    )
    expect(totals.label).toBe('Итог по 9 подобранным позициям')
    expect(totals.value).toBe(money(13_178_600))
    expect(totals.caption).toBe('Счёт выставлен на подобранные позиции · итог может измениться')
  })

  it('keeps the same preliminary total for every payment state of the base data', () => {
    for (const stateId of STATE_IDS) {
      const totals = getTotalsCopy(getOrder(stateId))
      expect(totals.lead).toBe('В итог вошли 9 из 10 позиций.')
      expect(totals.label).toBe('Итог по 9 подобранным позициям')
      expect(totals.value).toBe(money(13_178_600))
      expect(totals.caption).toBe('Счёт выставлен на подобранные позиции · итог может измениться')
      expect(totals.note).toContain('Когда товар подберут, сумма увеличится, а счёт обновится.')
    }
  })

  it('never shows a zero total for received', () => {
    const totals = getTotalsCopy(syntheticReceived())
    expect(totals.value).toBeNull()
    expect(totals.emptyText).toBe('Пока не сформирован')
    expect(totals.label).toBe('Итог')
    expect(totals.lead).toBe('Пока ни одна позиция не подобрана — итог ещё не сформирован.')
    expect(totals.note).toContain('Позиции 1–10 ждут подбора')
    expect(totals.note).toContain('войдут в счёт')
    expect(JSON.stringify(totals)).not.toContain('0,00')
  })

  it('shows a preliminary sum before the first invoice', () => {
    const totals = getTotalsCopy(syntheticSourcing())
    expect(totals.lead).toBe('В итог вошли 4 из 10 позиций.')
    expect(totals.note).toContain('Позиции 5–10 ждут подбора')
    expect(totals.equation).toBe(
      '4 позиции в итоге + 6 позиций в подборе = 10 позиций в заявке',
    )
    expect(totals.label).toBe('Сумма по 4 подобранным позициям')
    expect(totals.value).toBe(money(5_473_400))
    expect(totals.caption).toBe('Предварительная сумма · счёт ещё не выставлен')
  })

  it('marks the total as final in the offer_ready branch', () => {
    const totals = getTotalsCopy(syntheticOfferReady())
    expect(totals.lead).toBe('В итог вошли все 10 позиций.')
    expect(totals.note).toBe('Все позиции подобраны: сумма окончательная и больше не изменится.')
    expect(totals.label).toBe('Итог по всем 10 позициям')
    expect(totals.value).toBe(money(13_178_600))
    expect(totals.caption).toBe('Итог окончательный · все позиции подобраны')
  })
})

describe('items summary', () => {
  it('summarises counts for the demo states', () => {
    for (const stateId of STATE_IDS) {
      expect(getItemsSummary(getOrder(stateId))).toBe('10 позиций · 9 подобрано · 1 ждёт подбора')
    }
    expect(getItemsSummary(syntheticSourcing())).toBe('10 позиций · 4 подобраны · 6 ждут подбора')
    expect(getItemsSummary(syntheticReceived())).toBe('10 позиций · 10 ждут подбора')
  })
})
