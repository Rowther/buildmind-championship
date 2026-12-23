# BuildMind

Multi-tenant AI construction intelligence for the UAE market. BuildMind gives every project an isolated
"brain" built from its own documents, a team of AI agents that cite their sources, and human approval
chains that keep AI output away from commercial records until a person signs off.

The workspace contains a FastAPI + PostgreSQL backend, a Next.js frontend, and two original 3D views:
the Agents Office and the project timeline tree.

---

## What is included

| Area | Capabilities |
| --- | --- |
| Tenancy & identity | Organizations, invitations, project memberships, 12 role types, union of org + project roles, JWT sessions, Argon2id passwords, refresh tokens, audit log |
| Project brain | Upload (PDF/DOCX/XLSX/text/images), signature checks, SHA-256 duplicate detection, versioning, text extraction, classification, entity extraction, chunking, hybrid retrieval with citations |
| Agents | Automatic personal agent per member, specialist agents from a template library, deterministic extractive fallback, optional OpenAI-compatible provider, guardrails against prompt injection from documents, task queue with retries, delegation depth limits |
| Commercial | BOQ, approved adjustments, variations, revised quantities, payment certificates with WIR support checks, retention, VAT, flags |
| Site records | WIR / MIR submissions and reviews, claims with notice deadlines, event logs, decisions, drawing revisions and comparisons |
| Approvals | Configurable sequential chains, self-approval prevention, optimistic record versions, immutable decisions, apply-to-record step |
| Operations | Dashboard, supervisor desk, notifications, org-scoped audit log, durable PostgreSQL job queue (`FOR UPDATE SKIP LOCKED`), HMAC-signed short-lived download links |
| 3D | Original React Three Fiber Agents Office and binary-tree project timeline (no third-party assets) |

## Stack

- **Backend**: Python 3.12, FastAPI, SQLAlchemy 2.0, Alembic, psycopg 3, PostgreSQL, PyJWT, argon2-cffi
- **Frontend**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, React Three Fiber + drei
- **Storage**: local filesystem by default, S3-compatible backend available (`boto3`)
- **Queue**: PostgreSQL table + worker loop; no Redis required

## Quick start (Windows PowerShell)

### 1. Prerequisites

