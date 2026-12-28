from __future__ import annotations

import uuid
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    AdjustmentStatus,
    BoqAdjustment,
    BoqItem,
    PaymentCertificate,
    PaymentLine,
    PaymentStatus,
    ReviewStatus,
    Variation,
    VariationStatus,
    Wir,
)

D = Decimal
Q2 = D("0.01")
Q3 = D("0.001")


def to_decimal(value) -> Decimal:
    if value is None:
        return D("0")
    if isinstance(value, Decimal):
        return value
    return D(str(value))


def q3(value: Decimal) -> Decimal:
    return value.quantize(Q3, rounding=ROUND_HALF_UP)


def q2(value: Decimal) -> Decimal:
    return value.quantize(Q2, rounding=ROUND_HALF_UP)


def _boq_item_id(value) -> uuid.UUID:
    return value.id if isinstance(value, BoqItem) else value


def effective_adjustments(db: Session, boq_item_id: uuid.UUID | BoqItem) -> list[BoqAdjustment]:
    boq_item_id = _boq_item_id(boq_item_id)
    return list(
        db.execute(
            select(BoqAdjustment).where(
                BoqAdjustment.boq_item_id == boq_item_id,
                BoqAdjustment.status.in_([AdjustmentStatus.APPROVED, AdjustmentStatus.IMPLEMENTED]),
            )
        ).scalars()
    )


def proposed_adjustments(db: Session, boq_item_id: uuid.UUID | BoqItem) -> list[BoqAdjustment]:
    boq_item_id = _boq_item_id(boq_item_id)
    return list(
        db.execute(
            select(BoqAdjustment).where(
                BoqAdjustment.boq_item_id == boq_item_id,
                BoqAdjustment.status.in_([AdjustmentStatus.PROPOSED, AdjustmentStatus.SUBMITTED]),
            )
        ).scalars()
    )


def revised_quantity(db: Session, item: BoqItem) -> tuple[Decimal, Decimal]:
    approved_delta = sum((to_decimal(a.quantity_delta) for a in effective_adjustments(db, item.id)), D("0"))
    return q3(to_decimal(item.original_quantity) + approved_delta), q3(approved_delta)


def approved_variation_quantity(db: Session, item: BoqItem) -> Decimal:
    total = D("0")
    adjustments = effective_adjustments(db, item.id)
    for adjustment in adjustments:
        if adjustment.variation_id is None:
            continue
        variation = db.get(Variation, adjustment.variation_id)
        if variation is None:
            continue
        if variation.status in {VariationStatus.APPROVED, VariationStatus.IMPLEMENTED}:
            total += to_decimal(adjustment.quantity_delta)
    return q3(total)


def wir_supported_quantity(db: Session, project_id: uuid.UUID, boq_item_id: uuid.UUID) -> Decimal:
    rows = db.execute(
        select(func.coalesce(func.sum(Wir.approved_quantity), 0)).where(
            Wir.project_id == project_id,
            Wir.boq_item_id == boq_item_id,
            Wir.status == ReviewStatus.APPROVED,
        )
    ).scalar_one()
    return q3(to_decimal(rows))


def certified_previously(db: Session, project_id: uuid.UUID, boq_item_id: uuid.UUID, exclude_certificate_id: uuid.UUID | None = None) -> Decimal:
    stmt = (
        select(func.coalesce(func.sum(PaymentLine.eligible_quantity), 0))
        .join(PaymentCertificate, PaymentCertificate.id == PaymentLine.certificate_id)
        .where(
            PaymentLine.project_id == project_id,
            PaymentLine.boq_item_id == boq_item_id,
            PaymentCertificate.status.in_([PaymentStatus.CERTIFIED, PaymentStatus.APPROVED]),
        )
    )
    if exclude_certificate_id is not None:
        stmt = stmt.where(PaymentCertificate.id != exclude_certificate_id)
    return q3(to_decimal(db.execute(stmt).scalar_one()))


def audit_line(
    db: Session,
    *,
    project_id: uuid.UUID,
    item: BoqItem,
    claimed_quantity: Decimal,
    require_wir: bool = True,
    exclude_certificate_id: uuid.UUID | None = None,
) -> dict:
    original = q3(to_decimal(item.original_quantity))
    variation_qty = approved_variation_quantity(db, item)
    revised, approved_delta = revised_quantity(db, item)
    previous = certified_previously(db, project_id, item.id, exclude_certificate_id)
    plus_previous = q3(previous + q3(claimed_quantity))
    wir_supported = wir_supported_quantity(db, project_id, item.id)

    flags: list[dict] = []
    if plus_previous > revised:
        flags.append(
            {
                "code": "EXCEEDS_REVISED_QUANTITY",
                "severity": "high",
                "message": (
                    f"Claimed cumulative quantity {plus_previous} exceeds revised BOQ quantity {revised} by "
                    f"{q3(plus_previous - revised)} {item.unit}."
                ),
                "excess": str(q3(plus_previous - revised)),
            }
        )
    unsupported = D("0")
    if require_wir:
        supported_cumulative = q3(wir_supported)
        unsupported = q3(plus_previous - supported_cumulative)
        if unsupported > 0:
            flags.append(
                {
                    "code": "UNSUPPORTED_BY_WIR",
                    "severity": "high",
                    "message": (
                        f"{unsupported} {item.unit} of the cumulative claim has no approved WIR evidence "
                        f"(WIR-supported quantity: {supported_cumulative})."
                    ),
                    "unsupported": str(unsupported),
                }
            )

    eligible = plus_previous
    if require_wir and unsupported > 0:
        eligible = q3(min(plus_previous, wir_supported))
    if eligible > revised:
        eligible = revised

    rate = to_decimal(item.rate)
    amount = q2(eligible * rate)
    this_period = q3(eligible - previous)

    return {
        "boq_item_id": str(item.id),
        "item_code": item.item_code,
        "description": item.description,
        "unit": item.unit,
        "original_quantity": str(original),
        "approved_variation_quantity": str(variation_qty),
        "approved_adjustment_delta": str(approved_delta),
        "revised_quantity": str(revised),
        "previous_quantity": str(previous),
        "claimed_quantity": str(q3(claimed_quantity)),
        "cumulative_claimed": str(plus_previous),
        "wir_supported_quantity": str(wir_supported),
        "eligible_cumulative_quantity": str(eligible),
        "eligible_this_period": str(this_period),
        "rate": str(rate),
        "amount": str(amount),
        "flags": flags,
        "formula": (
            f"eligible={eligible} x rate={rate} = {amount}"
            f" | revised = original({original}) + approved_adjustments({approved_delta})"
            f" | previous_certified={previous}"
        ),
    }


