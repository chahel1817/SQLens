# SQLens — Multi-Tenant SQL Performance Analyzer

**SQLens** is a full-stack SQL workbench, query execution analyzer, and real-time telemetry platform built with **Next.js 16**, **Express 5**, and **PostgreSQL**. Every user receives an isolated PostgreSQL schema sandbox (`user_<id>`), writes MySQL-dialect queries that are AST-parsed and compiled to PostgreSQL, and inspects real `EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS)` execution internals, buffer pool cache hits, side-by-side plan comparisons, and schema-validated index recommendations.

---

## High-Level Architecture

```mermaid
flowchart LR
    Client["Client (Next.js 16 + Monaco)"] -->|JWT + REST / SSE| API["Express 5 API (server.js)"]
    API -->|Rate Limiter + Auth| Guard["pg.Pool & Isolation Guard"]
    API -->|Circuit Breaker| AI["OpenRouter LLM + Rule & Index Advisor"]
    Guard -->|IPv4 Session Pooler| PG["PostgreSQL"]
    PG --> Schemas["Tenant Schemas (user_1, user_2, ...)"]
    PG --> History["public.users, query_history, query_benchmarks & saved_queries"]
```

---

## Core Capabilities

### 1. Multi-Tenant Isolation & Connection Pool Hardening
* **Per-User Schema Provisioning ([`authController.js`](server/controllers/authController.js)):** Registration creates a dedicated PostgreSQL schema (`user_<id>`) inside a transaction and issues a 24-hour JWT (`id`, `email`, `schemaName`).
* **Transactional Sandbox Enforcement ([`queryController.js`](server/controllers/queryController.js)):**
  * Validates schema identifiers against `^user_\d+(?:_[a-z0-9_]+)?$`.
  * Standard queries execute inside `BEGIN` with `SET LOCAL search_path TO <schema>` and `SET LOCAL statement_timeout = 8000` (8s cap).
  * `finally` guarantees `ROLLBACK` (if still open), `RESET search_path`, `RESET statement_timeout`, and `client.release()` so pooled connections never leak tenant state.
* **Resilient Pool & Cold-Start Handling ([`connection.js`](server/db/connection.js), [`login/page.tsx`](client/app/login/page.tsx)):**
  * `pg.Pool` configured with `max: 10`, `keepAlive: true`, `connectionTimeoutMillis: 10000`, `idleTimeoutMillis: 30000`, SSL for external hosts (Supabase/Render/Neon), and `queryWithRetry` (up to 3 retries on dropped connections).
  * Auth pages pre-warm `${API_URL}/`, retry transient `502/503/504` wake-up responses, and keep users on a staged launch card until `/dashboard` mounts.

### 2. 4-Stage Query Processing Pipeline & Dialect Bridge
* **AST Parsing & Dialect Compilation ([`mysqlTranslator.js`](server/services/mysqlTranslator.js)):**
  * Uses `node-sql-parser` to parse MySQL input into an AST, extract referenced tables (`tableList`) and statement types, and re-stringify to PostgreSQL with regex post-processing (`AUTO_INCREMENT` → `SERIAL`/`BIGSERIAL`, `TINYINT(1)` → `BOOLEAN`, `DATETIME` → `TIMESTAMP`, `IFNULL` → `COALESCE`, `LIMIT offset, count` → `LIMIT count OFFSET offset`, backtick removal).
  * Supports metadata commands (`SHOW DATABASES`, `SHOW TABLES`, `DESCRIBE`, `SHOW COLUMNS FROM`, `USE`, `CREATE DATABASE`, `DROP DATABASE`, `ANALYZE [TABLE]`).
  * Falls back cleanly to regex translation when AST parsing encounters dialect-specific syntax (e.g., `generate_series`).
* **Execution Plan & Buffer I/O ([`queryController.js`](server/controllers/queryController.js), [`optimizerService.js`](server/services/optimizerService.js)):**
  * Read queries (`SELECT`, `WITH`) run `EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS)` inside `SAVEPOINT sqlens_explain` to capture **Planning Time**, **Execution Time**, **Shared Hit Blocks** (RAM cache), and **Shared Read Blocks** (8KB disk reads).
  * Mutation queries (`INSERT`, `UPDATE`, `DELETE`) run non-`ANALYZE` `EXPLAIN (FORMAT JSON)` so writes never execute twice.
  * Detects **Join Algorithms** (`Nested Loop`, `Hash Join`, `Merge Join`), **Scan Methods**, and **`>10×` Row Cardinality Misestimations** (`Plan Rows` vs `Actual Rows`) with one-click `ANALYZE <table>;` actions.
