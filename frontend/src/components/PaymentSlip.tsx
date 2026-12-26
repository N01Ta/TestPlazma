import type { OrderResponse } from '../api/types'
import { formatKopecks } from '../domain/money'
import {
  PAYMENT_LABELS,
  getPaymentDetail,
  getScenarioCopy,
  getSlipTotalCaption,
} from '../domain/statusCopy'
import { DownloadIcon } from './icons'
import styles from './PaymentSlip.module.css'

interface PaymentSlipProps {
  order: OrderResponse
}

export function PaymentSlip({ order }: PaymentSlipProps) {
  const invoice = order.payment.invoice
  const paymentStatus = order.payment.status
  const copy = getScenarioCopy(order)

  if (!invoice) {
    return (
      <aside className={styles.slip} aria-label="Счёт и оплата">
        <p className={styles.invoiceNo}>Счёт</p>
        <p className={styles.emptyTitle}>Счёт ещё не выставлен</p>
        <p className={styles.emptyCaption}>{copy.slipEmptyCaption}</p>
        <p className={styles.note}>Учебные данные · онлайн-оплата в прототипе не подключена.</p>
      </aside>
    )
  }

  const caption = getSlipTotalCaption(order)
  const detail = getPaymentDetail(order)
  const amount = formatKopecks(invoice.amountKopecks)

  return (
    <aside className={styles.slip} aria-label="Счёт и оплата">
      <div className={styles.topRow}>
        <p className={styles.invoiceNo}>
          Счёт № <span className={styles.mono}>{invoice.number}</span>
        </p>
        <p className={`${styles.status} ${styles[`status_${paymentStatus}`]}`}>
          <span className={styles.dot} aria-hidden="true" />
          {PAYMENT_LABELS[paymentStatus]}
        </p>
      </div>
      <p className={styles.amount}>{amount}</p>
      <p className={styles.caption}>{caption}</p>
      {detail && <p className={styles.detail}>{detail}</p>}
      <a
        className={styles.cta}
        href={invoice.downloadUrl}
        download={invoice.filename}
        aria-label={`Скачать счёт PDF №${invoice.number} на ${amount}`}
      >
        <DownloadIcon size={19} />
        <span>Скачать счёт PDF</span>
      </a>
      <p className={styles.note}>
        Учебный счёт · не для реальных платежей. Онлайн-оплата в прототипе не подключена.
      </p>
    </aside>
  )
}
