# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & run

Spring Boot 2.7 app targeting **Java 8** (pinned in `pom.xml`). Use the wrapper:

```bash
./mvnw clean package              # builds target/avlija-1.0.0.jar
./mvnw spring-boot:run            # runs from source
java -jar target/avlija-1.0.0.jar # runs the packaged jar
```

There are no tests in the project — `./mvnw test` is a no-op.

### Configuration profiles

Config resolution is layered and non-obvious:

- `src/main/resources/application.properties` is the base (SQL Server on `localhost:1433`, HTTPS on port 8000 with the `avlija.p12` keystore). It references env vars `${ANTHROPIC_API_KEY}`, `${DB_USERNAME}`, `${DB_PASSWORD}`, `${KEYSTORE_PASSWORD}`.
- `application-azure.properties` (in `src/main/resources`) overrides for cloud deploy: Azure SQL, HTTPS disabled (fronted by the platform), port 8080. Activate with `--spring.profiles.active=azure`.
- `application-local.properties` at the **repo root** is a gitignored dev-only file with real credentials inline — Spring Boot loads it because it's in the working directory. Use it by launching from the repo root without setting `SPRING_PROFILES_ACTIVE`.
- `Dockerfile` at the repo root is **not** for the app — it builds the Azure SQL Edge image used as the local database (for Render deploys).

## Architecture

Single-module Spring Boot app: `AvlijaApplication` boots the entire thing. All Java lives under `com.avlija.{controller,service,repository,model,config}` — the layering is strict and the whole request path is thin.

### Data layer

The app is **JDBC, not JPA**. Repositories (`BillRepository`, `InvoiceRepository`) use `JdbcTemplate` with hand-written SQL that hardcodes the `avlija.dbo.*` schema (SQL Server). Key tables (inferable from the queries, not from any migration file — there are no migrations in-repo):

- `avlija.dbo.bill` (columns: `id`, `number`, `ddate`, `waiterid`, `total`) — source of truth for individual bills, one per waiter/day/number.
- `avlija.dbo.billdetails` (columns: `billid`, `articleid`, `articlename`, `quantity`, `price`) — line items.
- `avlija.dbo.invoice` (`id`, `number`, `ddate`, `total`, `paid`) — grouped invoices. `number` restarts daily (`getNextDailyNumber` uses `MAX(number) WHERE ddate = ?`).
- `avlija.dbo.invoice_bill` — join table linking bills to invoices.

When adding queries, follow the existing pattern: build `IN (?, ?, ...)` placeholders manually via `Collections.nCopies`, bracket reserved keywords like `[number]`.

### Domain flow

Invoices group multiple bills. The two save paths in `InvoiceService` reflect the two frontends:

- Desktop resolves bills by (`date`, `waiter_id`, `bill_number`) → bill IDs before saving.
- Mobile OCR resolves each bill individually and passes bill IDs directly (`saveInvoiceWithBillIds`).

Both paths go through `@Transactional` methods that insert the invoice, then link bills via `invoice_bill`. Updates re-do the linking (unlink-all-then-relink) rather than diffing.

### Frontend

Static assets under `src/main/resources/static/`, served directly by Spring Boot. No build step, no framework — plain HTML + vanilla JS.

- `index.html` sniffs the user agent and `window.innerWidth <= 600` to redirect to `mobile.html` or `desktop.html`.
- `config.js` sets `API_BASE = window.location.origin` — all fetches are same-origin. Do **not** hardcode absolute URLs.
- `shared.js` provides the modal system (`showModal`, `showConfirm`) used by both pages.
- `invoice.js` is the receipt renderer. It opens `window.open('', '_blank')` with an 80mm-wide print stylesheet **and** POSTs the same data to `/api/printer/print` for the thermal printer path (see below).

`desktop.html` and `mobile.html` are self-contained — each embeds its own CSS and page-specific JS. When touching one, check whether the change also needs to land in the other (e.g., the save flow, the modal styles).

### OCR pipeline (mobile)

`mobile.html` captures a JPEG from the camera, base64-encodes it, and POSTs to `/ocr/scan`. `OcrController` proxies to `api.anthropic.com/v1/messages` with `claude-sonnet-4-6` — the API key stays server-side (`${anthropic.api.key}`). The prompt asks Claude to return `billNum|total|date|waiterId` (pipe-separated, `NULL` for unknowns); the mobile page parses that exact format. If you change the prompt, update the parsing in `mobile.html` and vice versa.

### Thermal printer path (dual output)

`PrinterService` generates raw ESC/POS bytes for an Epson TM-T88iV (80mm). `PrinterController` returns them as `application/octet-stream`. The browser-side receipt in `invoice.js` runs in **parallel** to the printer POST — the browser print window opens unconditionally, and the ESC/POS bytes are fetched separately for a local printer bridge (not yet wired to a WebUSB / WebSocket delivery). Failures on the printer call are swallowed and logged to console; do not make them block the browser print.

### Logging

Log4j2 (not Logback — the starter is explicitly excluded in `pom.xml`). Config is in `src/main/resources/log4j2-spring.xml`: daily-rolling `logs/avlija.log`, 10 MB size cap, 30-day retention, `com.avlija` at DEBUG. `application.properties` sets `logging.level.*` to `ERROR` — the XML file wins for the appender routing but the properties override the level filter, so in production only ERROR-level messages actually land in the file. If you're debugging locally, use `application-local.properties` (which sets DEBUG).

### CORS

`WebConfig` opens CORS to `*` on all endpoints (`GET/POST/PUT/DELETE/OPTIONS`) — assume the frontend can be served from anywhere. Every controller also has `@CrossOrigin(origins = "*")` at the class level (redundant but present).

## Localization

UI copy and code comments are in Serbian (Latin script, `lang="sr-Latn"`). Common terms: `račun` = bill, `konobar` = waiter, `ukupno` = total, `datum` = date, `artikal` = article/item. Keep new UI text in Serbian to match.