* **Visualizers ([`PipelineView.tsx`](client/components/PipelineView.tsx), [`VisualPlan.tsx`](client/components/VisualPlan.tsx)):**
  * **Pipeline Tab:** Displays the 4 stages (`Parser` → `Translator` → `Planner & Optimizer` → `Executor & Buffers`), operator/transform pills, compiled PostgreSQL SQL, and a collapsible AST JSON viewer.
  * **Execution Plan Tab:** Interactive tree with cost bars, Est vs. Actual rows, join strategy badges, per-node 8KB page hit/read stats, row-skew alerts, a **Fullscreen Maximizer** (`55%`–`125%` zoom, `Fit`, `Esc` to exit), and a **`Compare Old vs New`** side-by-side plan tree mode.

### 3. Buffer-Cache-Aware Benchmarking & Before/After Comparison
* **Comparable Warm-Cache Orchestration ([`benchmarkService.js`](server/services/benchmarkService.js), [`queryController.js`](server/controllers/queryController.js)):**
  * Executes **1 warm-up pass + 3 measured `EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS)` passes** inside a `READ ONLY` transaction (`SET LOCAL search_path`, `8s` `statement_timeout`) and reports median execution time, planning time, cost, primary scan type, and 8KB buffer hits/reads.
  * Persists query fingerprints in `public.query_history` and benchmark comparisons in `public.query_benchmarks`.
* **Side-by-Side Comparison UI ([`BenchmarkComparison.tsx`](client/components/BenchmarkComparison.tsx)):**
  * **Compare Two Queries (A vs B):** Auto-populates **Query A** from your executed query and generates a schema-aware runnable rewrite for **Query B** (`SELECT *` → real columns, `LIMIT offset, count` → keyset cursor, `IN`/`NOT IN (SELECT ...)` → `EXISTS`/`NOT EXISTS`, `LIKE '%...'` → prefix `LIKE`, `YEAR(col)` → date range), with inline **AI Rewrite** and **Apply Index & Compare**.
  * **Before & After Index:** Measure a query before creating an index, apply `CREATE INDEX`, and re-measure under matching warm-cache conditions, with one-click navigation to **Side-by-Side Execution Plans**.

### 4. Plan- & Schema-Validated Index Advisor & Hybrid Optimization
* **Layer 1 — Rule Engine & Index Advisor ([`optimizerService.js`](server/services/optimizerService.js), [`indexAdvisorService.js`](server/services/indexAdvisorService.js), [`InsightPanel.tsx`](client/components/InsightPanel.tsx)):**
  * **SQL & Plan Rules:** Detects `SELECT *`, `DELETE`/`UPDATE` without `WHERE`, leading-wildcard `LIKE '%...'`, unbounded `SELECT` / `ORDER BY`, `WHERE ... IN (SELECT ...)`, `= NULL` / `!= NULL`, functions in `WHERE`, `Seq Scan`, high-cost nodes (`>500`), in-memory `Sort`, and `>10×` cardinality misestimations.
  * **Specific Composite Index Recommendations:** Inspects `EXPLAIN` (`Seq Scan`, `Filter`, `Sort`), `pg_indexes`, `pg_class.reltuples`, `information_schema.columns`, and recent `query_history` workload to recommend ESR-ordered `CREATE INDEX` statements (equality → range → `ORDER BY ASC/DESC`), showing reason, conditions helped, expected impact + uncertainty, estimated B-Tree storage overhead, similar-index checks, and **Apply Index** with mandatory user confirmation.
  * **Index Hygiene Advisor:** Flags **Duplicate**, **Prefix-Covered**, and **Unused** (`idx_scan = 0` in `pg_stat_user_indexes`) indexes with confirmation-gated `DROP INDEX`.
