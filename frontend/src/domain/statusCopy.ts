import type { OrderResponse, PaymentStatus, ProcessingStatus } from '../api/types'
import { formatKopecks } from './money'
import { POSITION_FORMS, pluralRu } from './plural'

export type ActionKind = 'none' | 'optional' | 'required'

export interface ScenarioCopy {
  headline: string
  summary: string
  actionKind: ActionKind
  actionTitle: string
  actionText: string
  /** Copy for the dark invoice stub when no invoice has been issued yet. */
  slipEmptyCaption: string | null
  afterPaymentIntro: string
}

export const PROCESSING_LABELS: Record<ProcessingStatus, string> = {
  received: 'Заявка получена',
  sourcing: 'Подбираем товары',
  partial_offer: 'Счёт готов, подбор продолжается',
  offer_ready: 'Предложение готово',
}

export const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  not_billed: 'Счёт ещё не выставлен',
  unpaid: 'Не оплачен',
  partial: 'Оплачено частично',
  paid: 'Счёт оплачен',
}

/** "9 подобранным позициям" (dative, used after «по»). */
export function matchedPositionsDative(count: number): string {
  return `${count} ${pluralRu(count, ['подобранной позиции', 'подобранным позициям', 'подобранным позициям'])}`
}

function pendingClause(pending: number): string {
  if (pending === 1) return 'Последняя позиция ещё в подборе'
  return `Ещё ${pending} ${pluralRu(pending, POSITION_FORMS)} в подборе`
}

export function getScenarioCopy(order: OrderResponse): ScenarioCopy {
  const { status, matchedCount: matched, totalCount: total, pendingCount: pending } = order.processing
  const payment = order.payment.status
  const invoice = order.payment.invoice
  const currency = order.currency
  const amount = invoice ? formatKopecks(invoice.amountKopecks, currency) : ''

  if (status === 'received') {
    return {
      headline: PROCESSING_LABELS.received,
      summary:
        'Заявка поступила в обработку. Специалист ещё не начал подбор товаров — счёт появится, когда будет что оплатить.',
      actionKind: 'none',
      actionTitle: 'От вас ничего не требуется',
      actionText: 'Подберём товары поставщиков и подготовим предложение со счётом.',
      slipEmptyCaption:
        'Заявка только поступила. Счёт появится после подбора товаров и формирования предложения.',
      afterPaymentIntro:
        'Сроки отгрузки появятся, когда подберём товары и сформируем предложение.',
    }
  }

  if (status === 'sourcing') {
    return {
      headline: PROCESSING_LABELS.sourcing,
      summary: `Подбираем товары поставщиков. Уже подобрано ${matched} из ${total} позиций — счёт ещё не выставлен.`,
      actionKind: 'none',
      actionTitle: 'От вас ничего не требуется',
      actionText: 'Продолжим подбор и подготовим предложение со счётом.',
      slipEmptyCaption: `Подобрано ${matched} из ${total} позиций. Счёт появится, когда сформируем предложение.`,
      afterPaymentIntro: 'Отгрузка начнётся после оплаты счёта. Сроки уже подобранных позиций:',
    }
  }

  if (status === 'partial_offer') {
    if (payment === 'paid' && invoice) {
      const pendingNoun = pending === 1 ? 'одна позиция ещё в подборе' : `${pending} ${pluralRu(pending, POSITION_FORMS)} ещё в подборе`
      const pendingGenitive = pending === 1 ? 'последней позиции' : 'оставшихся позиций'
      return {
        headline: PROCESSING_LABELS.partial_offer,
        summary: `Счёт на ${amount} оплачен, но ${pendingNoun}. Когда цена ${pendingGenitive} появится, итог увеличится — понадобится доплата.`,
        actionKind: 'none',
        actionTitle: 'От вас ничего не требуется',
        actionText: `Ждём, пока подберут ${pending === 1 ? 'последнюю позицию' : 'оставшиеся позиции'}. После этого итог и счёт обновятся.`,
        slipEmptyCaption: null,
        afterPaymentIntro: 'Счёт на подобранные позиции оплачен. Сроки по ним:',
      }
    }
    if (payment === 'partial' && invoice) {
      return {
        headline: PROCESSING_LABELS.partial_offer,
        summary: `Счёт на ${amount} оплачен частично: ${formatKopecks(invoice.paidKopecks, currency)} из ${amount}. ${pendingClause(pending)} — итог может измениться.`,
        actionKind: 'optional',
        actionTitle: `Доплатите ${formatKopecks(invoice.dueKopecks, currency)}`,
        actionText: `Или дождитесь, пока подберут ${pending === 1 ? 'последнюю позицию' : 'оставшиеся позиции'}: тогда итог и сумма к доплате обновятся.`,
        slipEmptyCaption: null,
        afterPaymentIntro: 'Отгрузка начнётся после полной оплаты счёта. Сроки по позициям:',
      }
    }
    if (invoice) {
      return {
        headline: PROCESSING_LABELS.partial_offer,
        summary: `${matched} из ${total} позиций подобраны и включены в счёт. ${pendingClause(pending)} — итог может измениться.`,
        actionKind: 'optional',
        actionTitle: 'Можно оплатить уже сейчас',
        actionText: `Оплатите счёт — или дождитесь, пока подберут ${pending === 1 ? 'последнюю позицию' : 'оставшиеся позиции'}: тогда итог станет окончательным.`,
        slipEmptyCaption: null,
        afterPaymentIntro: 'Отгрузка начнётся после оплаты счёта. Сроки по позициям:',
      }
    }
  }

  // offer_ready
  if (payment === 'partial' && invoice) {
    return {
      headline: PROCESSING_LABELS.offer_ready,
      summary: `Все ${total} позиций подобраны. Счёт оплачен частично: ${formatKopecks(invoice.paidKopecks, currency)} из ${amount} — осталось доплатить ${formatKopecks(invoice.dueKopecks, currency)}.`,
      actionKind: 'required',
      actionTitle: `Доплатите ${formatKopecks(invoice.dueKopecks, currency)}`,
      actionText: 'После доплаты передадим заказ на отгрузку.',
      slipEmptyCaption: null,
      afterPaymentIntro: 'Отгрузка начнётся после доплаты. Сроки по позициям:',
    }
  }

  if (payment === 'paid' && invoice) {
    return {
      headline: PROCESSING_LABELS.offer_ready,
      summary: `Все ${total} позиций подобраны, счёт на ${amount} оплачен. Заказ передан на отгрузку — сроки по позициям ниже.`,
      actionKind: 'none',
      actionTitle: 'От вас ничего не требуется',
      actionText: 'Отгрузим позиции в сроки, указанные в составе заявки.',
      slipEmptyCaption: null,
      afterPaymentIntro: 'Счёт оплачен — заказ передан на отгрузку. Сроки по позициям:',
    }
  }

  if (invoice) {
    return {
      headline: PROCESSING_LABELS.offer_ready,
      summary: `Все ${total} позиций подобраны. Итог окончательный — ${formatKopecks(order.totals.evaluatedKopecks, currency)}. Счёт готов к оплате.`,
      actionKind: 'required',
      actionTitle: 'Оплатите счёт',
      actionText: 'После оплаты передадим заказ на отгрузку.',
      slipEmptyCaption: null,
      afterPaymentIntro: 'Отгрузка начнётся после оплаты счёта. Сроки по позициям:',
    }
  }

  // Defensive fallback for combinations that do not exist in demo data.
  return {
    headline: PROCESSING_LABELS[status],
    summary: `Подобрано ${matched} из ${total} позиций. Оплата: ${PAYMENT_LABELS[payment].toLowerCase()}.`,
    actionKind: 'none',
    actionTitle: 'От вас ничего не требуется',
    actionText: 'Мы обновим эту страницу, когда появятся изменения.',
    slipEmptyCaption: 'Счёт появится после формирования предложения.',
    afterPaymentIntro: 'Сроки отгрузки появятся после подбора товаров.',
  }
}

