from __future__ import annotations

import uuid
from decimal import Decimal

from app.models import (
    AdjustmentStatus,
    BoqItem,
    PaymentCertificate,
    PaymentStatus,
    ReviewStatus,
    Variation,
    VariationItem,
    VariationStatus,
    Wir,
)
from app.services import payments


def _author(db) -> uuid.UUID:
    from app.core.security import hash_password

    from app.models import User

    user = User(
        email=f"author{uuid.uuid4().hex[:8]}@buildmind.dev",
        full_name="Author",
        password_hash=hash_password("Sup3rSecret!"),
    )
    db.add(user)
    db.flush()
    return user.id


def _boq_item(db, project_id, *, code="A-001", qty="18500", rate="1.00", unit="m2", author=None) -> BoqItem:
    item = BoqItem(
        project_id=uuid.UUID(str(project_id)),
        item_code=code,
        description=f"Item {code}",
        unit=unit,
        original_quantity=Decimal(qty),
        rate=Decimal(rate),
        created_by=author or _author(db),
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def _approved_variation_delta(db, project_id, item, delta: str) -> Variation:
    variation = Variation(
        project_id=project_id,
        variation_number=f"VO-{uuid.uuid4().hex[:4]}",
        title="Added scope",
        status=VariationStatus.APPROVED,
        proposed_cost=Decimal("2000"),
        approved_cost=Decimal("2000"),
    )
    db.add(variation)
    db.flush()
    db.add(
        VariationItem(
            variation_id=variation.id,
            project_id=project_id,
            boq_item_id=item.id,
            description="Extra quantity",
            quantity_delta=Decimal(delta),
            rate=Decimal("1.00"),
            cost_impact=Decimal("2000"),
        )
    )
    from app.models import BoqAdjustment

    db.add(
        BoqAdjustment(
            project_id=project_id,
            boq_item_id=item.id,
            variation_id=variation.id,
            quantity_delta=Decimal(delta),
            reason="Implemented variation",
            status=AdjustmentStatus.IMPLEMENTED,
        )
    )
    db.commit()
    return variation


def _approve_wir(db, project_id, item, quantity: str) -> Wir:
    wir = Wir(
        project_id=uuid.UUID(str(project_id)),
        wir_number=f"WIR-{uuid.uuid4().hex[:4]}",
        activity="Blockwork",
        unit=item.unit,
        boq_item_id=item.id,
        submitted_quantity=Decimal(quantity),
        inspected_quantity=Decimal(quantity),
        approved_quantity=Decimal(quantity),
        status=ReviewStatus.APPROVED,
        created_by=_author(db),
    )
    db.add(wir)
    db.commit()
    return wir


def test_revised_quantity_is_original_plus_approved_variation(db, owner):
    project_id = uuid.UUID(owner.project_id)
    item = _boq_item(db, project_id, qty="18500")
    _approved_variation_delta(db, project_id, item, "2000")

    revised, delta = payments.revised_quantity(db, item)
    assert revised == Decimal("20500.000")
    assert delta == Decimal("2000.000")
    assert payments.approved_variation_quantity(db, item) == Decimal("2000.000")


def test_claim_exceeding_revised_quantity_is_flagged(db, owner):
    project_id = uuid.UUID(owner.project_id)
    item = _boq_item(db, project_id, qty="18500", rate="1.00")
    _approved_variation_delta(db, project_id, item, "2000")
    _approve_wir(db, project_id, item, "21000")

    result = payments.audit_line(db, project_id=project_id, item=item, claimed_quantity=Decimal("21000"))
    codes = {f["code"] for f in result["flags"]}
    assert "EXCEEDS_REVISED_QUANTITY" in codes
    exceed = next(f for f in result["flags"] if f["code"] == "EXCEEDS_REVISED_QUANTITY")
    assert Decimal(exceed["excess"]) == Decimal("500.000")
    assert result["revised_quantity"] == "20500.000"
    assert result["eligible_cumulative_quantity"] == "20500.000"


def test_claim_without_wir_evidence_is_flagged(db, owner):
    project_id = uuid.UUID(owner.project_id)
    item = _boq_item(db, project_id, qty="5000", rate="1.00")
    _approve_wir(db, project_id, item, "1200")

    result = payments.audit_line(db, project_id=project_id, item=item, claimed_quantity=Decimal("1500"))
    codes = {f["code"] for f in result["flags"]}
    assert "UNSUPPORTED_BY_WIR" in codes
    unsupported = next(f for f in result["flags"] if f["code"] == "UNSUPPORTED_BY_WIR")
    assert Decimal(unsupported["unsupported"]) == Decimal("300.000")
    assert result["wir_supported_quantity"] == "1200.000"
    assert result["eligible_cumulative_quantity"] == "1200.000"


def test_certificate_maths_retention_and_vat(db, owner):
    project_id = uuid.UUID(owner.project_id)
    item = _boq_item(db, project_id, qty="1000", rate="10.00")
    _approve_wir(db, project_id, item, "1000")

    computation = payments.compute_certificate(
        db,
        project_id=project_id,
        claimed_by_item={item.id: Decimal("1000")},
        retention_percent=Decimal("5"),
        vat_percent=Decimal("5"),
    )
    assert computation["gross_amount"] == "10000.00"
    assert computation["retention_amount"] == "500.00"
    assert computation["subtotal"] == "9500.00"
    assert computation["vat_amount"] == "475.00"
    assert computation["net_payable"] == "9975.00"
    assert computation["flags"] == []


def test_previous_certified_quantities_reduce_current_period(db, owner):
    project_id = uuid.UUID(owner.project_id)
    item = _boq_item(db, project_id, qty="1000", rate="10.00")
    _approve_wir(db, project_id, item, "1000")

    first = PaymentCertificate(
        project_id=project_id,
        certificate_number="IPC-001",
        status=PaymentStatus.CERTIFIED,
        created_by=_author(db),
    )
    db.add(first)
    db.flush()
    payments.persist_certificate(
        db,
        certificate=first,
        computation=payments.compute_certificate(
            db,
            project_id=project_id,
            claimed_by_item={item.id: Decimal("400")},
            retention_percent=Decimal("0"),
            vat_percent=Decimal("0"),
        ),
    )
    db.commit()

    result = payments.audit_line(db, project_id=project_id, item=item, claimed_quantity=Decimal("600"))
    assert result["previous_quantity"] == "400.000"
    assert result["eligible_this_period"] == "600.000"
    assert result["flags"] == []


def test_api_payment_flow_surfaces_flags(client, owner):
    pid = owner.project_id
    params = {"project_id": pid}
    r = client.post(
        "/api/v1/boq",
        params=params,
        json={"item_code": "C-100", "description": "Screed", "unit": "m2", "original_quantity": "18500", "rate": "1"},
    )
    assert r.status_code == 200, r.text
    item_id = r.json()["id"]

    r = client.post(
        "/api/v1/variations",
        params=params,
        json={
            "title": "Additional screed",
            "status": "approved",
            "proposed_cost": "2000",
            "approved_cost": "2000",
            "items": [{"boq_item_id": item_id, "description": "extra", "quantity_delta": "2000", "rate": "1", "cost_impact": "2000"}],
        },
    )
    assert r.status_code == 200, r.text
    r = client.post(f"/api/v1/variations/{r.json()['id']}/implement", params=params)
    assert r.status_code == 200, r.text

    r = client.post(
        "/api/v1/wir",
        params=params,
        json={"wir_number": "WIR-API-1", "activity": "Screed", "boq_item_id": item_id, "unit": "m2", "submitted_quantity": "1200", "inspected_quantity": "1200", "approved_quantity": "1200", "status": "approved"},
    )
    assert r.status_code == 200, r.text

    r = client.post(
        "/api/v1/payments/compute",
        params=params,
        json={"claimed": [{"boq_item_id": item_id, "quantity": "1500"}], "retention_percent": "0", "vat_percent": "0"},
    )
    assert r.status_code == 200, r.text
    codes = {f["code"] for f in r.json()["flags"]}
    assert "UNSUPPORTED_BY_WIR" in codes

    r = client.post(
        "/api/v1/payments",
        params=params,
        json={"claimed": [{"boq_item_id": item_id, "quantity": "1500"}], "retention_percent": "0", "vat_percent": "0"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert any(f["code"] == "UNSUPPORTED_BY_WIR" for f in body["flags"])

    r = client.get("/api/v1/payments", params=params)
    assert r.status_code == 200
    assert len(r.json()["certificates"]) == 1
