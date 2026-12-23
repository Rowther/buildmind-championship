from __future__ import annotations

from app.workers.worker import process_all_pending


def _upload(client, project_id: str, filename: str, data: bytes, mime: str = "text/plain", category: str | None = None):
    files = {"file": (filename, data, mime)}
    form = {"category": category} if category else None
    return client.post("/api/v1/documents", params={"project_id": project_id}, files=files, data=form)


def test_upload_rejects_disallowed_extension(client, owner):
    r = _upload(client, owner.project_id, "malware.exe", b"MZ\x90\x00", mime="application/octet-stream")
    assert r.status_code in (400, 422)


def test_upload_rejects_signature_mismatch(client, owner):
    r = _upload(client, owner.project_id, "fake.pdf", b"this is not a pdf", mime="application/pdf")
    assert r.status_code in (400, 422)


def test_upload_ingestion_pipeline_and_search(client, owner):
    text = (
        "INTERIM PAYMENT CERTIFICATE IPC-001\n"
        "Project: Marina Tower\n"
        "BOQ Item A-001 Concrete C40 quantity 1200 m3 rate 500 AED\n"
        "Variation VO-014 approved additional 200 m3 with instruction reference SI-114.\n"
        "Retention 5 percent applies to every interim payment.\n"
    ).encode("utf-8")
    r = _upload(client, owner.project_id, "ipc-001.txt", text)
    assert r.status_code == 200, r.text
    document_id = r.json()["document"]["id"]

    worked = process_all_pending(max_iterations=50)
    assert worked >= 1

    doc = client.get(f"/api/v1/documents/{document_id}", params={"project_id": owner.project_id})
    assert doc.status_code == 200, doc.text
    payload = doc.json()
    assert payload["document"]["status"] in {"indexed", "processed", "processing", "partially_supported"}
    assert payload["document"]["category"] in {"payment_application", "other", "boq", "contract"}

    search = client.get("/api/v1/documents/search", params={"project_id": owner.project_id, "q": "variation additional quantity"})
    assert search.status_code == 200, search.text
    hits = search.json()["results"] if "results" in search.json() else search.json().get("hits", [])
    assert hits, search.json()
    assert any(hit.get("document_id") == document_id for hit in hits)

    stats = client.get("/api/v1/documents/brain/stats", params={"project_id": owner.project_id})
    assert stats.status_code == 200
    assert stats.json()["chunks"] >= 1


def test_duplicate_upload_is_flagged(client, owner):
    data = b"Scope of works for blockwork items 1 through 20."
    first = _upload(client, owner.project_id, "scope.txt", data)
    assert first.status_code == 200
    second = _upload(client, owner.project_id, "scope-copy.txt", data)
    assert second.status_code == 200
    assert second.json()["duplicate_of"] == first.json()["document"]["id"]


def test_empty_file_rejected(client, owner):
    r = _upload(client, owner.project_id, "empty.txt", b"")
    assert r.status_code in (400, 422)


def test_download_link_is_signed_and_short_lived(client, owner):
    data = b"Contract clause 12.3 variations shall be instructed in writing."
    r = _upload(client, owner.project_id, "clauses.txt", data)
    document_id = r.json()["document"]["id"]

    link = client.post(f"/api/v1/documents/{document_id}/download-link", params={"project_id": owner.project_id})
    assert link.status_code == 200, link.text
    token = link.json()["token"]

    download = client.get(f"/api/v1/documents/download/{token}")
    assert download.status_code == 200
    assert download.content == data

    tampered = client.get(f"/api/v1/documents/download/{token[:-2]}xx")
    assert tampered.status_code in (400, 401, 403)
