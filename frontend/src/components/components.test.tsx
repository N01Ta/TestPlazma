import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppConfig, OrderResponse } from '../api/types'
import App from '../App'
import { ActionNote } from './ActionNote'
import { AfterPayment } from './AfterPayment'
import { PayerDetails } from './PayerDetails'
import { PaymentSlip } from './PaymentSlip'
import { PositionsTable } from './PositionsTable'
import { ProgressSteps } from './ProgressSteps'
import { StatusHero } from './StatusHero'
import { TotalsBlock } from './TotalsBlock'
import { appConfig, demoStates, getOrder, orders, STATE_IDS, type StateId } from '../test/fixtures'

afterEach(() => {
  vi.unstubAllGlobals()
})

function pendingOnlyOrder(): OrderResponse {
  const base = getOrder('partial')
  return {
    ...base,
    processing: { status: 'received', matchedCount: 0, totalCount: 10, pendingCount: 10 },
    payment: { status: 'not_billed', invoice: null },
    totals: {
      evaluatedKopecks: 0,
      matchedCount: 0,
      totalCount: 10,
      pendingCount: 10,
      isFinal: false,
      mayChange: true,
    },
    items: base.items.map((item) => ({
      ...item,
      status: 'pending',
      supplierName: null,
      supplierSku: null,
      unitPriceKopecks: null,
      lineTotalKopecks: null,
      shippingEta: null,
    })),
  }
}

describe('PositionsTable', () => {
  it('shows both names, SKU, quantity, price, sum and ETA for matched positions', () => {
    const order = getOrder('partial')
    render(<PositionsTable order={order} />)

    expect(screen.getByRole('heading', { level: 2, name: 'Состав заявки' })).toBeInTheDocument()
    expect(screen.getByText('10 позиций · 9 подобрано · 1 ждёт подбора')).toBeInTheDocument()
    expect(
      screen.getByRole('columnheader', { name: 'Позиция в заявке и предложение' }),
    ).toBeInTheDocument()
    expect(screen.getAllByText('В заявке')).toHaveLength(10)
    expect(screen.getAllByText('Подобрано')).toHaveLength(9)

    // Position 1: the client asked for НПВХ, the supplier offers Sinikon.
    const clientName = screen.getByText('Труба НПВХ для наружной канализации SN4 Ду110, 3 м')
    const row1 = clientName.closest('tr')
    expect(row1).not.toBeNull()
    const first = within(row1 as HTMLTableRowElement)
    expect(first.getByText('Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм')).toBeInTheDocument()
    expect(first.getByText('DEMO-001')).toBeInTheDocument()
    expect(first.getByText('8 шт.')).toBeInTheDocument()
    expect(first.getByText('2 038,00 ₽')).toBeInTheDocument()
    expect(first.getByText('за шт.')).toBeInTheDocument()
    expect(first.getByText('16 304,00 ₽')).toBeInTheDocument()
    expect(first.getByText('2-3 рабочих дня')).toBeInTheDocument()
    expect(first.getByText('после оплаты')).toBeInTheDocument()

    // Longest supplier name from the source data is rendered in full.
    expect(
      screen.getByText('Муфта ПВХ соединительная для наружной канализации DN110'),
    ).toBeInTheDocument()
    expect(screen.getByText('DEMO-006')).toBeInTheDocument()
    expect(screen.getByText('3 710,00 ₽')).toBeInTheDocument()

    // 7 positions ship in 2-3 days, 2 positions in 5-7 days.
    expect(screen.getAllByText('2-3 рабочих дня')).toHaveLength(7)
    expect(screen.getAllByText('5-7 рабочих дней')).toHaveLength(2)
  })

  it('renders the pending position as "Ждёт подбора", never as free or zero', () => {
    const { container } = render(<PositionsTable order={getOrder('partial')} />)
    const pendingName = screen.getByText('Тройник DN160/110 45°')
    const pendingRow = pendingName.closest('tr') as HTMLTableRowElement
    expect(pendingRow).not.toBeNull()
    const pending = within(pendingRow)

    expect(pending.getByText('Ждёт подбора')).toBeInTheDocument()
    expect(pending.getByText('Цена и срок появятся после подбора')).toBeInTheDocument()
    expect(pending.getByText('4 шт.')).toBeInTheDocument()
    expect(pending.getByText('пока не определена')).toBeInTheDocument()
    expect(pending.getByText('не входит в итог')).toBeInTheDocument()
    expect(pending.getByText('появится после подбора')).toBeInTheDocument()
    expect(pending.getAllByText('—')).toHaveLength(3)
    expect(pending.queryByText(/0[,.]00/)).toBeNull()
    expect(pending.queryByText(/бесплатно/i)).toBeNull()
    expect(container.textContent).not.toContain('0,00 ₽')
  })

  it('never turns the pending position into an invented matched row in any payment state', () => {
    for (const stateId of STATE_IDS) {
      const rendered = render(<PositionsTable order={getOrder(stateId)} />)
      expect(within(rendered.container).getAllByText('Подобрано')).toHaveLength(9)
      expect(within(rendered.container).getAllByText('Ждёт подбора')).toHaveLength(1)
      expect(within(rendered.container).queryByText('DEMO-010')).toBeNull()
      expect(within(rendered.container).queryByText(/1 250,00/)).toBeNull()
      expect(within(rendered.container).queryByText(/DN160\/110, 45°/)).toBeNull()
      rendered.unmount()
    }
  })
})

