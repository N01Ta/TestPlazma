import type { OrderItem, OrderResponse } from '../api/types'
import { getItemsSummary } from '../domain/items'
import { formatKopecks } from '../domain/money'
import { perUnitLabel, splitEta } from '../domain/shipping'
import styles from './PositionsTable.module.css'

interface PositionsTableProps {
  order: OrderResponse
}

function PositionNumber({ id }: { id: number }) {
  return (
    <td className={styles.cellNum}>
      <span className={styles.posPrefix}>Позиция </span>
      <span className={styles.posNo}>{id}</span>
    </td>
  )
}

function MatchedRow({ item, currency }: { item: OrderItem; currency: string }) {
  const eta = item.shippingEta ? splitEta(item.shippingEta) : null
  return (
    <tr className={styles.row}>
      <PositionNumber id={item.id} />
      <td className={styles.cellProduct}>
        <p className={styles.clientLine}>
          <span className={styles.fieldLabel}>В заявке</span>
          <span className={styles.clientName}>{item.clientName}</span>
        </p>
        <p className={styles.offerLine}>
          <span className={styles.fieldLabel}>Подобрано</span>
          <span className={styles.offerName}>
            {item.supplierSku && <span className={styles.sku}>{item.supplierSku}</span>}
            {item.supplierName}
          </span>
        </p>
      </td>
      <td className={styles.cellQty}>
        <span className={styles.cellLabel}>Количество</span>
        <span className={styles.valueGroup}>
          <span className={styles.cellValue}>
            {item.quantity} {item.unit}
          </span>
        </span>
      </td>
      <td className={styles.cellPrice}>
        <span className={styles.cellLabel}>Цена</span>
        <span className={styles.valueGroup}>
          <span className={styles.cellValue}>
            {item.unitPriceKopecks !== null
              ? formatKopecks(item.unitPriceKopecks, currency)
              : '—'}
          </span>
          <span className={styles.cellSub}>{perUnitLabel(item.unit)}</span>
        </span>
      </td>
      <td className={styles.cellSum}>
        <span className={styles.cellLabel}>Сумма</span>
        <span className={styles.valueGroup}>
          <span className={styles.cellValue}>
            {item.lineTotalKopecks !== null
              ? formatKopecks(item.lineTotalKopecks, currency)
              : '—'}
          </span>
        </span>
      </td>
      <td className={styles.cellEta}>
        <span className={styles.cellLabel}>Отгрузка</span>
        <span className={styles.valueGroup}>
          {eta ? (
            <>
              <span className={styles.etaMain}>{eta.main}</span>
              {eta.tail && <span className={styles.cellSub}>{eta.tail}</span>}
            </>
          ) : (
            <span className={`${styles.cellValue} ${styles.dash}`}>—</span>
          )}
        </span>
      </td>
    </tr>
  )
}

function PendingRow({ item }: { item: OrderItem }) {
  return (
    <tr className={`${styles.row} ${styles.pendingRow}`}>
      <PositionNumber id={item.id} />
      <td className={styles.cellProduct}>
        <p className={styles.clientLine}>
          <span className={styles.fieldLabel}>В заявке</span>
          <span className={styles.clientNameStrong}>{item.clientName}</span>
        </p>
        <div className={styles.pendingLine}>
          <span className={styles.pendingChip}>
            <span className={styles.pendingDot} aria-hidden="true" />
            Ждёт подбора
          </span>
          <span className={styles.pendingHint}>Цена и срок появятся после подбора</span>
        </div>
      </td>
      <td className={styles.cellQty}>
        <span className={styles.cellLabel}>Количество</span>
        <span className={styles.valueGroup}>
          <span className={styles.cellValue}>
            {item.quantity} {item.unit}
          </span>
        </span>
      </td>
      <td className={styles.cellPrice}>
        <span className={styles.cellLabel}>Цена</span>
        <span className={styles.valueGroup}>
          <span className="sr-only">пока не определена</span>
          <span className={`${styles.cellValue} ${styles.dash}`} aria-hidden="true">
            —
          </span>
        </span>
      </td>
      <td className={styles.cellSum}>
        <span className={styles.cellLabel}>Сумма</span>
        <span className={styles.valueGroup}>
          <span className={`${styles.cellValue} ${styles.dash}`} aria-hidden="true">
            —
          </span>
          <span className={styles.cellSub}>не входит в итог</span>
        </span>
      </td>
      <td className={styles.cellEta}>
        <span className={styles.cellLabel}>Отгрузка</span>
        <span className={styles.valueGroup}>
          <span className="sr-only">появится после подбора</span>
          <span className={`${styles.cellValue} ${styles.dash}`} aria-hidden="true">
            —
          </span>
        </span>
      </td>
    </tr>
  )
}

export function PositionsTable({ order }: PositionsTableProps) {
  return (
    <section className={styles.section} aria-labelledby="items-title">
      <div className={styles.head}>
        <h2 id="items-title" className={styles.heading}>
          Состав заявки
        </h2>
        <p className={styles.count}>{getItemsSummary(order)}</p>
      </div>
      <table className={styles.table}>
        <caption className="sr-only">
          Позиции заявки №{order.number}: что просил покупатель, что предложено, количество, цена,
          сумма и срок отгрузки
        </caption>
        <thead>
          <tr>
            <th scope="col" className={styles.thNum}>
              №
            </th>
            <th scope="col" className={styles.thProduct}>
              Позиция в заявке и предложение
            </th>
            <th scope="col" className={styles.thQty}>
              Кол-во
            </th>
            <th scope="col" className={styles.thPrice}>
              Цена
            </th>
            <th scope="col" className={styles.thSum}>
              Сумма
            </th>
            <th scope="col" className={styles.thEta}>
              Отгрузка
            </th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item) =>
            item.status === 'matched' ? (
              <MatchedRow key={item.id} item={item} currency={order.currency} />
            ) : (
              <PendingRow key={item.id} item={item} />
            ),
          )}
        </tbody>
      </table>
    </section>
  )
}
