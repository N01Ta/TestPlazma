import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AppConfig } from '../api/types'
import App from '../App'
import { ActionNote } from './ActionNote'
import { AfterPayment } from './AfterPayment'
import { PayerDetails } from './PayerDetails'
import { PaymentSlip } from './PaymentSlip'
import { PositionsTable } from './PositionsTable'
import { ProgressSteps } from './ProgressSteps'
import { StatusHero } from './StatusHero'
import { TotalsBlock } from './TotalsBlock'
import { appConfig, demoStates, getOrder, orders, type StateId } from '../test/fixtures'

afterEach(() => {
  vi.unstubAllGlobals()
})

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
    const longSupplier = screen.getByText(
      'Муфта ПВХ соединительная для наружной канализации DN110',
    )
    expect(longSupplier).toBeInTheDocument()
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

  it('shows only pending rows in received and all names in ready', () => {
    const received = render(<PositionsTable order={getOrder('received')} />)
    expect(within(received.container).getAllByText('Ждёт подбора')).toHaveLength(10)
    expect(received.container.textContent).not.toContain('0,00 ₽')
    expect(within(received.container).queryByText('Подобрано')).toBeNull()

    received.unmount()

    const ready = render(<PositionsTable order={getOrder('ready')} />)
    expect(within(ready.container).queryByText('Ждёт подбора')).toBeNull()
    expect(
      within(ready.container).getByText('Тройник ПВХ для наружной канализации DN160/110, 45°'),
    ).toBeInTheDocument()
    expect(within(ready.container).getByText('DEMO-010')).toBeInTheDocument()
    expect(within(ready.container).getAllByText('1 250,00 ₽')).toHaveLength(1)
    expect(within(ready.container).getAllByText('5 000,00 ₽')).toHaveLength(1)
    expect(within(ready.container).getAllByText('5-7 рабочих дней')).toHaveLength(3)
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

  it('shows no download link and no amount before an invoice is issued', () => {
    const { container } = render(<PaymentSlip order={getOrder('received')} />)
    expect(screen.getByText('Счёт ещё не выставлен')).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    expect(container.textContent).not.toMatch(/\d[\d\s\u00A0]*₽/)
    expect(container.textContent).toContain('Счёт появится')
  })

  it('explains the sourcing state without an invoice', () => {
    const { container } = render(<PaymentSlip order={getOrder('sourcing')} />)
    expect(screen.getByText('Счёт ещё не выставлен')).toBeInTheDocument()
    expect(container.textContent).toContain('Подобрано 4 из 10 позиций')
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('shows the partial payment detail and links the topup invoice', () => {
    const { container } = render(<PaymentSlip order={getOrder('topup')} />)
    expect(screen.getByText('Оплачено частично')).toBeInTheDocument()
    expect(
      screen.getByText('Оплачено 131 786,00 ₽ · осталось доплатить 5 000,00 ₽'),
    ).toBeInTheDocument()
    expect(screen.getByText('136 786,00 ₽')).toBeInTheDocument()
    const link = screen.getByRole('link', { name: /Скачать счёт PDF/ })
    expect(link).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=topup')
    expect(link).toHaveAttribute('download', 'invoice-DEMO-853933-topup.pdf')
    expect(container.textContent).not.toContain('₽₽')
  })

  it('marks the paid invoice', () => {
    render(<PaymentSlip order={getOrder('paid')} />)
    expect(screen.getByText('Счёт оплачен')).toBeInTheDocument()
    expect(screen.getByText('Итог окончательный · все позиции подобраны')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Скачать счёт PDF/ })).toHaveAttribute(
      'download',
      'invoice-DEMO-853933-final-paid.pdf',
    )
  })
})

describe('StatusHero and TotalsBlock', () => {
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
    expect(screen.getByText('131 786,00 ₽')).toBeInTheDocument()
    expect(
      screen.getByText(
        'Позиция 10 — Тройник DN160/110 45°, 4 шт. — ждёт подбора. Её цены пока нет, поэтому она не входит в итог. Когда товар подберут, сумма увеличится, а счёт обновится.',
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText('9 позиций в итоге + 1 позиция в подборе = 10 позиций в заявке'),
    ).toBeInTheDocument()
  })

  it('does not show a zero total when nothing is matched yet', () => {
    const { container } = render(
      <>
        <StatusHero order={getOrder('received')} />
        <ActionNote order={getOrder('received')} />
        <TotalsBlock order={getOrder('received')} />
      </>,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Заявка получена' })).toBeInTheDocument()
    expect(screen.getByText('От вас ничего не требуется')).toBeInTheDocument()
    expect(screen.getByText('Пока не сформирован')).toBeInTheDocument()
    expect(screen.getByText('Позиции 1–10 ждут подбора', { exact: false })).toBeInTheDocument()
    expect(container.textContent).not.toContain('0,00 ₽')
    expect(container.textContent).not.toContain('0 ₽')
  })

  it('asks for the top-up and shows the final total', () => {
    render(
      <>
        <StatusHero order={getOrder('topup')} />
        <ActionNote order={getOrder('topup')} />
        <TotalsBlock order={getOrder('topup')} />
      </>,
    )
    expect(screen.getByRole('heading', { level: 2, name: 'Предложение готово' })).toBeInTheDocument()
    expect(screen.getByText('Доплатите 5 000,00 ₽')).toBeInTheDocument()
    expect(screen.getByText('После доплаты передадим заказ на отгрузку.')).toBeInTheDocument()
    expect(screen.getByText('Итог по всем 10 позициям')).toBeInTheDocument()
    expect(screen.getByText('136 786,00 ₽')).toBeInTheDocument()
    expect(
      screen.getByText('Все позиции подобраны: сумма окончательная и больше не изменится.'),
    ).toBeInTheDocument()
  })
})