* **Layer 2 — OpenRouter LLM + 3-State Circuit Breaker ([`optimizerService.js`](server/services/optimizerService.js)):**
  * Calls OpenRouter (`google/gemini-2.0-flash-001` → `openai/gpt-4o-mini` → `meta-llama/llama-3.3-70b-instruct`) with query, plan, and rule signals.
  * **Circuit Breaker (`CLOSED` / `OPEN` / `HALF_OPEN`):** `3` consecutive provider failures trip `OPEN` for `60s`, failing fast in `<1ms` to deterministic rule-based fallback (`aiMeta.source`) instead of blocking on upstream timeouts.

### 5. Noisy-Neighbor Defenses
* **Token-Bucket Rate Limiter ([`rateLimiter.js`](server/middleware/rateLimiter.js), [`queryRoutes.js`](server/routes/queryRoutes.js)):**
  * Per-`userId` buckets: `30` burst / `0.5` tokens/s on `/api/query/run`, `/api/query/seed-demo`, `/api/query/benchmark`, and `/api/query/compare`; `6` burst / `0.1` tokens/s on `/api/query/ai-optimize`.
  * Returns `429 Too Many Requests` with `Retry-After` and exposes `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset` via CORS `exposedHeaders` ([`server.js`](server/server.js)).
* **Per-Tenant Storage Quota ([`quotaService.js`](server/services/quotaService.js)):**
  * Computes live bytes across the user's schemas via `pg_total_relation_size` against a `25 MB` default cap (`TENANT_STORAGE_QUOTA_MB`).
  * Blocks `INSERT`, `CREATE`, `ALTER`, and `SELECT ... INTO` with `413 Payload Too Large` at quota while keeping `SELECT`, `DROP`, `DELETE`, `TRUNCATE`, `SHOW`, `DESCRIBE`, and `ANALYZE` available so tenants can inspect or free space.

### 6. Real-Time Telemetry, Workbench & Supporting Pages
* **Overview, Analytics & Logs ([`statsService.js`](server/services/statsService.js), [`statsRoutes.js`](server/routes/statsRoutes.js), [`TelemetryGrid.tsx`](client/components/TelemetryGrid.tsx), [`QueryHistory.tsx`](client/components/QueryHistory.tsx)):**
  * Streams live per-user updates every `5s` via SSE (`/api/stats/stream`): QPS (1m), P95 latency (24h), slow queries (`>250ms`), 5-minute throughput buckets (last 60m), Index Plan Efficiency %, 8KB Buffer Cache Hit Rate %, `pg.Pool` (`active`, `idle`, `waiting`, `total`), Sandbox Storage Quota %, AI Circuit Breaker state, and execution audit logs.
* **Workbench Tools ([`Workbench.tsx`](client/components/Workbench.tsx), [`sqlIntelliSense.ts`](client/components/sqlIntelliSense.ts), [`SchemaExplorer.tsx`](client/components/SchemaExplorer.tsx), [`QueryLibraryModal.tsx`](client/components/QueryLibraryModal.tsx)):**
  * **Database-Aware Monaco Editor:** Context-aware table and column autocomplete (`FROM`/`JOIN` + `table.`/`alias.` qualification), SQL keyword & snippet function suggestions, Markdown hover tooltips (row counts, types, PKs, indexes), real-time syntax/schema markers, and a live pre-execution risk pill.
  * **Schema Explorer & 1-Click Demo Playground:** Introspects tables, row estimates, sizes, columns, PKs, and indexes (`GET /api/query/schema`), and seeds `departments` (6 rows) + `orders_demo` (3,000 rows) via `POST /api/query/seed-demo`.
  * **Saved Queries, Versioning & Practical SQL Library:** Save queries into folders with descriptions and tags (`public.saved_queries`), automatically track SQL edits as numbered versions (`public.saved_query_versions`), duplicate saved or recent queries in 1 click, and run/save 10 curated examples across **JOINs**, **Window Functions**, **CTEs**, **Indexing**, and **Aggregation**.
  * **Themes & Settings Modal:** `⌘/Ctrl+Enter` execution, 11 color themes (`One Dark`, `One Light`, `Material`, `Monokai`, `Oceanic Next`, `Nord`, `Yeti`, `VS Code`, `Solarized Dark`, `Solarized Light`, `Twilight`), and an interactive **Settings** modal showing sandbox schema, storage quota, circuit breaker state, Read-Only Mode toggle, and local history clearing.
* **Documentation Routes:** `/docs`, `/api-docs`, and `/help`.

