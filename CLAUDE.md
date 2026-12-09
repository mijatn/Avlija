# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Avlija: Spring Boot 2.7 (Java 8) app for a restaurant that groups POS bills ("računi") into invoices ("Grupni Račun"). It reads an existing SQL Server `avlija` database (tables `bill`, `billdetails`, `invoice`, `invoice_bill`) and serves a static vanilla-JS frontend from the same process. Tests run against an in-memory H2 database, not SQL Server (see "Running").

## Commands

Java 8 is required (`.mise.toml` pins `nix:jdk8`; run `mise install`, then prefix commands with `mise exec --` if `JAVA_HOME` isn't set). Use the Maven wrapper:

- Build: `./mvnw clean package` (runs the tests; add `-DskipTests` to skip them)
- Test: `./mvnw test` (single test: `./mvnw test -Dtest=ClassName#method`). No SQL Server needed, see "Mock database" below.

`.mvn/wrapper/maven-wrapper.properties` downloads Maven from Maven Central. If Maven Central is unreachable, pass `-s <settings.xml>` that mirrors `*` to an accessible repository.

## Running

### Real SQL Server (dev machine, bash)

The shell snippets below are for a developer machine. Production is a Windows service, see the next section. Needs SQL Server reachable at the URL in `application.properties` (`localhost:1433`, database `avlija`). Secrets come only from env vars, with no defaults, and startup fails with "Could not resolve placeholder" if one is unset (use an empty value for `ANTHROPIC_API_KEY` to run without OCR; `/ocr/scan` then returns an error JSON):

```
export DB_USERNAME=... DB_PASSWORD=... KEYSTORE_PASSWORD=... ANTHROPIC_API_KEY=...
cp src/main/resources/static/config.js.template src/main/resources/static/config.js   # once; gitignored, must exist before building
# once: create avlija.p12 in the working dir (keytool command is in application.properties; gitignored)
./mvnw clean package -DskipTests
java -jar target/avlija-1.0.0.jar        # run from the directory containing avlija.p12
```

Or `./mvnw spring-boot:run` for development. The app serves **HTTPS on port 8000** (`https://localhost:8000`; the keytool certificate is self-signed, so browsers warn). A local `.env` / `application-local.properties` is gitignored, but Spring does not read `.env` by itself: export the variables or use your IDE.

Azure: set `SPRING_PROFILES_ACTIVE=azure` (`application-azure.properties`: Azure SQL at `avlija.database.windows.net`, plain HTTP on port 8080, `DB_USERNAME`/`DB_PASSWORD` for Azure SQL). Not exercised from this repo, so check whether it still wants `KEYSTORE_PASSWORD`.

Logging uses Log4j2 (`log4j2-spring.xml`); Logback is explicitly excluded in `pom.xml`, so keep those exclusions when adding starters. Default level is ERROR, written to `logs/avlija.log`.

### Production (Windows service via NSSM)

In production the app runs as a Windows service managed by NSSM, wrapping `java -jar avlija-1.0.0.jar` (Java 8 on the server). The real values for the items in angle brackets (service name, install folder) are not recorded in this repo; fill them in:

- The service's startup directory (`AppDirectory`) must be the folder containing `avlija.p12`: the keystore path is relative (`server.ssl.key-store=avlija.p12`), and `logs/avlija.log` is also created relative to it.
- The four secrets must be visible to the service process, because Windows services don't see a user's shell or any `.env` file. A missing one makes the service fail at startup with "Could not resolve placeholder". Variables (names are exact and case-insensitive on Windows):

  | Variable | Used for |
  |---|---|
  | `DB_USERNAME` | SQL Server login (`spring.datasource.username`) |
  | `DB_PASSWORD` | SQL Server password (`spring.datasource.password`) |
  | `KEYSTORE_PASSWORD` | password of `avlija.p12` (`server.ssl.key-store-password`) |
  | `ANTHROPIC_API_KEY` | receipt OCR (`anthropic.api.key`); an empty value disables OCR but must still be defined |

  Option 1 (preferred, no NSSM involvement): set them as Windows **system** environment variables. GUI: Start, "Edit the system environment variables", Environment Variables, then under *System variables* click New for each. Or from an elevated prompt: `setx DB_USERNAME "value" /M` (repeat per variable; `/M` means machine-wide, without it the variable is only for your user and the service won't see it; quote values containing spaces or `&`, and avoid `%` in values). Restart the service afterwards, and reboot the machine if it still doesn't see the new values (services get their environment from the Service Control Manager). Trade-off: system variables are visible to every process and user on the machine.

  Option 2: set them on the service only with NSSM `AppEnvironmentExtra` (one `NAME=value` per line, see the commands below). Scoped to this service, stored in the registry under the service's key.
- Typical commands (elevated prompt): `nssm install <service> "<path>\java.exe" -jar "<folder>\avlija-1.0.0.jar"`, `nssm set <service> AppDirectory "<folder>"`, `nssm set <service> AppEnvironmentExtra DB_USERNAME=... DB_PASSWORD=... KEYSTORE_PASSWORD=... ANTHROPIC_API_KEY=...` (only for option 2), `nssm edit <service>` for the GUI, `nssm restart <service>`.
- Deploying a new build: build the jar (`mvnw.cmd clean package -DskipTests` on Windows), **stop the service first** (Windows keeps the running jar locked, so it can't be overwritten), copy `target\avlija-1.0.0.jar` over the old one, then start the service. Static files (`config.js` included) are packaged inside the jar, so `config.js` must exist before building, and frontend changes also need a new jar.
- Serves HTTPS on port 8000; make sure the Windows firewall allows it.

### Mock database (no SQL Server, keystore or env vars)

The `mock` profile (`src/test/resources/application-mock.properties`) runs everything on in-memory H2 in `MODE=MSSQLServer`: HTTP on port 8080, data resets on every restart. Schema and seed data are in `schema-mock.sql` / `data-mock.sql` (waiters 1 and 2, bills 1-30 each, all on 2026-12-08, one open night audit). To run the app on it:

```
./mvnw -q test-compile dependency:build-classpath -Dmdep.includeScope=test -Dmdep.outputFile=/tmp/cp.txt
java -cp target/test-classes:target/classes:$(cat /tmp/cp.txt) com.avlija.AvlijaApplication --spring.profiles.active=mock
```

Then open `http://localhost:8080`. `./mvnw spring-boot:run -Dspring-boot.run.profiles=mock -Dspring-boot.run.useTestClasspath=true` does NOT work: the profile isn't applied and startup fails on `${ANTHROPIC_API_KEY}` (cause not found). `./mvnw test` activates the same profile (`@ActiveProfiles("mock")`).

The production SQL runs unchanged on H2 except `getMaxDate`/`getActiveNightAuditDate`, which use `CONVERT(varchar, x, 23)` that H2 can't parse; `src/test/.../MockBillRepository` overrides just those two. When adding SQL, keep it H2-parseable or override it there. H2 is test-scope only, so it is not in the production jar. A passing mock run does not prove the SQL works on real SQL Server.

## Architecture

Layered: `controller` → `service` → `repository` (Spring `JdbcTemplate`/`SimpleJdbcInsert`, raw SQL with hardcoded `avlija.dbo.` table prefix; no ORM). `model` holds plain DTOs.

- `/bills/*` (BillController/BillService/BillRepository): resolve, validate and summarise bills identified by (date, waiterId, bill number) or by bill IDs; list waiters/bills; check whether a bill is already linked to an invoice; `/active-audit` returns the active night-audit date.
- `/invoice/*` (InvoiceController/InvoiceService/InvoiceRepository): create/update/delete/list invoices and link bills via `invoice_bill`. Invoice numbers are per-day (`MAX(number)+1` for a given `ddate`). There are both `*-by-ids` and bill-number-based variants of save/update endpoints; service write methods are `@Transactional` (update = unlink all, relink, update total).
- Concurrent use: `BillLockService` keeps an in-memory, per-bill reservation (`POST /bills/lock|unlock|heartbeat`, held by a per-tab `CLIENT_ID` from `shared.js`, 2 min TTL refreshed by a 60 s heartbeat that stops after 5 min of user inactivity, so a racun frees about 6-7 min after the last activity, so idle open tabs free their bills). The UI locks a bill right after `resolve` and unlocks on remove/clear/save/`pagehide`. `save-by-ids`/`update-by-ids` take `client_id` and re-check on the server: they re-acquire all reservations atomically (`tryLockAll`, holding them until after commit) and reject bills held by another client or already in another invoice per `invoice_bill`, returning HTTP 409 `{message}` via `ApiExceptionHandler`. `GET /bills/by-waiter` takes `client_id` and flags each bill `locked` when someone else holds it, and the bill picker greys those out and refreshes every 10 s and on window focus. `shared.js` shows a banner after 4 min idle warning that the reservation is about to lapse; pages define `hasSelectedBills()` (used by the leave-page prompt, the idle banner and the "Novi"/date-change confirms). Single-process only: it won't work across multiple app instances.
- `/ocr/scan` (OcrController): receives a base64 receipt image, calls the Anthropic Messages API directly with `RestTemplate` (model hard-coded as `MODEL`, currently `claude-sonnet-4-6`) and parses a pipe-delimited reply `billNum|total|date|waiterId`. Unlike the other features, all logic lives in the controller (no service).
- `/api/printer/print` (PrinterController/PrinterService): builds raw ESC/POS bytes for an invoice and returns them as `application/octet-stream` (`receipt.bin`). The server doesn't talk to a printer; the browser (`invoice.js`) fetches the bytes. Tunable via optional `printer.enabled|model|width|papercut` properties (defaults in `PrinterService`); when disabled it returns an empty body.
- CORS is wide open (`WebConfig` plus `@CrossOrigin` on controllers).

Frontend (`src/main/resources/static/`): `index.html` is served by `HomeController` at `/` and routes to `desktop.html` or `mobile.html`. Each page has its own `desktop|mobile.css` and `desktop|mobile.js`. Plain global scripts load in this order: `config.js`, `shared.js` (modals, formatting), `invoice.js` (invoice/receipt printing, shared by both pages), then the page script. Inline `onclick=` handlers depend on those globals, so don't convert to ES modules without updating them. Dates are exchanged as `yyyy-MM-dd` strings; UI formats as `dd.MM.yyyy`.

Gotcha: `formatNum` is defined in both `shared.js` (European `1.234,50`) and `invoice.js` (en-US `1,234.50`). `invoice.js` loads later, so its version wins on every page.

`ai-coding-tools/` holds tracked process notes (e.g. `processes/rules-of-engagement.md`), not part of the app.