describe('ProgressSteps', () => {
  it('marks passed, current and upcoming steps', () => {
    render(<ProgressSteps order={getOrder('partial')} />)
    expect(screen.getByRole('heading', { name: 'Как идёт обработка' })).toBeInTheDocument()
    const steps = screen.getAllByRole('listitem')
    expect(steps).toHaveLength(3)
    expect(steps[0]).toHaveTextContent('Заявка получена')
    expect(steps[0]).toHaveTextContent('пройдено')
    expect(steps[1]).toHaveAttribute('aria-current', 'step')
    expect(steps[1]).toHaveTextContent('сейчас')
    expect(steps[1]).toHaveTextContent('Подобрано 9 из 10 позиций')
    expect(steps[2]).toHaveTextContent('далее')
    expect(steps[2]).toHaveTextContent('Когда подберём все позиции')
  })

  it('marks everything done in final states and starts at the first step in received', () => {
    const ready = render(<ProgressSteps order={getOrder('ready')} />)
    const readySteps = within(ready.container).getAllByRole('listitem')
    for (const step of readySteps) {
      expect(step).not.toHaveAttribute('aria-current')
    }
    expect(readySteps[0]).toHaveTextContent('пройдено')
    expect(readySteps[1]).toHaveTextContent('пройдено')
    expect(readySteps[2]).toHaveTextContent('готово')
    ready.unmount()

    render(<ProgressSteps order={getOrder('received')} />)
    const steps = screen.getAllByRole('listitem')
    expect(steps[0]).toHaveAttribute('aria-current', 'step')
    expect(steps[1]).toHaveTextContent('Начнём после приёма заявки.')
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

  it('includes position 10 in the 5-7 day group once matched', () => {
    render(<AfterPayment order={getOrder('ready')} />)
    expect(screen.getByText('3 позиции')).toBeInTheDocument()
    expect(screen.queryByText('Позиция 10')).toBeNull()
  })

  it('shows only an explanation in received and a handover note in paid', () => {
    const received = render(<AfterPayment order={getOrder('received')} />)
    expect(
      within(received.container).getByText(
        'Сроки отгрузки появятся, когда подберём товары и сформируем предложение.',
      ),
    ).toBeInTheDocument()
    expect(within(received.container).queryByRole('term')).toBeNull()
    received.unmount()

    render(<AfterPayment order={getOrder('paid')} />)
    expect(
      screen.getByText('Счёт оплачен — заказ передан на отгрузку. Сроки по позициям:'),
    ).toBeInTheDocument()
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
    expect(screen.getByRole('link', { name: 'Скачать счёт PDF' })).toHaveAttribute(
      'href',
      '/api/orders/853933/invoice.pdf?state=partial',
    )
  })

  it('has no download link when the invoice is not issued', () => {
    render(<PayerDetails order={getOrder('received')} />)
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getByText('Счёт появится после подбора товаров.')).toBeInTheDocument()
    expect(screen.getByText('Счёт ещё не выставлен')).toBeInTheDocument()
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
  it('loads the base order and switches demo states in place with URL and focus updates', async () => {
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

    const baseLink = screen.getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ })
    expect(baseLink).toHaveAttribute('href', '/api/orders/853933/invoice.pdf?state=partial')

    select.focus()
    await user.selectOptions(select, 'ready')

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Предложение готово' }),
    ).toBeInTheDocument()
    expect(fetchMock).toHaveBeenCalledWith('/api/orders/853933?state=ready', expect.anything())
    expect(select).toHaveFocus()
    expect(select).toHaveValue('ready')
    const slip = screen.getByRole('complementary', { name: 'Счёт и оплата' })
    expect(within(slip).getByText('136 786,00 ₽')).toBeInTheDocument()
    expect(screen.getByText('Итог по всем 10 позициям')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ })).toHaveAttribute(
      'href',
      '/api/orders/853933/invoice.pdf?state=ready',
    )
    expect(screen.getByRole('status')).toHaveTextContent(
      'Показано состояние: Предложение готово (10 из 10)',
    )
    expect(screen.getByText('Оплатите счёт')).toBeInTheDocument()
  })

  it('returns to the clean URL when the default state is selected again', async () => {
    const fetchMock = installFetch()
    const user = userEvent.setup()
    renderPage('/orders/853933?state=topup')

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Предложение готово' }),
    ).toBeInTheDocument()
    const select = screen.getByRole('combobox', { name: 'Демо-состояние' })
    expect(select).toHaveValue('topup')
    expect(screen.getByText('Доплатите 5 000,00 ₽')).toBeInTheDocument()

    await user.selectOptions(select, 'partial')
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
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
    const control: FetchControl = { failNetworkStates: ['ready'] }
    installFetch(control)
    const user = userEvent.setup()
    renderPage()

    const select = await screen.findByRole('combobox', { name: 'Демо-состояние' })
    await screen.findByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' })

    await user.selectOptions(select, 'ready')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Не удалось обновить состояние. Показано предыдущее.',
    )
    expect(
      screen.getByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
    expect(select).toHaveValue('partial')
    expect(screen.getByRole('link', { name: /Скачать счёт PDF №DEMO-853933/ })).toHaveAttribute(
      'href',
      '/api/orders/853933/invoice.pdf?state=partial',
    )

    control.failNetworkStates = []
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Предложение готово' }),
    ).toBeInTheDocument()
    expect(select).toHaveValue('ready')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/Другая страница/)).toBeNull()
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
    renderPage('/orders/853933?state=ready')

    expect(await screen.findByRole('heading', { level: 1, name: 'Заявка №853933' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Счёт готов, подбор продолжается' }),
    ).toBeInTheDocument()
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