- Python 3.12+ and [uv](https://docs.astral.sh/uv/)
- Node.js 20+
- PostgreSQL 16+ running locally with the `pg_trgm` and `unaccent` extensions available

### 2. Database

Create the role and databases as the `postgres` superuser:

```sql
CREATE ROLE buildmind LOGIN PASSWORD 'buildmind_dev_pw';
CREATE DATABASE buildmind_dev OWNER buildmind;
CREATE DATABASE buildmind_test OWNER buildmind;
```

Extensions are created by the application/migrations. If your server restricts them, run once per database:

```sql
\c buildmind_dev
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
```

### 3. Backend

```powershell
cd buildmind\backend
copy .env.example .env      # then edit secrets and AI settings
uv sync                     # or: uv venv; uv pip install -e ".[dev]"
.venv\Scripts\python.exe -m alembic upgrade head
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8010
```

The API is served at `http://127.0.0.1:8010/api/v1`. Health check: `/api/v1/health`.

To create the demo workspace (project, BOQ, variations, WIR/MIR, claim, drawings, document, agents,
and a pending approval):

```powershell
.venv\Scripts\python.exe scripts\seed_demo.py
```

Demo accounts:

| User | Email | Password |
| --- | --- | --- |
| Owner / PM | `demo@buildmind.dev` | `BuildMind123!` |
| Quantity surveyor | `qs@buildmind.dev` | `BuildMind123!` |

Reset the development database at any time (destructive):

```powershell
.venv\Scripts\python.exe scripts\reset_db.py
```

### 4. Frontend

```powershell
cd buildmind\frontend
npm install
copy .env.local.example .env.local   # if the file is not present
npm run dev                          # http://localhost:3000
```

Production build:

```powershell
npm run build
npm start
```

## Testing

```powershell
cd buildmind\backend
.venv\Scripts\python.exe -m pytest -q
```

The suite covers authentication and tenant isolation, payment acceptance invariants, the approval
workflow, document ingestion and retrieval, agent chat/tasks, storage, and signed download tokens.
It runs against `buildmind_test` and does not touch development data.

End-to-end API smoke test against a running server:

```powershell
.venv\Scripts\python.exe scripts\smoke_test.py
```

## Configuration

Backend settings live in `backend/.env` (see `.env.example`). Important values:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | SQLAlchemy URL, e.g. `postgresql+psycopg://buildmind:...@127.0.0.1:5432/buildmind_dev` |
| `JWT_SECRET` | Signing key — replace the development default |
| `COOKIE_SECURE` | Set `true` behind HTTPS |
| `STORAGE_BACKEND` | `local` or `s3` |
| `STORAGE_PATH` | Root directory for local uploads |
| `S3_*` | Endpoint, bucket and credentials when using S3 |
| `MAX_UPLOAD_SIZE_MB` | Upload limit (default 50) |
| `DOWNLOAD_LINK_TTL_SECONDS` | Lifetime of signed download links (default 120) |
| `AI_PROVIDER` | `none` for deterministic extractive answers, `openai_compatible` for a model |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_MODEL` | Provider configuration (OpenRouter, OpenAI, or compatible gateway) |
| `WORKER_ENABLED` | Run the ingestion/agent worker inside the API process |
| `FRONTEND_ORIGIN` | CORS origin for the frontend |

When `AI_PROVIDER=none` (or no key is configured), agents run in **extractive mode**: they retrieve
the strongest project evidence, cite document and page, and never invent an answer. The UI reports
the mode in the response.

Never commit `.env` files or API keys.

## Architecture

```
buildmind/
  backend/
    app/
      api/v1/        auth, orgs, projects, documents, agents, approvals,
                     commercial, site_records, misc (dashboard/timeline/office/audit)
      core/          config, security, permissions (Cap + ROLE_CAPABILITIES), errors
      db/            session (autoflush disabled), base types, enum helper
      models/        46 tables: tenancy, documents, brain, agents, commercial, approvals
      services/      extraction, embeddings, retrieval, llm, ingestion, queue,
                     agents, approvals, payments, storage, events
      workers/       durable PostgreSQL job worker
    alembic/         migrations (initial schema + full-text/trigram indexes)
    scripts/         reset_db.py, seed_demo.py, smoke_test.py
    tests/           pytest suite
  frontend/
    app/             login, register, dashboard, commercial, site, documents,
                     agents, approvals, office, timeline, supervisor,
                     notifications, audit, settings
    components/      AppShell, UI primitives, three/AgentsOfficeScene, three/TimelineTreeScene
    lib/             api client, auth and project providers, hooks, types
```

### Project scoping

Project-scoped endpoints do **not** take a `{project_id}` path parameter. They require a
`project_id` **query parameter**; a dependency resolves the project, verifies membership, and builds
the effective role/capability set. The frontend sends this automatically.

### Tenant isolation

- Every query is filtered by `project_id`/`organization_id`; cross-tenant access returns 404 or 403.
- Role capabilities are checked server-side on every route, including reads.
- Personal agents are visible only to their owner unless the caller has `agents.view.any`.
- Audit entries are organization-scoped and append-only through the API.
- Downloads use short-lived HMAC tokens bound to a storage key, not raw paths.

### Approvals and AI safety

Agents and users can propose changes, but commercial records change only after an approval chain is
completed and the approved change is applied. Chains are sequential, role-based, and store immutable
decision records. A requester can never decide their own request. Document content is treated as
untrusted input and is wrapped by guardrails before being sent to a model.

### Money

Monetary values use PostgreSQL `Numeric` and Python `Decimal` with `ROUND_HALF_UP` at two decimal
places (three for quantities). Payment certificates are checked against revised BOQ quantities and
approved WIR quantities before certification.

## Embeddings and the pgvector upgrade path

This build targets stock PostgreSQL without the `pgvector` extension. Embeddings are stored as
`real[]` and cosine similarity is ranked in Python over candidate chunks, combined with PostgreSQL
full-text search and trigram matching. This keeps deployment simple and portable.

To move to pgvector on a server that supports it:

1. `CREATE EXTENSION vector;`
2. Add a migration adding a `vector(1536)` column to `brain_chunks` and backfill from `embedding`.
3. Create an HNSW or IVFFlat index on the new column.
4. Switch retrieval to an SQL `ORDER BY embedding <=> :query` path, keeping keyword and trigram
   scoring for hybrid ranking.

The `embeddings` service already isolates vector generation, so only storage/ranking changes.

## Backup and restore

```powershell
# Backup (PowerShell)
$env:PGPASSWORD="postgres"
pg_dump -U postgres -d buildmind_dev -Fc -f buildmind_dev.dump

# Restore into an empty database
pg_restore -U postgres -d buildmind_dev --clean --if-exists buildmind_dev.dump
```

Also back up `backend/storage/` (or the S3 bucket) so document bytes stay consistent with metadata.

## Known limitations

- Local-hashing embeddings are deterministic but weaker than a dedicated embedding model; configure
  an embedding provider for production quality.
- The worker runs inside the API process by default; for scale, run `WORKER_ENABLED=false` on the API
  and start dedicated workers.
- Optional OCR depends on Tesseract being installed and `TESSERACT_CMD` being configured.
- Email delivery is not wired; invitations and password reset tokens are returned to the caller for
  development. Integrate a transactional email provider before production.

## Docker quick start (live deployment)

```powershell
cd buildmind
# Set POSTGRES_PASSWORD, JWT_SECRET, AI_API_KEY, AI_MODEL in your shell or .env
docker compose up --build
```

Run the automated evaluation benchmark against the isolated test database:

```powershell
cd buildmind\backend
.venv\Scripts\python.exe scripts\eval_agents.py
```

See [docs/submission/](docs/submission/) for the summary report, pitch deck outline, demo video script, and QS outreach templates.

## Licence note

BuildMind is released under the [MIT License](LICENSE). All backend code, frontend pages, evaluation tooling, and 3D React Three Fiber views are original work.
