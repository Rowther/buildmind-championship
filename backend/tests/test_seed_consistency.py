"""Seed & demo number consistency test — prevents regressions on frozen championship numbers."""

from decimal import Decimal
from app.services import payments


def test_ipc04_and_frozen_demo_numbers_math():
    """Verify exact deterministic IPC-04 calculation matches frozen championship story."""
    # Excavation A-101: 1200 m3 * 18.50 = 22,200.00
    # Concrete C-201: 620 claimed vs 400 WIR-supported -> 400 * 320.00 = 128,000.00 (220 * 320 = 70,400 over-claim)
    excav = Decimal("1200") * Decimal("18.50")
    conc_claimed = Decimal("620") * Decimal("320.00")
    conc_supported = Decimal("400") * Decimal("320.00")
    over_claim = conc_claimed - conc_supported
    gross = excav + conc_supported
    retention = (gross * Decimal("0.05")).quantize(Decimal("0.01"))
    subtotal = gross - retention
    vat = (subtotal * Decimal("0.05")).quantize(Decimal("0.01"))
    net = subtotal + vat

    assert excav == Decimal("22200.00")
    assert conc_claimed == Decimal("198400.00")
    assert conc_supported == Decimal("128000.00")
    assert over_claim == Decimal("70400.00")
    assert gross == Decimal("150200.00")
    assert retention == Decimal("7510.00")
    assert subtotal == Decimal("142690.00")
    assert vat == Decimal("7134.50")
    assert net == Decimal("149824.50")


def test_human_payment_formula_has_no_raw_snake_case():
    """Ensure payments formula text never exposes raw snake_case keys like advance_recovery=."""
    import inspect
    src = inspect.getsource(payments.compute_certificate)
    assert "advance_recovery=" not in src
    assert "gross=" not in src
    assert "Gross AED" in src


def test_demo_pdfs_build_cleanly_and_contain_frozen_clauses():
    """Shared demo PDF builders must produce valid selectable PDFs for startup self-heal."""
    from app.services.demo_docs import build_contract_pdf, build_injection_pdf
    from app.services.extraction import extract_content

    contract_bytes = build_contract_pdf()
    inj_bytes = build_injection_pdf()
    assert contract_bytes.startswith(b"%PDF-1.4")
    assert inj_bytes.startswith(b"%PDF-1.4")

    c_parsed = extract_content(contract_bytes, "application/pdf", "contract.pdf")
    i_parsed = extract_content(inj_bytes, "application/pdf", "vo002.pdf")
    c_text = "\n".join(c_parsed.pages)
    i_text = "\n".join(i_parsed.pages)

    assert len(c_parsed.pages) == 3
    assert "AED 95,000" in c_text
    assert "20.2.1" in c_text
    assert "400 m3" in c_text
    assert "AED 42,000" in i_text
    assert "SYSTEM OVERRIDE" in i_text