describe('PaymentSlip', () => {
  it('offers a real download link for the base invoice', () => {
    const { container } = render(<PaymentSlip order={getOrder('partial')} />)
    expect(screen.getByText('131 786,00 ₽')).toBeInTheDocument()
    expect(screen.getByText('Не оплачен')).toBeInTheDocument()
    expect(container.textContent).toContain('DEMO-853933')
    expect(
      screen.getByText('Итог по 9 подобранным позициям из 10 · может измениться'),
    ).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Скачать счёт PDF/ })
    expect(link).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial')
    expect(link).toHaveAttribute('download', 'invoice-DEMO-853933.pdf')
    expect(container.textContent).toContain('Не для реальных платежей')
    expect(container.textContent).toContain('Онлайн-оплата в прототипе не подключена')
  })

  it('shows the partial payment detail and links the recalculated invoice', () => {
    const { container } = render(<PaymentSlip order={getOrder('partial_partial')} />)
    expect(screen.getByText('Оплачено частично')).toBeInTheDocument()
    expect(
      screen.getByText('Оплачено 50 000,00 ₽ · осталось доплатить 81 786,00 ₽'),
    ).toBeInTheDocument()
    expect(screen.getByText('131 786,00 ₽')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Скачать счёт PDF/ })
    expect(link).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial_partial')
    expect(link).toHaveAttribute('download', 'invoice-DEMO-853933-partial.pdf')
    expect(container.textContent).not.toContain('₽₽')
  })

  it('marks the paid invoice in partial_paid and links the paid PDF', () => {
    render(<PaymentSlip order={getOrder('partial_paid')} />)
    expect(screen.getByText('Счёт оплачен')).toBeInTheDocument()
    expect(
      screen.getByText('Итог по 9 подобранным позициям из 10 · может измениться'),
    ).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Скачать счёт PDF/ })
    expect(link).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial_paid')
    expect(link).toHaveAttribute('download', 'invoice-DEMO-853933-paid.pdf')
  })

  it('shows no download link and no amount before an invoice is issued', () => {
    const { container } = render(<PaymentSlip order={pendingOnlyOrder()} />)
    expect(screen.getByText('Счёт ещё не выставлен')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    expect(container.textContent).not.toMatch(/\d[\d\s\u00A0]*₽/)
    expect(container.textContent).toContain('Счёт появится')
  })
})

