# ECC side: ABAP package ZVOB (install guide)

Creation hardening: VERIFY IN DEV the installed VMD_EI_API update task behaviour, COMMIT WORK AND WAIT sy-subrc and buffered-table bypass for LFA1/LFB1/LFM1. Exercise an update termination and stale ZVOB_REQLOG entry before deploying. See [creation recovery](sap-creation-recovery.md).

The CAP app talks to ECC only through the small REST API in `abap/src/`, reached via a BTP destination and the Cloud Connector. ABAP 7.50 syntax only (ECC 6.0 EHP8).

> **Status: packaged sources, not compiled in SAP.** The abapGit package now includes class/interface descriptors, package metadata, the idempotency table and ABAP Unit sources. A local ABAP parser check is available, but is not an ECC compilation or an ABAP Unit execution. Every `VERIFY IN DEV` item must be checked in Jones DEV before transport.

## Objects

| Object | Purpose |
|---|---|
| `ZCL_VOB_REST_HANDLER` | ICF handler for `/sap/zvob/v1/`, including read-only lookups and confirmation-state routes |
| `ZCL_VOB_VENDOR_SERVICE` | Read-only SAP lookups; maps JSON to `VMDS_EI_MAIN`, creates through `VMD_EI_API=>MAINTAIN_BAPI`, records request UUID/company/payload fingerprint, and verifies central/company-code confirmation status |
| `ZCL_VOB_DUPLICATE_CHECK` / `ZIF_VOB_DUPLICATE_STORE` | Normalises the flat duplicate query and delegates persistence to an injectable interface; ABAP Unit uses a local store double |
| `ZCL_VOB_DUPLICATE_STORE` | LFA1 VAT/name-postcode and TIBAN/LFBK IBAN matches, merged per vendor |
| Table `ZVOB_REQLOG` | `MANDT`, `REQUEST_ID` CHAR20 (key), `VOB_REQUEST_ID` CHAR36, `COMPANY_CODE`, `PAYLOAD_HASH` CHAR64, `LIFNR`, `STATUS`, and creator/date/time. Proof fields are persisted with vendor creation in the same commit |

## Install

1. Create a transportable package `ZVOB` in DEV. Generate the offline abapGit ZIP using `npm run package:abap` on Windows PowerShell, or ZIP the **contents** of `abap/` (including `.abapgit.xml` and `src/`). The ZIP root must contain `.abapgit.xml`, not an enclosing `abap` folder.
2. In abapGit create an offline repository for `ZVOB`, import that ZIP, review and activate the DDIC table, interface, duplicate-store/check classes and vendor/REST classes. Existing `ZVOB_REQLOG` rows will have blank proof fields; the new confirmation endpoints intentionally reject those legacy rows until a controlled reconciliation fills their provenance. Do not try to use this repository root as an online ABAP-only repository: the abapGit root is the `abap/` export.
3. Work through every `VERIFY IN DEV` item:
   - `/UI2/CL_JSON` availability (else replace with sXML JSON writer/reader)
   - `T024E-EKOTX` and `T024E-BUKRS` availability/meaning in this ECC build; confirm returned purchasing orgs and company assignments in SE16N
   - confirm `T001` and exact `BNKA` lookup fields `BANKS`, `BANKL`, `BANKA`, `SWIFT` against SE16N; returned bank data must never include bank accounts or enumerate all banks
   - compare LFB1 `AKONT` and `ZTERM` aggregates against complete ECC table queries; only a sole nonblank value covering every LFB1 row is suggested as a default
   - verify payment-method choices against T042E (`ZBUKR` company code, `ZLSCH` method) joined to T042Z (`LAND1`, `ZLSCH`, `TEXT1`); do not use LFB1 `ZWELS` usage aggregates as the allowed-method list
   - verify T052/T052U `ZTERM`, `ZTAGG`, `SPRAS`, and `TEXT1` join and returned labels; payment terms shown in Finance must come from this live lookup
   - verify LFB1 `ZUAWA` (sort key) and `REPRF` (check double invoice), their `VMDS_EI_*` payload component names/types, and company-code aggregates; use a default only when every LFB1 row has the same value
   - verify LFM1 `ZTERM`, `WAERS`, `WEBRE`, and `KZAUT` names/values; compare full purchasing-org `0002` aggregates with SE16N
   - `VMD_EI_API=>MAINTAIN_BAPI` parameter names and `VMDS_EI_*` structure/field names (bank IBAN field, purchasing `WEBRE`, withholding tax structure)
   - confirm that the CAP `confirmationFingerprint` is 64 hexadecimal characters and that `VOB_REQUEST_ID` is the CAP request UUID; the persisted value must match the create payload used by CAP
   - verify `LFA1-CONFS` and `LFB1-CONFS` meanings (`space` confirmed, `1` pending, `2` rejected) and that both scopes are required by the approval contract
   - verify `IF_HTTP_REQUEST->GET_FORM_FIELD` returns URL query values for the GET confirmation route
   - **VERIFY IN DEV:** import and activate the recorded FK08 BDC adapter, then test `CALL TRANSACTION 'FK08'` in background mode with a synthetic vendor whose central and company-code statuses are pending. Confirm both scopes are read back as confirmed; verify BDC messages and authorization failures leave the request in confirmation error. The checked-in screen sequence comes from DEV recording `ZVOB_FK08` (0505, then 0530 `=CONF`, then 0530 `=UPDA`) and has only been manually exercised for vendor 100051 where the company-code scope was already confirmed
   - ensure the create destination authenticates as `CPICONNECT` and the separate `VOB_ECC_CONFIRM` destination authenticates as an independently authorized confirmer (`VOB_TEST` in DEV); the code compares `ZVOB_REQLOG-CREATED_BY` with `SY-UNAME` and rejects same-user confirmation
   - do not make confirmation return success by changing `CONFS`, confirmation timestamps, or TIBAN directly
   - `BAPI_BANK_CREATE` parameter for update/test mode
   - how the new LIFNR is returned in `ES_MASTER_DATA_CORRECT`
   - IBAN duplicate join against `TIBAN`/`LFBK`: bank control key, leading zeros and validity handling
   - GOS attachment (`SCMS_BASE64_DECODE_STR`, `SCMS_XSTRING_TO_BINARY`, `SO_FOLDER_ROOT_ID_GET`, `SO_DOCUMENT_INSERT_API1`, `BINARY_RELATION_CREATE_COMMIT`), their structures/parameters, `LFA1` object key, MIME/file handling, rollback and authorisations
   - `ENQUEUE_E_TABLE` generic table-lock key layout and lifetime for `ZVOB_REQLOG`; test concurrent requests with identical request IDs
   - vendor and request-log updates must participate in the same LUW; confirm the standard vendor API does not commit internally
   - all DDIC types in the payload and XML table metadata, especially contact and bank types
   - whether CVI/BP synchronisation is active (SAP KBA 3738190)
