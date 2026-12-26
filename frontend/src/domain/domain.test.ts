import { describe, expect, it } from 'vitest'
import type { OrderResponse } from '../api/types'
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

describe('formatKopecks', () => {
  it('formats the base total and line amounts with non-breaking spaces', () => {
    expect(money(13_178_600)).toBe(`131${NBSP}786,00${NBSP}₽`)
    expect(money(13_678_600)).toBe(`136${NBSP}786,00${NBSP}₽`)
    expect(money(203_800)).toBe(`2${NBSP}038,00${NBSP}₽`)
    expect(money(862_100)).toBe(`8${NBSP}621,00${NBSP}₽`)
    expect(money(90_500)).toBe(`905,00${NBSP}₽`)
    expect(money(500_000)).toBe(`5${NBSP}000,00${NBSP}₽`)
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
    expect(summarizeShipping(getOrder('partial').items)).toEqual({
      groups: [
        { eta: '2-3 рабочих дня после оплаты', count: 7 },
        { eta: '5-7 рабочих дней после оплаты', count: 2 },
      ],
      pendingIds: [10],
    })
    expect(summarizeShipping(getOrder('ready').items)).toEqual({
      groups: [
        { eta: '2-3 рабочих дня после оплаты', count: 7 },
        { eta: '5-7 рабочих дней после оплаты', count: 3 },
      ],
      pendingIds: [],
    })
    expect(summarizeShipping(getOrder('sourcing').items)).toEqual({
      groups: [{ eta: '2-3 рабочих дня после оплаты', count: 4 }],
      pendingIds: [5, 6, 7, 8, 9, 10],
    })
    expect(summarizeShipping(getOrder('received').items)).toEqual({
      groups: [],
      pendingIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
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

describe('scenario copy for all seven states', () => {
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

  it('covers every state with a non-empty headline, summary and action', () => {
    for (const stateId of STATE_IDS) {
      const copy = getScenarioCopy(getOrder(stateId))
      expect(copy.headline.length).toBeGreaterThan(3)
      expect(copy.summary.length).toBeGreaterThan(20)
      expect(copy.actionTitle.length).toBeGreaterThan(3)
      expect(copy.actionText.length).toBeGreaterThan(10)
      expect(copy.afterPaymentIntro.length).toBeGreaterThan(10)
    }
  })

  it('shows empty-invoice copy only before an invoice exists', () => {
    const received = getScenarioCopy(getOrder('received'))
    expect(received.headline).toBe('Заявка получена')
    expect(received.actionKind).toBe('none')
    expect(received.slipEmptyCaption).toContain('Счёт появится')

    const sourcing = getScenarioCopy(getOrder('sourcing'))
    expect(sourcing.headline).toBe('Подбираем товары')
    expect(sourcing.summary).toContain('Уже подобрано 4 из 10 позиций')
    expect(sourcing.actionKind).toBe('none')
    expect(sourcing.slipEmptyCaption).toContain('Подобрано 4 из 10 позиций')
  })

  it('separates payment from processing in partial_paid', () => {
    const order = getOrder('partial_paid')
    const copy = getScenarioCopy(order)
    expect(copy.headline).toBe('Счёт готов, подбор продолжается')
    expect(copy.summary).toBe(
      `Счёт на ${money(13_178_600)} оплачен, но одна позиция ещё в подборе. Когда цена последней позиции появится, итог увеличится — понадобится доплата.`,
    )
    expect(copy.actionKind).toBe('none')
    expect(copy.afterPaymentIntro).toBe('Счёт на подобранные позиции оплачен. Сроки по ним:')
  })

  it('asks to pay the final invoice in ready', () => {
    const copy = getScenarioCopy(getOrder('ready'))
    expect(copy.headline).toBe('Предложение готово')
    expect(copy.summary).toBe(
      `Все 10 позиций подобраны. Итог окончательный — ${money(13_678_600)}. Счёт готов к оплате.`,
    )
    expect(copy.actionKind).toBe('required')
    expect(copy.actionTitle).toBe('Оплатите счёт')
    expect(copy.actionText).toBe('После оплаты передадим заказ на отгрузку.')
  })

  it('asks for the exact top-up amount in topup', () => {
    const copy = getScenarioCopy(getOrder('topup'))
    expect(copy.actionKind).toBe('required')
    expect(copy.actionTitle).toBe(`Доплатите ${money(500_000)}`)
    expect(copy.summary).toBe(
      `Все 10 позиций подобраны. Счёт оплачен частично: ${money(13_178_600)} из ${money(13_678_600)} — осталось доплатить ${money(500_000)}.`,
    )
    expect(copy.actionText).toBe('После доплаты передадим заказ на отгрузку.')
    expect(copy.afterPaymentIntro).toBe('Отгрузка начнётся после доплаты. Сроки по позициям:')
  })

  it('confirms payment and handover in paid', () => {
    const copy = getScenarioCopy(getOrder('paid'))
    expect(copy.actionKind).toBe('none')
    expect(copy.summary).toBe(
      `Все 10 позиций подобраны, счёт на ${money(13_678_600)} оплачен. Заказ передан на отгрузку — сроки по позициям ниже.`,
    )
    expect(copy.afterPaymentIntro).toBe('Счёт оплачен — заказ передан на отгрузку. Сроки по позициям:')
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
    expect(getSlipTotalCaption(getOrder('partial'))).toBe(
      'Итог по 9 подобранным позициям из 10 · может измениться',
    )
    expect(getSlipTotalCaption(getOrder('partial_paid'))).toBe(
      'Итог по 9 подобранным позициям из 10 · может измениться',
    )
    expect(getSlipTotalCaption(getOrder('ready'))).toBe(
      'Итог окончательный · все позиции подобраны',
    )
    expect(getSlipTotalCaption(getOrder('topup'))).toBe(
      'Итог окончательный · все позиции подобраны',
    )
    expect(getSlipTotalCaption(getOrder('received'))).toBeNull()
    expect(getSlipTotalCaption(getOrder('sourcing'))).toBeNull()

    expect(getPaymentDetail(getOrder('partial'))).toBeNull()
    expect(getPaymentDetail(getOrder('ready'))).toBeNull()
    expect(getPaymentDetail(getOrder('paid'))).toBeNull()
    expect(getPaymentDetail(getOrder('topup'))).toBe(
      `Оплачено ${money(13_178_600)} · осталось доплатить ${money(500_000)}`,
    )
  })

  it('maps processing status to the three-step progression', () => {
    expect(getProgressSteps(getOrder('received')).map((step) => step.state)).toEqual([
      'current',
      'pending',
      'pending',
    ])
    const sourcing = getProgressSteps(getOrder('sourcing'))
    expect(sourcing.map((step) => step.state)).toEqual(['done', 'current', 'pending'])
    expect(sourcing[1].caption).toContain('Подобрано 4 из 10 позиций')

    const partial = getProgressSteps(getOrder('partial'))
    expect(partial.map((step) => step.state)).toEqual(['done', 'current', 'pending'])
    expect(partial[1].caption).toBe('Подобрано 9 из 10 позиций, счёт на подобранные позиции уже готов.')
    expect(partial[2].caption).toBe('Когда подберём все позиции, итог станет окончательным.')
    expect(partial.map((step) => step.stateWord)).toEqual(['пройдено', 'сейчас', 'далее'])

    for (const stateId of ['ready', 'topup', 'paid'] as const) {
      expect(getProgressSteps(getOrder(stateId)).map((step) => step.state)).toEqual([
        'done',
        'done',
        'done',
      ])
    }
    expect(getProgressSteps(getOrder('ready'))[2].caption).toBe(
      'Итог окончательный, счёт готов к оплате.',
    )
    expect(getProgressSteps(getOrder('topup'))[2].caption).toBe(
      'Итог окончательный, осталось доплатить счёт.',
    )
    expect(getProgressSteps(getOrder('paid'))[2].caption).toBe('Итог окончательный, счёт оплачен.')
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

  it('never shows a zero total for received', () => {
    const totals = getTotalsCopy(getOrder('received'))
    expect(totals.value).toBeNull()
    expect(totals.emptyText).toBe('Пока не сформирован')
    expect(totals.label).toBe('Итог')
    expect(totals.lead).toBe('Пока ни одна позиция не подобрана — итог ещё не сформирован.')
    expect(totals.note).toContain('Позиции 1–10 ждут подбора')
    expect(totals.note).toContain('войдут в счёт')
    expect(JSON.stringify(totals)).not.toContain('0,00')
  })

  it('shows a preliminary sum before the first invoice', () => {
    const totals = getTotalsCopy(getOrder('sourcing'))
    expect(totals.lead).toBe('В итог вошли 4 из 10 позиций.')
    expect(totals.note).toContain('Позиции 5–10 ждут подбора')
    expect(totals.equation).toBe(
      '4 позиции в итоге + 6 позиций в подборе = 10 позиций в заявке',
    )
    expect(totals.label).toBe('Сумма по 4 подобранным позициям')
    expect(totals.value).toBe(money(5_473_400))
    expect(totals.caption).toBe('Предварительная сумма · счёт ещё не выставлен')
  })

  it('marks the total as final once every position is matched', () => {
    for (const stateId of ['ready', 'topup', 'paid'] as const) {
      const totals = getTotalsCopy(getOrder(stateId))
      expect(totals.lead).toBe('В итог вошли все 10 позиций.')
      expect(totals.note).toBe(
        'Все позиции подобраны: сумма окончательная и больше не изменится.',
      )
      expect(totals.equation).toBe(
        '10 позиций в итоге + 0 позиций в подборе = 10 позиций в заявке',
      )
      expect(totals.label).toBe('Итог по всем 10 позициям')
      expect(totals.value).toBe(money(13_678_600))
      expect(totals.caption).toBe('Итог окончательный · все позиции подобраны')
    }
  })
})

describe('items summary', () => {
  it('summarises counts for each state', () => {
    expect(getItemsSummary(getOrder('partial'))).toBe('10 позиций · 9 подобрано · 1 ждёт подбора')
    expect(getItemsSummary(getOrder('sourcing'))).toBe('10 позиций · 4 подобраны · 6 ждут подбора')
    expect(getItemsSummary(getOrder('received'))).toBe('10 позиций · 10 ждут подбора')
    expect(getItemsSummary(getOrder('ready'))).toBe('10 позиций · все подобраны')
  })
})
