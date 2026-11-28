# SAP creation and audit storage

## Creation outbox

Final approval and administrator retry both write a `SapCreationJobs` row in the same database transaction as the change to `CREATING`. A rollback removes both changes. The queue payload holds only the request UUID; it does not copy bank details or credentials.

The worker claims due work with a conditional update and a five-minute lease. SAP is called outside a database transaction. A transient failure stores the next-attempt timestamp; the delays are configurable (development: 1.5 and 3 seconds, normal default: 2 and 5 seconds). Business errors go directly to `SAP_ERROR`. Exhausted unexpected failures leave a failed job and an auditable administrator retry path.

The server drains due work on startup and once per second. Expired leases allow recovery after a process dies. SAP uses the same request number on every attempt and must enforce idempotency in ECC. This is at-least-once delivery, not an exactly-once network guarantee. A durable database is essential: the demo's in-memory database intentionally resets on restart. The process-restart test uses a file-backed SQLite database.

The same job retries created-number notices after SAP reaches `CREATED`; it checks that each template is not already `SENT` before delivery, so a mail retry never calls SAP again. Failed notices are retained in `Notifications`; after automatic retries exhaust, Admin → Email failures can requeue the job using a conditional FAILED→READY update. If a worker crashes after a template becomes SENT but before stale failed attempts are cleared, recovery reconciles the notification state without re-sending that template. Only the administrator retry path can restart a terminal job. The Graph client timeout is 30 seconds, below the five-minute worker lease. Delivery remains at-least-once: network/process failure after Graph accepts a message but before the SENT row commits could still cause a duplicate; SAP and Graph delivery are not exactly-once transactions. Other Graph mail failures fail the initiating action with HTTP 424, which tells the user that the action did not complete.

This is a small application outbox rather than CAP's generic queued-service dispatcher. It keeps the existing creation logic and avoids holding a SQLite transaction during SAP and PDF processing. The CAP audit outbox is disabled so unsanitized plugin payloads are never copied into a queue table; audit events write directly to the application database.

The mock SAP adapter is process-local. The restart test exercises recovery of unprocessed work and repeated worker starts; only SAP DEV can prove ECC idempotency across a crash after a successful remote commit.

## HANA-backed audit log

`@cap-js/audit-logging` remains enabled for CAP privacy annotations, but all profiles use `srv/lib/audit-log-to-database.js` instead of SAP's premium Audit Log service. Every profile writes directly to the application database: local demo and tests use SQLite; hybrid and production use HANA. The audit outbox is disabled because it would queue the raw plugin payload before sanitization. The sink keeps actor, time, event type, request ID, object type and field names only. It never copies old/new field values or free-text security payloads. If an audit write fails, the related request/action fails too; live HANA failure and transaction behaviour must be verified.

The application also writes its explicit business timeline to the same `AuditEvents` table. Custom Express routes bypass CAP service handlers, so authorized bank-data reveals, bank-letter opens and full FIN-010 downloads add `BANK_DATA_VIEWED` rows directly. These contain no bank values. The table has no general update/delete API; retention scrubs older details and vendor actor identifiers while preserving event type, timestamp and staff actor.

Tests verify both explicit sensitive-read rows and CAP plugin event persistence using SQLite. Live HANA writes, backup/restore and production retention behaviour remain unverified. HANA-backed application logging is not an independent tamper-proof audit store: database administrators can alter the database, so Jones must protect HANA access and backups accordingly. See [ADR-005](decisions/ADR-005-hana-audit-storage.md).