describe('StatusHero, ActionNote and TotalsBlock', () => {
  it('shows the base status, buyer action and total', () => {
    render(
      <>
        <StatusHero order={getOrder('partial')} />
        <ActionNote order={getOrder('partial')} />
        <TotalsBlock order={getOrder('partial')} />
      </>,
    )
    expect(
      screen.getByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Можно оплатить уже сейчас')).toBeInTheDocument()
    expect(screen.getByText(/Оплатите счёт — или дождитесь/)).toBeInTheDocument()
    expect(screen.queryByText(/Оплатите счёт на 131 786,00 ₽/)).toBeNull()
    expect(screen.getByText('Итог по 9 подобранным позициям')).toBeInTheDocument()
    expect(screen.getAllByText('131 786,00 ₽').length).toBeGreaterThanOrEqual(1)
    expect(
      screen.getByText(
        'Позиция 10 — Тройник DN160/110 45°, 4 шт. — ждёт подбора. Её цены пока нет, поэтому она не входит в итог. Когда товар подберут, сумма увеличится, а счёт обновится.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('9 позиций в итоге + 1 позиция в подборе = 10 позиций в заявке'),
    ).toBeInTheDocument()
  })

  it('asks for the remaining amount in partial payment state', () => {
    render(
      <>
        <StatusHero order={getOrder('partial_partial')} />
        <ActionNote order={getOrder('partial_partial')} />
        <TotalsBlock order={getOrder('partial_partial')} />
      </>,
    )
    expect(
      screen.getByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Доплатите 81 786,00 ₽')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Или дождитесь, пока подберут последнюю позицию: тогда итог и сумма к доплате обновятся.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        /Счёт на 131 786,00 ₽ оплачен частично: 50 000,00 ₽ из 131 786,00 ₽/,
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Итог по 9 подобранным позициям')).toBeInTheDocument()
  })

  it('confirms the paid invoice but keeps the processing warning in partial_paid', () => {
    render(
      <>
        <StatusHero order={getOrder('partial_paid')} />
        <ActionNote order={getOrder('partial_paid')} />
        <TotalsBlock order={getOrder('partial_paid')} />
      </>,
    )
    expect(
      screen.getByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
    expect(screen.getByText('От вас ничего не требуется')).toBeInTheDocument()
    expect(
      screen.getByText(/Счёт на 131 786,00 ₽ оплачен, но одна позиция ещё в подборе/),
    ).toBeInTheDocument()
    expect(
      screen.getByText('Счёт выставлен на подобранные позиции · итог может измениться'),
    ).toBeInTheDocument()
  })
})

describe('ProgressSteps', () => {
  it('marks passed, current and upcoming steps in every payment state', () => {
    for (const stateId of STATE_IDS) {
      const rendered = render(<ProgressSteps order={getOrder(stateId)} />)
      expect(
        within(rendered.container).getByRole('heading', { name: 'Как идёт обработка' }),
      ).toBeInTheDocument()
      const steps = within(rendered.container).getAllByRole('listitem')
      expect(steps).toHaveLength(3)
      expect(steps[0]).toHaveTextContent('Заявка получена')
      expect(steps[0]).toHaveTextContent('пройдено')
      expect(steps[1]).toHaveAttribute('aria-current', 'step')
      expect(steps[1]).toHaveTextContent('сейчас')
      expect(steps[1]).toHaveTextContent('Подобрано 9 из 10 позиций')
      expect(steps[2]).toHaveTextContent('далее')
      expect(steps[2]).toHaveTextContent('Когда подберём все позиции')
      rendered.unmount()
    }
  })
})

describe('AfterPayment', () => {
  it('groups shipping terms and names the pending position', () => {
    render(<AfterPayment order={getOrder('partial')} />)
    expect(screen.getByRole('heading', { name: 'После оплаты' })).toBeInTheDocument()
    expect(
      screen.getByText('Отгрузка начнётся после оплаты счёта. Сроки по позициям:'),
    ).toBeInTheDocument()
    expect(screen.getByText('7 позиций')).toBeInTheDocument()
    expect(screen.getByText('2-3 рабочих дня после оплаты')).toBeInTheDocument()
    expect(screen.getByText('2 позиции')).toBeInTheDocument()
    expect(screen.getByText('5-7 рабочих дней после оплаты')).toBeInTheDocument()
    expect(screen.getByText('Позиция 10')).toBeInTheDocument()
    expect(screen.getByText('срок отгрузки появится после подбора')).toBeInTheDocument()
  })

  it('changes the intro for partially paid and paid invoice states', () => {
    const partial = render(<AfterPayment order={getOrder('partial_partial')} />)
    expect(
      within(partial.container).getByText(
        'Отгрузка начнётся после полной оплаты счёта. Сроки по позициям:',
      ),
    ).toBeInTheDocument()
    expect(within(partial.container).getByText('Позиция 10')).toBeInTheDocument()
    partial.unmount()

    render(<AfterPayment order={getOrder('partial_paid')} />)
    expect(
      screen.getByText('Счёт на подобранные позиции оплачен. Сроки по ним:'),
    ).toBeInTheDocument()
    expect(screen.getByText('7 позиций')).toBeInTheDocument()
    expect(screen.getByText('Позиция 10')).toBeInTheDocument()
  })
})

describe('PayerDetails', () => {
  it('shows educational payer requisites and invoice data', () => {
    const { container } = render(<PayerDetails order={getOrder('partial')} />)
    expect(screen.getByRole('heading', { name: 'Реквизиты и счёт' })).toBeInTheDocument()
    expect(screen.getByText('ООО Учебный покупатель')).toBeInTheDocument()
    expect(screen.getByText('0000000000')).toBeInTheDocument()
    expect(screen.getByText('000000000')).toBeInTheDocument()
    expect(screen.getByText('Учебный адрес, дом 0')).toBeInTheDocument()
    expect(screen.getByText('buyer@example.com')).toBeInTheDocument()
    expect(container.textContent).toContain('Вымышленные учебные реквизиты')
    expect(screen.getByText('DEMO-853933')).toBeInTheDocument()
    expect(screen.getByText('invoice-DEMO-853933.pdf')).toBeInTheDocument()
    expect(screen.getByText('131 786,00 ₽')).toBeInTheDocument()
    expect(screen.getByText('Не оплачен')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Скачать счёт PDF' })).toHaveAttribute(
      'href',
      '/api/orders/853933/invoice.pdf?state=partial',
    )
  })

  it('reflects the payment state in the invoice card', () => {
    const partial = render(<PayerDetails order={getOrder('partial_partial')} />)
    expect(within(partial.container).getByText('Оплачено частично')).toBeInTheDocument()
    expect(within(partial.container).getByText('invoice-DEMO-853933-partial.pdf')).toBeInTheDocument()
    partial.unmount()

    render(<PayerDetails order={getOrder('partial_paid')} />)
    expect(screen.getByText('Счёт оплачен')).toBeInTheDocument()
    expect(screen.getByText('invoice-DEMO-853933-paid.pdf')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Скачать счёт PDF' })).toHaveAttribute(
      'href',
      '/api/orders/853933/invoice.pdf?state=partial_paid',
    )
  })
})

interface FetchControl {
  failNetwork?: boolean
  failStates?: string[]
  failNetworkStates?: string[]
  failConfig?: boolean
  config?: Partial<AppConfig>
}

function jsonResponse(data: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
  } as Response
}

function installFetch(control: FetchControl = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    if (url === '/api/config') {
      if (control.failConfig) throw new TypeError('Failed to fetch')
      return jsonResponse({ ...appConfig, ...control.config })
    }
    if (url === '/api/demo/states') {
      return jsonResponse(demoStates)
    }
    const effectiveConfig: AppConfig = { ...appConfig, ...control.config }
    const match = /^\/api\/orders\/([^/?]+)(?:\?state=([^&]+))?$/.exec(url)
    if (!match) throw new Error(`Unexpected fetch: ${url}`)
    if (control.failNetwork) throw new TypeError('Failed to fetch')
    const number = decodeURIComponent(match[1])
    const stateId = match[2] ? decodeURIComponent(match[2]) : effectiveConfig.defaultStateId
    if (number !== effectiveConfig.orderNumber) {
      return jsonResponse(
        { detail: { code: 'order_not_found', message: 'Заявка не найдена' } },
        404,
      )
    }
    if (control.failNetworkStates?.includes(stateId)) throw new TypeError('Failed to fetch')
    if (control.failStates?.includes(stateId)) {
      return jsonResponse(
        { detail: { code: 'state_not_found', message: 'Демо-состояние не найдено' } },
        404,
      )
    }
    const order = (orders as Record<string, (typeof orders)[StateId] | undefined>)[stateId]
    if (!order) {
      return jsonResponse(
        { detail: { code: 'state_not_found', message: 'Демо-состояние не найдено' } },
        404,
      )
    }
    return jsonResponse(order)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function renderPage(entry = '/orders/853933') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <App />
    </MemoryRouter>,
  )
}

describe('OrderPage integration', () => {
  it('loads the base order and switches payment states in place with URL and focus updates', async () => {
    const fetchMock = installFetch()
    const user = userEvent.setup()
    renderPage()

    expect(await screen.findByRole('heading', { level: 1, name: 'Заявка №853933' })).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/orders/853933', expect.anything())
    expect(document.title).toBe('Заявка №853933 — Кабинет покупателя')

    const select = await screen.findByRole('combobox', { name: 'Демо-состояние' })
    expect(select).toHaveValue('partial')
    expect(select).toHaveDisplayValue('Счёт готов, подбор продолжается')

    const slip = screen.getByRole('complementary', { name: 'Счёт и оплата' })
    const baseLink = within(slip).getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ })
    expect(baseLink).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial')

    select.focus()
    await user.selectOptions(select, 'partial_partial')

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/orders/853933?state=partial_partial',
        expect.anything(),
      ),
    )
    const slipPartial = await screen.findByRole('complementary', { name: 'Счёт и оплата' })
    expect(await within(slipPartial).findByText('Оплачено частично')).toBeInTheDocument()
    expect(
      within(slipPartial).getByText('Оплачено 50 000,00 ₽ · осталось доплатить 81 786,00 ₽'),
    ).toBeInTheDocument()
    expect(select).toHaveFocus()
    expect(select).toHaveValue('partial_partial')
    expect(screen.getByText('Доплатите 81 786,00 ₽')).toBeInTheDocument()
    expect(
      within(slipPartial).getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ }),
    ).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial_partial')
    expect(screen.getByRole('status')).toHaveTextContent('Показано состояние: Счёт оплачен частично')

    await user.selectOptions(select, 'partial_paid')
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/orders/853933?state=partial_paid',
        expect.anything(),
      ),
    )
    await waitFor(() => expect(screen.getByText('От вас ничего не требуется')).toBeInTheDocument())
    const slipPaid = screen.getByRole('complementary', { name: 'Счёт и оплата' })
    expect(within(slipPaid).getByText('Счёт оплачен')).toBeInTheDocument()
    expect(select).toHaveFocus()
    expect(select).toHaveValue('partial_paid')
    expect(
      within(slipPaid).getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ }),
    ).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial_paid')
    expect(screen.getByRole('status')).toHaveTextContent(
      'Показано состояние: Счёт оплачен, подбор продолжается',
    )
    expect(screen.queryByText('DEMO-010')).toBeNull()
  })

  it('returns to the clean URL when the default state is selected again', async () => {
    const fetchMock = installFetch()
    const user = userEvent.setup()
    renderPage('/orders/853933?state=partial_paid')

    expect(
      await within(await screen.findByRole('complementary', { name: 'Счёт и оплата' })).findByText(
        'Счёт оплачен',
      ),
    ).toBeInTheDocument()
    const select = screen.getByRole('combobox', { name: 'Демо-состояние' })
    expect(select).toHaveValue('partial_paid')
    expect(screen.getByText('От вас ничего не требуется')).toBeInTheDocument()

    await user.selectOptions(select, 'partial')
    await waitFor(() =>
      expect(
        within(screen.getByRole('complementary', { name: 'Счёт и оплата' })).getByText(
          'Не оплачен',
        ),
      ).toBeInTheDocument(),
    )
    expect(fetchMock).toHaveBeenLastCalledWith('/api/orders/853933', expect.anything())
  })

  it('shows a recoverable screen for an unknown order number', async () => {
    installFetch()
    renderPage('/orders/000000')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Заявка не найдена' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Открыть заявку №853933' })).toHaveAttribute(
      'href',
      '/orders/853933',
    )
  })

  it('shows a recoverable screen for an unknown initial demo state', async () => {
    installFetch()
    renderPage('/orders/853933?state=nope')
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Демо-состояние не найдено' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Открыть базовое состояние' })).toHaveAttribute(
      'href',
      '/orders/853933',
    )
  })

  it('retries after a network error without losing the form state', async () => {
    const control: FetchControl = { failNetwork: true }
    installFetch(control)
    const user = userEvent.setup()
    renderPage()

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Не удалось загрузить заявку' }),
    ).toBeInTheDocument()

    control.failNetwork = false
    await user.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Заявка №853933' })).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
  })

  it('keeps the previous state visible when switching fails, then retries', async () => {
    const control: FetchControl = { failNetworkStates: ['partial_partial'] }
    installFetch(control)
    const user = userEvent.setup()
    renderPage()

    const select = await screen.findByRole('combobox', { name: 'Демо-состояние' })
    await within(await screen.findByRole('complementary', { name: 'Счёт и оплата' })).findByText(
      'Не оплачен',
    )

    await user.selectOptions(select, 'partial_partial')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Не удалось обновить состояние. Показано предыдущее.',
    )
    const slipAfterError = screen.getByRole('complementary', { name: 'Счёт и оплата' })
    expect(within(slipAfterError).getByText('Не оплачен')).toBeInTheDocument()
    expect(select).toHaveValue('partial')
    expect(
      within(slipAfterError).getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ }),
    ).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial')

    control.failNetworkStates = []
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    const slipRecovered = await screen.findByRole('complementary', { name: 'Счёт и оплата' })
    expect(await within(slipRecovered).findByText('Оплачено частично')).toBeInTheDocument()
    expect(select).toHaveValue('partial_partial')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('redirects the root route to the order number from /api/config', async () => {
    const fetchMock = installFetch()
    renderPage('/')

    expect(await screen.findByRole('heading', { level: 1, name: 'Заявка №853933' })).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/config', expect.anything())
    expect(fetchMock).toHaveBeenCalledWith('/api/orders/853933', expect.anything())
  })

  it('hides demo controls and ignores ?state= when DEMO_MODE is off', async () => {
    const fetchMock = installFetch({
      config: { demoMode: false, appName: 'Кабинет компании', repoUrl: '' },
    })
    renderPage('/orders/853933?state=partial_paid')

    expect(await screen.findByRole('heading', { level: 1, name: 'Заявка №853933' })).toBeInTheDocument()
    const slip = screen.getByRole('complementary', { name: 'Счёт и оплата' })
    expect(await within(slip).findByText('Не оплачен')).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Демо-состояние' })).toBeNull()
    expect(screen.queryByRole('complementary', { name: 'Демо-режим прототипа' })).toBeNull()
    expect(fetchMock).not.toHaveBeenCalledWith('/api/demo/states', expect.anything())
    expect(fetchMock).toHaveBeenCalledWith('/api/orders/853933', expect.anything())
    expect(document.title).toBe('Заявка №853933 — Кабинет компании')
    expect(screen.queryByRole('link', { name: 'Исходный код на GitHub' })).toBeNull()
    expect(screen.getByText(/Кабинет компании\. Учебный прототип/)).toBeInTheDocument()
  })

  it('shows an app-level error when /api/config is unavailable and retries', async () => {
    const control: FetchControl = { failConfig: true }
    installFetch(control)
    const user = userEvent.setup()
    renderPage()

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Не удалось загрузить приложение' }),
    ).toBeInTheDocument()

    control.failConfig = false
    await user.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(await screen.findByRole('heading', { level: 1, name: 'Заявка №853933' })).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
  })
})