### 7. Pre-Execution Security, Risk Validation & Safe `EXPLAIN` Policy
* **Pre-Execution Risk Analyzer ([`querySafetyService.js`](server/services/querySafetyService.js), [`queryController.js`](server/controllers/queryController.js)):**
  * Parses and classifies SQL statements, detects **multi-statement batches**, extracts affected tables with `pg_class.reltuples` row estimates, and scores queries (`Low` / `Medium` / `High` / `Critical`) for patterns such as `SELECT` without `LIMIT`, `DELETE`/`UPDATE` without `WHERE`, `DROP`/`TRUNCATE`, broad `UPDATE`s, Cartesian `JOIN`s, and recursive CTEs.
  * **Destructive Confirmation Gate:** Returns `409 Conflict` (`requiresConfirmation: true`) for destructive or multi-statement SQL until explicitly confirmed in the UI modal.
  * **Read-Only Mode:** Enforces both application-layer blocking (`422`) and PostgreSQL kernel-level `SET LOCAL transaction_read_only = on`.
  * **Safe `EXPLAIN` Policy:** Never runs `EXPLAIN (ANALYZE, BUFFERS)` on mutations, data-modifying CTEs (`WITH ... INSERT/UPDATE/DELETE`), or queries containing potentially side-effecting functions (`nextval`, `setval`, `pg_sleep`, `random`, `clock_timestamp`, `dblink`, etc.), downgrading safely to plan-only `EXPLAIN (FORMAT JSON)`.

---