4. SICF: create node `/sap/zvob/v1` with handler `ZCL_VOB_REST_HANDLER`, logon via the technical user.
5. Technical user (system user) with minimum read permissions for lookup tables plus the existing vendor permissions: `F_LFA1_APP`, `F_LFA1_GRP` (YBIV, YBCS, YBSP, YBVE), `F_LFA1_BUK` (onboarding-enabled codes), `M_LFM1_EKO`, `F_BNKA_MAN` only if bank creation remains enabled, GOS, `S_ICF`. Basis to confirm. The lookup endpoints do not return vendor names or bank-account details.
6. Cloud Connector: map a virtual host to ECC and expose **only** the path `/sap/zvob/v1/`.
7. BTP destination `VOB_ECC` (OnPremise, basic auth with the technical user, URL = virtual host).

## Test sequence in DEV

1. Admin page → **Test SAP connection** (calls `/ping`).
2. Verify the GET lookup endpoints through BTP; compare company codes, purchasing orgs, exact country/key BNKA results, T042E/T042Z payment methods for the selected company code, T052/T052U payment terms, and LFB1/LFM1 aggregates (including `ZUAWA` and `REPRF`) with SE16N.
3. Simulate one vendor per account group (YBIV, YBCS, YBSP, YBVE) from the Finance step.
4. Create one test vendor per account group; check in XK03 (address, bank, selected company code, purchasing org, payment terms).
5. Retry the same request: must return `ALREADY_CREATED`, no second vendor.
6. Run ABAP Unit for `ZCL_VOB_DUPLICATE_CHECK`: identifier normalisation, no database call for an empty query, and preservation of a blocking result. These tests use a store double and no real vendor data. Record actual test counts and results from DEV.
7. Simulate with a missing bank, then verify no BNKA/vendor/request-log change was committed. Simulate with each RCT/CIS setup; the withholding-tax mapping is still a `VERIFY IN DEV` integration gap and must be completed/validated before go-live.
8. Upload a synthetic PDF, verify GOS in XK03, force an attachment error and check HTTP/business error reporting. The REST attachment route must not report success on a failed result.
9. Inject a failure before the single commit and verify neither the vendor nor the request-log record persists. Repeat and run two concurrent calls; confirm one vendor number.
10. Create a synthetic vendor through `VOB_ECC`, then call `POST /vendors/{lifnr}/confirm` through `VOB_ECC_CONFIRM`. Verify the SAP user is the separate confirmer, FK08 applies the pending changes, and `GET /vendors/{lifnr}/confirmation` returns true only after both LFA1 and the selected LFB1 scope are confirmed. Exercise the confirmation-only retry after a simulated confirmation failure; it must not call vendor creation again.

## Local verification limits

`npm run lint:abap` parses the exported source with the configured on-premise 7.50 language target. It does not resolve Jones-specific SAP structures or execute tests. Full semantic compilation, function-module signatures, account-group number assignment, withholding-tax mapping, attachment behaviour and live authorisations remain SAP DEV checks.