/** Caption under the big amount in the invoice stub. */
export function getSlipTotalCaption(order: OrderResponse): string | null {
  if (!order.payment.invoice) return null
  if (order.totals.isFinal) return 'Итог окончательный · все позиции подобраны'
  return `Итог по ${matchedPositionsDative(order.processing.matchedCount)} из ${order.processing.totalCount} · может измениться`
}

/** Extra line for partial payment: "Оплачено … · осталось доплатить …". */
export function getPaymentDetail(order: OrderResponse): string | null {
  const invoice = order.payment.invoice
  if (!invoice || order.payment.status !== 'partial') return null
  return `Оплачено ${formatKopecks(invoice.paidKopecks, order.currency)} · осталось доплатить ${formatKopecks(invoice.dueKopecks, order.currency)}`
}

export type StepState = 'done' | 'current' | 'pending'

export interface ProgressStep {
  key: 'received' | 'sourcing' | 'offer_ready'
  label: string
  state: StepState
  stateWord: string
  caption: string
}

export function getProgressSteps(order: OrderResponse): ProgressStep[] {
  const status = order.processing.status
  const { matchedCount: matched, totalCount: total } = order.processing

  let secondCaption: string
  if (status === 'received') secondCaption = 'Начнём после приёма заявки.'
  else if (status === 'sourcing')
    secondCaption = `Подобрано ${matched} из ${total} позиций, счёт ещё не выставлен.`
  else if (status === 'partial_offer')
    secondCaption = `Подобрано ${matched} из ${total} позиций, счёт на подобранные позиции уже готов.`
  else secondCaption = `Все ${total} позиций подобраны.`

  let thirdCaption = 'Когда подберём все позиции, итог станет окончательным.'
  if (status === 'offer_ready') {
    if (order.payment.status === 'paid') thirdCaption = 'Итог окончательный, счёт оплачен.'
    else if (order.payment.status === 'partial')
      thirdCaption = 'Итог окончательный, осталось доплатить счёт.'
    else thirdCaption = 'Итог окончательный, счёт готов к оплате.'
  }

  const receivedState: StepState = status === 'received' ? 'current' : 'done'
  const sourcingState: StepState =
    status === 'received' ? 'pending' : status === 'offer_ready' ? 'done' : 'current'
  const offerState: StepState = status === 'offer_ready' ? 'done' : 'pending'

  const word = (state: StepState, finalDoneWord = 'пройдено'): string => {
    if (state === 'done') return finalDoneWord
    return state === 'current' ? 'сейчас' : 'далее'
  }

  return [
    {
      key: 'received',
      label: 'Заявка получена',
      state: receivedState,
      stateWord: word(receivedState),
      caption:
        receivedState === 'current'
          ? 'Ждёт начала подбора товаров.'
          : 'Заявка принята в обработку.',
    },
    {
      key: 'sourcing',
      label: 'Подбираем товары',
      state: sourcingState,
      stateWord: word(sourcingState),
      caption: secondCaption,
    },
    {
      key: 'offer_ready',
      label: 'Предложение готово',
      state: offerState,
      stateWord: word(offerState, 'готово'),
      caption: thirdCaption,
    },
  ]
}
