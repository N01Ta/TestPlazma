import type { OrderResponse } from '../api/types'
import { formatKopecks } from '../domain/money'
import { PAYMENT_LABELS } from '../domain/statusCopy'
import { DownloadIcon } from './icons'
import styles from './PayerDetails.module.css'

interface PayerDetailsProps {
  order: OrderResponse
}

export function PayerDetails({ order }: PayerDetailsProps) {
  const { payer, payment } = order
  const invoice = payment.invoice

  return (
    <section className={styles.section} aria-labelledby="details-title">
      <h2 id="details-title" className={styles.heading}>
        Реквизиты и счёт
      </h2>
      <div className={styles.grid}>
        <div className={styles.card}>
          <h3 className={styles.cardTitle}>Покупатель и плательщик</h3>
          <dl className={styles.rows}>
            <div className={styles.row}>
              <dt className={styles.dt}>Организация</dt>
              <dd className={styles.dd}>{payer.name}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>ИНН</dt>
              <dd className={styles.dd}>{payer.inn}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>КПП</dt>
              <dd className={styles.dd}>{payer.kpp}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>Адрес</dt>
              <dd className={styles.dd}>{payer.address}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>Email</dt>
              <dd className={styles.dd}>{payer.email}</dd>
            </div>
          </dl>
          <p className={styles.cardNote}>
            <strong>Учебные данные.</strong> {payer.note}
          </p>
        </div>

        <div className={styles.card}>
          <h3 className={styles.cardTitle}>Счёт</h3>
          <dl className={styles.rows}>
            <div className={styles.row}>
              <dt className={styles.dt}>Номер</dt>
              <dd className={`${styles.dd} ${styles.mono}`}>{invoice?.number ?? '—'}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>Сумма</dt>
              <dd className={styles.dd}>
                {invoice ? formatKopecks(invoice.amountKopecks, order.currency) : '—'}
              </dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>Статус</dt>
              <dd className={styles.dd}>{PAYMENT_LABELS[payment.status]}</dd>
            </div>
            <div className={styles.row}>
              <dt className={styles.dt}>Файл</dt>
              <dd className={`${styles.dd} ${styles.mono}`}>{invoice?.filename ?? '—'}</dd>
            </div>
          </dl>
          <p className={styles.cardNote}>
            {invoice ? invoice.note : 'Счёт появится после подбора товаров.'}
          </p>
          {invoice && (
            <a
              className={styles.downloadLink}
              href={invoice.downloadUrl}
              download={invoice.filename}
            >
              <DownloadIcon size={16} />
              Скачать счёт PDF
            </a>
          )}
        </div>
      </div>
    </section>
  )
}