def compute_certificate(
    db: Session,
    *,
    project_id: uuid.UUID,
    claimed_by_item: dict[uuid.UUID, Decimal],
    retention_percent: Decimal,
    vat_percent: Decimal,
    advance_recovery: Decimal = D("0"),
    other_deductions: Decimal = D("0"),
    require_wir: bool = True,
    exclude_certificate_id: uuid.UUID | None = None,
) -> dict:
    lines: list[dict] = []
    gross = D("0")
    for item_id, claimed in claimed_by_item.items():
        item = db.get(BoqItem, item_id)
        if item is None or item.project_id != project_id:
            continue
        audit = audit_line(
            db,
            project_id=project_id,
            item=item,
            claimed_quantity=to_decimal(claimed),
            require_wir=require_wir,
            exclude_certificate_id=exclude_certificate_id,
        )
        gross += to_decimal(audit["amount"])
        lines.append(audit)

    gross = q2(gross)
    retention = q2(gross * to_decimal(retention_percent) / D("100"))
    subtotal = q2(gross - retention - to_decimal(advance_recovery) - to_decimal(other_deductions))
    vat = q2(subtotal * to_decimal(vat_percent) / D("100"))
    net = q2(subtotal + vat)
    all_flags = [flag for line in lines for flag in line["flags"]]
    return {
        "lines": lines,
        "gross_amount": str(gross),
        "retention_percent": str(to_decimal(retention_percent)),
        "retention_amount": str(retention),
        "advance_recovery": str(q2(to_decimal(advance_recovery))),
        "other_deductions": str(q2(to_decimal(other_deductions))),
        "subtotal": str(subtotal),
        "vat_percent": str(to_decimal(vat_percent)),
        "vat_amount": str(vat),
        "net_payable": str(net),
        "flags": all_flags,
        "formula": (
            f"Gross AED {gross:,.2f} · Retention ({to_decimal(retention_percent):,.1f}%) AED {retention:,.2f} · "
            f"Advance recovery AED {q2(to_decimal(advance_recovery)):,.2f} · "
            f"Other deductions AED {q2(to_decimal(other_deductions)):,.2f} · "
            f"Subtotal AED {subtotal:,.2f} · VAT ({to_decimal(vat_percent):,.1f}%) AED {vat:,.2f} · "
            f"Net payable AED {net:,.2f}"
        ),
    }


def persist_certificate(
    db: Session,
    *,
    certificate: PaymentCertificate,
    computation: dict,
) -> list[PaymentLine]:
    db.execute(
        PaymentLine.__table__.delete().where(PaymentLine.certificate_id == certificate.id)
    )
    created: list[PaymentLine] = []
    for line in computation["lines"]:
        row = PaymentLine(
            certificate_id=certificate.id,
            project_id=certificate.project_id,
            boq_item_id=uuid.UUID(line["boq_item_id"]),
            description=line["description"],
            unit=line["unit"],
            original_quantity=D(line["original_quantity"]),
            approved_variation_quantity=D(line["approved_variation_quantity"]),
            revised_quantity=D(line["revised_quantity"]),
            previous_quantity=D(line["previous_quantity"]),
            claimed_quantity=D(line["claimed_quantity"]),
            wir_supported_quantity=D(line["wir_supported_quantity"]),
            eligible_quantity=D(line["eligible_cumulative_quantity"]),
            rate=D(line["rate"]),
            amount=D(line["amount"]),
            flags=line["flags"],
            variance_notes=line["formula"],
        )
        db.add(row)
        created.append(row)
    certificate.gross_amount = D(computation["gross_amount"])
    certificate.retention_percent = D(computation["retention_percent"])
    certificate.retention_amount = D(computation["retention_amount"])
    certificate.advance_recovery = D(computation["advance_recovery"])
    certificate.other_deductions = D(computation["other_deductions"])
    certificate.vat_percent = D(computation["vat_percent"])
    certificate.vat_amount = D(computation["vat_amount"])
    certificate.net_payable = D(computation["net_payable"])
    certificate.computation = computation
    certificate.flags = computation["flags"]
    db.flush()
    return created
