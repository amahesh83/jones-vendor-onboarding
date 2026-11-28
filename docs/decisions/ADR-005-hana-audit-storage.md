# ADR-005: Store application audit events in HANA

- **Status:** Accepted by the project owner on 2026-11-28
- **Decision owners:** Jones project owner
- **Scope:** VOB application audit events in BTP
- **Supersedes:** the SAP Audit Log service requirement for this application only

## Context

VOB must retain an application audit trail for vendor onboarding actions and record sensitive bank-data reads. The CAP `@cap-js/audit-logging` plugin supports automatic privacy events, but its standard production backend requires the SAP Audit Log premium service. Jones rejected that service's pricing for this project.

VOB already persists its business event timeline in the `jones.vob.AuditEvents` entity. The BTP application database is HANA Cloud behind an HDI container.

## Decision

Store both explicit VOB business audit events and CAP plugin privacy events in `jones.vob.AuditEvents` in the application database. In BTP, this is the app's HANA database; local demo and tests use SQLite. Keep `@cap-js/audit-logging` and its `@PersonalData` annotations, but use VOB's custom `audit-log-to-database` implementation in development, test, hybrid and production profiles. Write events synchronously and directly to the application database in every profile; do not use the CAP outbox for audit events because its queue would store the unsanitized source payload before the custom sink can minimize it. Express routes that bypass CAP handlers write sensitive-read events through the existing `U.audit` helper.

Persist only the event category, actor, timestamp, related request ID, object type and field names. Do not persist bank values, old/new values, or free-text security payloads in audit metadata. The existing event prose remains event-specific and minimized. No SAP Audit Log premium entitlement, service instance, binding or delivery is part of VOB.

## Consequences and controls

- The deployment has one fewer BTP service and avoids Audit Log premium usage charges.
- Audit records share the HANA database and backup lifecycle with the VOB application. Direct writes avoid persisting raw plugin payloads in an outbox; if an audit insert fails, the related request/action fails rather than silently proceeding without its audit event. Live HANA transaction and failure behaviour still needs verification.
- `AuditEvents` has no general update/delete API. Retention scrubs old details and vendor actor identifiers while keeping event type, timestamp and staff actor.
- This is application-level append-only storage, **not an independent tamper-proof log**. A HANA administrator or database compromise could alter the records. Jones must protect database administration and backups; if independent/SIEM-grade audit immutability is required later, it needs a separately approved design and cost decision.
- Local tests use SQLite and verify event sanitization and persistence behavior. Live HANA delivery, backup/restore, retention execution and operational audit review remain unverified until tested in Jones BTP.
- Cloud Foundry platform and process logs remain operational logs in Cloud Foundry; this ADR covers business and privacy audit events, not every runtime diagnostic line.
