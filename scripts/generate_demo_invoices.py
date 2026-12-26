#!/usr/bin/env python3
"""Generate DEMO invoice PDFs declared in backend/data/invoice_variants.json.

The base state always serves the untouched educational PDF from materials/.
Every invoice variant with "source": "data" gets its own deterministic PDF:

  * the invoice number, file paths and download names come from
    backend/data/invoice_variants.json (templates with {invoiceNumber});
  * positions and totals are derived from materials/order.json and
    backend/data/demo_states.json (base matched items + demoMatch);
  * the paid amount is taken from the first zero-paid state that uses the
    variant, otherwise from the first state that uses it (e.g. final_topup).

Run from the repository root:

    python scripts/generate_demo_invoices.py
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from reportlab import rl_config
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    HRFlowable,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

# Deterministic output: fixed timestamps and document id, so re-running the script
# produces byte-identical PDFs (tests compare regenerated files with committed ones).
rl_config.invariant = 1

ROOT = Path(__file__).resolve().parent.parent
FONTS_DIR = ROOT / "scripts" / "fonts"
MATERIALS_DIR = ROOT / "materials"
DATA_DIR = ROOT / "backend" / "data"

INK = colors.HexColor("#16211C")
MUTED = colors.HexColor("#5A655F")
LINE = colors.HexColor("#D9DED9")
ACCENT = colors.HexColor("#B4491F")

FONT_REGULAR = "Plex"
FONT_MEDIUM = "Plex-Medium"
FONT_SEMIBOLD = "Plex-SemiBold"


def plural_ru(count: int, forms: tuple[str, str, str]) -> str:
    n = abs(int(count))
    if n % 10 == 1 and n % 100 != 11:
        return forms[0]
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return forms[1]
    return forms[2]


def register_fonts() -> None:
    pdfmetrics.registerFont(TTFont(FONT_REGULAR, str(FONTS_DIR / "IBMPlexSans-Regular.ttf")))
    pdfmetrics.registerFont(TTFont(FONT_MEDIUM, str(FONTS_DIR / "IBMPlexSans-Medium.ttf")))
    pdfmetrics.registerFont(TTFont(FONT_SEMIBOLD, str(FONTS_DIR / "IBMPlexSans-SemiBold.ttf")))
    pdfmetrics.registerFontFamily(
        FONT_REGULAR,
        normal=FONT_REGULAR,
        bold=FONT_SEMIBOLD,
        italic=FONT_REGULAR,
        boldItalic=FONT_SEMIBOLD,
    )


def rub(kopecks: int) -> str:
    """13178600 -> '131 786,00' (regular spaces, integer maths only)."""

    return f"{kopecks // 100:,}".replace(",", " ") + f",{kopecks % 100:02d}"


def format_template(template: str, invoice_number: str, order_number: str) -> str:
    return template.replace("{invoiceNumber}", invoice_number).replace(
        "{orderNumber}", order_number
    )


def load_demo_data() -> tuple[dict, dict, dict, int, int]:
    order = json.loads((MATERIALS_DIR / "order.json").read_text(encoding="utf-8"))
    demo = json.loads((DATA_DIR / "demo_states.json").read_text(encoding="utf-8"))
    variants = json.loads((DATA_DIR / "invoice_variants.json").read_text(encoding="utf-8"))[
        "variants"
    ]
    base_total = sum(
        int(item["lineTotalKopecks"])
        for item in order["items"]
        if item["status"] == "matched"
    )
    if base_total != int(order["totalKopecks"]):
        raise SystemExit(
            f"Сумма подобранных позиций {base_total} != totalKopecks={order['totalKopecks']}"
        )
    return order, demo, variants, base_total, len(order["items"])


def build_items(order: dict, demo: dict, matched_ids: set[int]) -> list[dict]:
    """Invoice lines for the given matched item ids (base matches + demoMatch)."""

    match = demo["demoMatch"]
    match_id = int(match["itemId"])
    items: list[dict] = []
    for source in order["items"]:
        if source["id"] not in matched_ids:
            continue
        if source["status"] == "matched":
            items.append(
                {
                    "id": source["id"],
                    "supplierName": source["supplierName"],
                    "supplierSku": source["supplierSku"],
                    "quantity": source["quantity"],
                    "unit": source["unit"],
                    "unitPriceKopecks": source["unitPriceKopecks"],
                    "lineTotalKopecks": source["lineTotalKopecks"],
                }
            )
        elif source["id"] == match_id:
            line_total = source["quantity"] * int(match["unitPriceKopecks"])
            items.append(
                {
                    "id": source["id"],
                    "supplierName": match["supplierName"],
                    "supplierSku": match["supplierSku"],
                    "quantity": source["quantity"],
                    "unit": source["unit"],
                    "unitPriceKopecks": int(match["unitPriceKopecks"]),
                    "lineTotalKopecks": line_total,
                }
            )
        else:
            raise SystemExit(
                f"Нет данных подбора для позиции {source['id']} "
                "(демо-счёт можно собрать только из базовых подборов и demoMatch)"
            )
    if not items:
        raise SystemExit("Демо-счёт не может быть пустым: не выбрано ни одной позиции")
    return items


def draw_footer(canvas, doc) -> None:  # type: ignore[no-untyped-def]
    """Bottom rule and small footer line drawn on the canvas of every page."""

    canvas.saveState()
    left = doc.leftMargin
    right = doc.pagesize[0] - doc.rightMargin
    y = 34
    canvas.setStrokeColor(LINE)
    canvas.setLineWidth(0.5)
    canvas.line(left, y, right, y)
    canvas.setFont(FONT_REGULAR, 7.2)
    canvas.setFillColor(MUTED)
    canvas.drawString(
        left, y - 13, "Учебный документ · демо-сценарий · не для реальных платежей"
    )
    canvas.drawRightString(right, y - 13, "стр. 1 из 1")
    canvas.restoreState()


def styles() -> dict[str, ParagraphStyle]:
    base = ParagraphStyle(
        "base",
        fontName=FONT_REGULAR,
        fontSize=8.6,
        leading=11.2,
        textColor=INK,
    )

    def style(name: str, **overrides) -> ParagraphStyle:  # type: ignore[no-untyped-def]
        return ParagraphStyle(name, parent=base, **overrides)

    return {
        "kicker": style("kicker", fontName=FONT_MEDIUM, fontSize=7.6, leading=10, textColor=MUTED),
        "title": style("title", fontName=FONT_SEMIBOLD, fontSize=23, leading=26),
        "subtitle": style("subtitle", fontName=FONT_MEDIUM, fontSize=9.6, leading=13, textColor=MUTED),
        "warning": style("warning", fontName=FONT_SEMIBOLD, fontSize=8, leading=11, textColor=ACCENT),
        "label": style("label", fontName=FONT_MEDIUM, fontSize=7.4, leading=9.6, textColor=MUTED),
        "value": style("value", fontSize=8.8, leading=11.6),
        "valueStrong": style("valueStrong", fontName=FONT_MEDIUM, fontSize=9.4, leading=12),
        "th": style("th", fontName=FONT_SEMIBOLD, fontSize=7.6, leading=9.8, textColor=colors.white),
        "thRight": style(
            "thRight",
            fontName=FONT_SEMIBOLD,
            fontSize=7.6,
            leading=9.8,
            textColor=colors.white,
            alignment=TA_RIGHT,
        ),
        "td": style("td", fontSize=8.4, leading=10.8),
        "tdMuted": style("tdMuted", fontSize=8.2, leading=10.4),
        "tdRight": style("tdRight", fontSize=8.4, leading=10.8, alignment=TA_RIGHT),
        "tdRightStrong": style(
            "tdRightStrong",
            fontName=FONT_MEDIUM,
            fontSize=8.4,
            leading=10.8,
            alignment=TA_RIGHT,
        ),
        "sku": style("sku", fontSize=7, leading=9.2, textColor=MUTED),
        "totalLabel": style(
            "totalLabel",
            fontName=FONT_MEDIUM,
            fontSize=8,
            leading=10.5,
            textColor=MUTED,
            alignment=TA_RIGHT,
        ),
        "totalValue": style(
            "totalValue",
            fontName=FONT_SEMIBOLD,
            fontSize=16.5,
            leading=19.5,
            alignment=TA_RIGHT,
        ),
        "totalAccent": style(
            "totalAccent",
            fontName=FONT_SEMIBOLD,
            fontSize=16.5,
            leading=19.5,
            textColor=ACCENT,
            alignment=TA_RIGHT,
        ),
        "totalSmall": style(
            "totalSmall",
            fontName=FONT_MEDIUM,
            fontSize=9.4,
            leading=13,
            alignment=TA_RIGHT,
        ),
        "note": style("note", fontSize=8.2, leading=11.4),
        "noteMuted": style("noteMuted", fontSize=7.8, leading=10.8, textColor=MUTED),
    }


def build_document(
    path: Path,
    order: dict,
    demo: dict,
    items: list[dict],
    total: int,
    paid_kopecks: int,
    total_positions: int,
) -> None:
    st = styles()
    payer = order["payer"]
    invoice = order["invoice"]
    due = total - paid_kopecks
    matched_count = len(items)
    positions_word = plural_ru(matched_count, ("позиция", "позиции", "позиций"))
    match = demo["demoMatch"]
    demo_item_included = any(int(item["id"]) == int(match["itemId"]) for item in items)
    if matched_count == total_positions:
        subtitle_tail = f"все {matched_count} {positions_word} подобраны (учебный сценарий)"
    else:
        subtitle_tail = (
            f"подобранные позиции ({matched_count} из {total_positions}), учебный сценарий"
        )
    if demo_item_included:
        demo_note = (
            f"Демо-сценарий: все {matched_count} {positions_word} подобраны. "
            f"Позиция {match['itemId']} ({match['supplierSku']}) и её цена — учебные, "
            "добавлены только для демонстрации состояния «Предложение готово»."
        )
    else:
        demo_note = (
            f"Демо-сценарий: счёт на подобранные позиции ({matched_count} из {total_positions}); "
            "статус оплаты — учебный, документ не для реальных платежей."
        )

    page_w, _page_h = A4
    margin_x = 40
    content_w = page_w - 2 * margin_x

    doc = SimpleDocTemplate(
        str(path),
        pagesize=A4,
        leftMargin=margin_x,
        rightMargin=margin_x,
        topMargin=38,
        bottomMargin=48,
        title=f"Учебный счёт {invoice['number']} — демо-сценарий",
        author="Учебные материалы",
        subject="Учебный документ. Вымышленные реквизиты. Не для реальных платежей.",
        creator="TestPlazma demo invoice generator (ReportLab)",
    )

    story: list = []
    story.append(
        Paragraph(
            "УЧЕБНЫЙ ДОКУМЕНТ · ВЫМЫШЛЕННЫЕ РЕКВИЗИТЫ · НЕ ДЛЯ РЕАЛЬНЫХ ПЛАТЕЖЕЙ", st["kicker"]
        )
    )
    story.append(Spacer(1, 8))
    story.append(Paragraph("УЧЕБНЫЙ СЧЁТ <font color='#B4491F'>· ДЕМО-СЦЕНАРИЙ</font>", st["title"]))
    story.append(Spacer(1, 4))
    story.append(
        Paragraph(
            f"{invoice['number']} / Заявка №{order['number']} · {subtitle_tail}",
            st["subtitle"],
        )
    )
    story.append(Spacer(1, 3))
    story.append(Paragraph("ВЫМЫШЛЕННЫЕ ДАННЫЕ. НЕ ДЛЯ РЕАЛЬНЫХ ПЛАТЕЖЕЙ.", st["warning"]))
    story.append(Spacer(1, 8))
    story.append(HRFlowable(width="100%", thickness=0.7, color=INK, spaceBefore=0, spaceAfter=10))

    party_left = [
        Paragraph("Поставщик", st["label"]),
        Paragraph(
            "ООО Учебный поставщик <font color='#5A655F'>(вымышленная организация)</font>",
            st["valueStrong"],
        ),
        Spacer(1, 2),
        Paragraph("Банковские реквизиты не указаны: документ учебный.", st["noteMuted"]),
    ]
    party_right = [
        Paragraph("Плательщик", st["label"]),
        Paragraph(payer["name"], st["valueStrong"]),
        Paragraph(f"ИНН {payer['inn']} / КПП {payer['kpp']}", st["value"]),
        Paragraph(f"{payer['address']} / {payer['email']}", st["value"]),
        Spacer(1, 2),
        Paragraph(payer["note"], st["noteMuted"]),
    ]
    parties = Table([[party_left, party_right]], colWidths=[content_w * 0.46, content_w * 0.54])
    parties.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (0, 0), 14),
                ("RIGHTPADDING", (1, 0), (1, 0), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(parties)
    story.append(Spacer(1, 14))

    col_w = [24, 268, 47, 80, 96]  # sum = 515 pt
    header = [
        Paragraph("№", st["th"]),
        Paragraph("Товар поставщика · артикул", st["th"]),
        Paragraph("Кол-во", st["thRight"]),
        Paragraph("Цена, руб.", st["thRight"]),
        Paragraph("Сумма, руб.", st["thRight"]),
    ]
    rows: list[list] = [header]
    for index, item in enumerate(items, start=1):
        rows.append(
            [
                Paragraph(str(index), st["tdMuted"]),
                [
                    Paragraph(item["supplierName"], st["td"]),
                    Paragraph(item["supplierSku"], st["sku"]),
                ],
                Paragraph(f"{item['quantity']} {item['unit']}", st["tdRight"]),
                Paragraph(rub(item["unitPriceKopecks"]), st["tdRight"]),
                Paragraph(rub(item["lineTotalKopecks"]), st["tdRightStrong"]),
            ]
        )

    items_table = Table(rows, colWidths=col_w, repeatRows=1)
    items_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), INK),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, 0), 5.5),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 5.5),
                ("TOPPADDING", (0, 1), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 1), (-1, -1), 6),
                ("LINEBELOW", (0, 1), (-1, -1), 0.45, LINE),
                ("BOX", (0, 1), (-1, -1), 0.45, LINE),
                ("LINEAFTER", (0, 1), (0, -1), 0.45, LINE),
                ("LINEAFTER", (1, 1), (1, -1), 0.45, LINE),
                ("LINEAFTER", (2, 1), (2, -1), 0.45, LINE),
                ("LINEAFTER", (3, 1), (3, -1), 0.45, LINE),
            ]
        )
    )
    story.append(items_table)
    story.append(Spacer(1, 10))

    if paid_kopecks <= 0:
        totals_block = [
            Paragraph("Итого к оплате", st["totalLabel"]),
            Paragraph(f"{rub(total)} руб.", st["totalValue"]),
        ]
        payment_note = "Документ учебный, не для реальных платежей. Статус оплаты: не оплачено."
    elif paid_kopecks >= total:
        totals_block = [
            Paragraph("Оплачено полностью", st["totalLabel"]),
            Paragraph(f"{rub(total)} руб.", st["totalValue"]),
        ]
        payment_note = "Документ учебный, не для реальных платежей. Статус оплаты: оплачено полностью."
    else:
        totals_block = [
            Paragraph(f"Стоимость заявки: {rub(total)} руб.", st["totalSmall"]),
            Paragraph(f"Оплачено: {rub(paid_kopecks)} руб.", st["totalSmall"]),
            Spacer(1, 2),
            Paragraph("К доплате", st["totalLabel"]),
            Paragraph(f"{rub(due)} руб.", st["totalAccent"]),
        ]
        payment_note = (
            "Документ учебный, не для реальных платежей. Статус оплаты: оплачено частично — "
            f"счёт на {rub(paid_kopecks)} руб. оплачен, осталось доплатить {rub(due)} руб."
        )

    notes_block = [
        Paragraph("Учебная сумма; отдельное начисление НДС не предусмотрено.", st["note"]),
        Spacer(1, 3),
        Paragraph(demo_note, st["noteMuted"]),
        Spacer(1, 3),
        Paragraph(payment_note, st["note"]),
    ]
    bottom = Table([[notes_block, totals_block]], colWidths=[content_w - 190, 190])
    bottom.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(bottom)
    story.append(Spacer(1, 18))
    story.append(HRFlowable(width="100%", thickness=0.45, color=LINE, spaceBefore=0, spaceAfter=8))
    story.append(
        Paragraph(
            "Учебный прототип кабинета покупателя · документ не является платёжным "
            "и не предназначен для оплаты.",
            st["noteMuted"],
        )
    )

    doc.build(story, onFirstPage=draw_footer, onLaterPages=draw_footer)


def generate_all(out_dir: Path | None = None) -> list[Path]:
    register_fonts()
    order, demo, variants, base_total, total_positions = load_demo_data()
    invoice_number = order["invoice"]["number"]
    order_number = order["number"]
    produced: list[Path] = []

    for variant, spec in variants.items():
        if spec.get("source") != "data":
            continue
        using_states = [s for s in demo["states"] if s.get("invoiceVariant") == variant]
        if not using_states:
            raise SystemExit(f"Вариант счёта {variant!r} не используется ни одним демо-состоянием")
        # Prefer the unpaid snapshot for "invoice issued" PDFs; otherwise take the first state.
        picked = next(
            (s for s in using_states if int(s.get("paidKopecks", 0)) == 0), using_states[0]
        )
        matched_ids = {int(item_id) for item_id in picked.get("matchedItemIds", [])}
        items = build_items(order, demo, matched_ids)
        total = sum(item["lineTotalKopecks"] for item in items)
        paid = int(picked.get("paidKopecks", 0))
        if not (0 <= paid <= total):
            raise SystemExit(f"Вариант {variant!r}: paidKopecks={paid} вне диапазона 0..{total}")
        if spec.get("requirePaidEqualsBase") and paid != base_total:
            raise SystemExit(
                f"Вариант {variant!r}: ожидается оплата базового счёта {base_total}, получено {paid}"
            )

        target = DATA_DIR / format_template(spec["file"], invoice_number, order_number)
        if out_dir is not None:
            target = out_dir / target.name
        target.parent.mkdir(parents=True, exist_ok=True)
        build_document(target, order, demo, items, total, paid, total_positions)
        produced.append(target)
    return produced


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Generate demo invoice PDFs declared in invoice_variants.json"
    )
    parser.add_argument("--out-dir", type=Path, default=None, help="override output directory")
    args = parser.parse_args()
    for path in generate_all(args.out_dir):
        print(f"generated {path} ({path.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
