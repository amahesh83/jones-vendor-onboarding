# Unconfirmed SAP creation

## DEV incident evidence, 30 November 2026

Read-only inspection of DEV/300 found ZVOB_REQLOG request VOB-2026-00001 marked CREATED for 0000100050 at 18:47:29 by MAYNOR; LFA1 had no matching record. SM13 at that exact time shows a synchronous update termination, restart not possible, in APAR_IBAN_SET_VALIDITY_MAXDATE, include LFI_APAR_IBAN_DUAL_CONTROLU03 line 85, FC080 WHEN_SELECTING_UPDATED_VALIDITY. VENDOR_INSERT remained Initial in the canceled update.

The displayed standard source retries READ_IBAN_FROM_DB ten times and requires the saved validity date to be no later than TIBAN_APAR-VALID_FROM (or initial/max date). Stored POST_IBAN/ITIBAN had VALID_FROM 30.11.2026, while the stored IM_TIBAN_APAR_TAB validity date was blank and XSET_VALIDITY was X. This date mismatch explains the failed condition; live runtime return values were not captured.

SE11 confirmed IBAN_FROM_DATE in both CVIS_EI_BANKDETAIL_DATA and CVIS_EI_BANKDETAIL_DATAX. The custom mapping supplied IBAN but omitted that date. The fix explicitly supplies the SAP application-server date for new IBANs and sets its X marker. Validate with a new synthetic DEV request before treating this as an ECC-verified fix. Do not alter SAP standard source, disable dual control, or repeat the canceled update.

A number can be allocated before persistence completes. It is not evidence of a committed vendor.

New creation requires a CREATED/ALREADY_CREATED response without errors and a separate vendor read-back before CAP publishes CREATED, uploads documents or sends created-number notices. ABAP checks commit completion and LFA1/LFB1/LFM1 after commit. A failed post-commit check cannot roll back an earlier successful commit: treat it as unconfirmed, including possible partial creation.

An admin can use **Recheck SAP vendor** on a completed request. Explicit absence changes it to SAP_ERROR and audits the old number and actor; a transport failure preserves the current state. The old reported number remains for investigation. Retry uses the original request ID. Never delete and recreate the app request or assign the old number manually.

Before retrying an unconfirmed outcome:

1. Establish the actual destination, Cloud Connector mapping, SAP SID and client. A prior connection success does not establish the current route.
2. Check LFA1 for the reported LIFNR, LFB1 for the requested company code and LFM1 for purchasing organisation. Compare with ZVOB_REQLOG using the app request number.
3. Check SM13 for update terminations by the technical user/time; ST22 for dumps; SM21 for system errors. Preserve the app correlation reference and SAP messages. Use SE24/debugging in DEV to inspect MAINTAIN_BAPI correct/defective messages, returned LIFNR and commit sy-subrc.
4. If a complete matching vendor exists, repair the request mapping through a controlled, audited administrator procedure. Do not create another vendor.
5. If no vendor exists, correct the ABAP/update cause. Use **Recheck SAP vendor** on the original completed request; explicit absence with no duplicate match moves it to SAP_ERROR. Then use **Check & reprocess in SAP**. This retains approvals, audits the transition and queues the same request ID with a durable recovery flag. A network error or malformed lookup does not establish absence and never enables this transition.
6. The updated ABAP holds the request lock, checks its stale mapping against LFA1 and orphan LFB1/LFM1 rows, and repeats duplicate checks for VAT, bank identity, name/postcode and country-scoped STCD1. A match blocks recreation with an instruction to maintain the vendor in ECC. If absent, the stale log row can be replaced by the new creation result without manual deletion. SAP may allocate a different number. CAP audits a replacement and supersedes earlier created-number notices so corrected notices can be sent. Partial records require SAP master data remediation first.

Deployment requires both CAP (including the new sapRecoveryRequested HANA column) and the updated ABAP package. Validate on DEV with an induced update failure, a lost response after successful commit, a stale request-log entry and a restart during creation. Parser/unit tests cannot establish ECC commit behaviour. Existing CREATED records are not automatically rewritten by this change. This runbook does not authorize direct database edits.