## API Reference

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/signup` | Public | Create user + isolated `user_<id>` PostgreSQL schema |
| `POST` | `/api/auth/login` | Public | Verify credentials and return JWT |
| `GET` | `/api/query/schema` | JWT | List tables, columns, row estimates, sizes, and indexes in tenant schema |
| `GET` | `/api/query/benchmarks` | JWT | List recent saved Before/After query benchmark comparisons |
| `POST` | `/api/query/seed-demo` | JWT + Rate Limit | Seed `departments` + `orders_demo` (3,000 rows) |
| `POST` | `/api/query/inspect` | JWT + Rate Limit | Pre-flight SQL risk classification, affected tables, and safe EXPLAIN policy |
| `POST` | `/api/query/run` | JWT + Rate Limit + Quota | Validate risk/read-only policy, translate, execute, run safe `EXPLAIN`, and log telemetry |
| `GET` | `/api/query/saved` | JWT | List user's saved queries, folders, tags, and version history |
| `POST` | `/api/query/saved` | JWT | Save a new SQL query (`v1`) with folder, description, and tags |
| `PUT` | `/api/query/saved/:id` | JWT | Edit a saved query (auto-increments version when SQL changes) |
| `POST` | `/api/query/saved/:id/duplicate` | JWT | Duplicate an existing saved query |
| `DELETE` | `/api/query/saved/:id` | JWT | Delete a saved query |
| `POST` | `/api/query/benchmark` | JWT + Rate Limit | Run 1-warmup + 3-pass `READ ONLY` baseline or after-index benchmark |
| `POST` | `/api/query/compare` | JWT + Rate Limit | Compare Query A vs Query B under matching warm-cache conditions |
| `POST` | `/api/query/ai-optimize` | JWT + Rate Limit | Run OpenRouter AI optimization (with circuit breaker + fallback) |
| `GET` | `/api/stats/dashboard` | JWT | Per-user QPS, P95, `pg.Pool`, storage quota, and circuit state |
| `GET` | `/api/stats/slow-queries` | JWT | Recent queries exceeding `250ms` |
| `GET` | `/api/stats/analytics` | JWT | 60m throughput buckets, index efficiency %, and buffer cache hit % |
| `GET` | `/api/stats/logs` | JWT | Recent 20 query execution audit entries |
| `GET` | `/api/stats/stream` | JWT (`?token=`) | SSE stream pushing all telemetry every `5s` |

---

## Technology Stack

* **Frontend:** Next.js `16.2.4` (App Router + Turbopack), React `19.2.4`, TypeScript, `@monaco-editor/react`, `lucide-react`, CSS Modules
* **Backend:** Node.js, Express `5.2.1`, `pg` (`8.20.0`), `node-sql-parser` (`5.4.0`), `jsonwebtoken`, `bcryptjs`
* **Database:** PostgreSQL 14+ (multi-schema isolation, `EXPLAIN (FORMAT JSON, ANALYZE, BUFFERS)`)

---

## Project Structure

```text
sqlens/
├── client/
│   ├── app/
│   │   ├── api-docs/page.tsx       # REST & SSE API reference page
│   │   ├── dashboard/              # Auth-guarded dashboard layout, page, and loading fallback
│   │   ├── docs/page.tsx           # Platform documentation
│   │   ├── help/page.tsx           # FAQ & support
│   │   ├── login/page.tsx          # Cold-start resilient login & engine status probe
│   │   └── signup/page.tsx         # Password-rule validated signup
│   └── components/
│       ├── DashboardPage.tsx       # Main shell, SSE subscription, settings modal, query/benchmark orchestration
│       ├── Workbench.tsx           # Monaco editor, Read-Only toggle, risk banner, confirmation modal, tabs
│       ├── sqlIntelliSense.ts      # Database-aware autocomplete, hover tooltips, syntax & live risk checker
│       ├── QueryLibraryModal.tsx   # Saved queries (folders/tags/versions) & Practical SQL Library
│       ├── BenchmarkComparison.tsx # Before vs After Query A/B & index comparison UI
│       ├── PipelineView.tsx        # 4-stage AST / translator / planner / buffer inspector
│       ├── VisualPlan.tsx          # Execution tree, side-by-side plan diff, join badges, fullscreen zoom
│       ├── InsightPanel.tsx        # Specific index advisor, hygiene warnings, AI analysis
│       ├── SchemaExplorer.tsx      # Live schema tree + 1-click 3,000-row demo seeder
│       ├── TelemetryGrid.tsx       # Overview KPIs, health cards, throughput & buffer analytics
│       └── QueryHistory.tsx        # Audit logs table
└── server/
    ├── server.js                   # Express app & CORS exposedHeaders
    ├── init_db.js                  # Initializes public.users, query_history, and query_benchmarks
    ├── db/connection.js            # pg.Pool, queryWithRetry, ensureTelemetrySchema, getPoolStats
    ├── middleware/
    │   ├── authMiddleware.js       # JWT Bearer / SSE query-token verification
    │   └── rateLimiter.js          # Per-user token-bucket rate limiter
    ├── routes/                     # authRoutes.js, queryRoutes.js, statsRoutes.js
    ├── controllers/                # authController.js, queryController.js
    └── services/
        ├── mysqlTranslator.js      # AST MySQL -> PostgreSQL compiler & dialect transforms
        ├── optimizerService.js     # Rule engine, runnable SQL proposals, OpenRouter AI + circuit breaker
        ├── indexAdvisorService.js  # Plan/schema/workload index recommendations & hygiene checks
        ├── benchmarkService.js     # Warm-cache 3x median benchmarking & Before/After deltas
        ├── quotaService.js         # Per-tenant pg_total_relation_size quota enforcement
        ├── querySafetyService.js   # Pre-execution SQL risk analyzer, read-only & safe EXPLAIN policy
        ├── savedQueryService.js    # Saved queries, folders, tags, duplication & version history
        └── statsService.js         # User-scoped QPS, P95, slow queries, and buffer analytics
```

---

## Local Setup

### 1. Prerequisites
* Node.js v18+
* PostgreSQL 14+ (local instance or cloud IPv4 Session Pooler URL)

### 2. Install Dependencies
```bash
cd server
npm install

cd ../client
npm install
```

### 3. Configure Environment Variables
Create `server/.env`:
```env
PORT=5000
DATABASE_URL=postgresql://your_user:your_password@localhost:5432/sql_optimizer
JWT_SECRET=your_super_secret_key
OPENROUTER_API_KEY=your_openrouter_key   # Optional: falls back to rule-based analysis if omitted
OPENROUTER_MODEL=google/gemini-2.0-flash-001
TENANT_STORAGE_QUOTA_MB=25
```

Create `client/.env.local`:
```env
NEXT_PUBLIC_API_URL=http://localhost:5000
```

### 4. Initialize the Database & Start Services
```bash
# Initialize public.users, public.query_history, and public.query_benchmarks
cd server
node init_db.js

# Start Express API (http://localhost:5000)
npm run dev
```

In a second terminal:
```bash
# Start Next.js client (http://localhost:3000)
cd client
npm run dev
```
