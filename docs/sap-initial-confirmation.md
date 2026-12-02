# Initial creation confirmation

Owner request, 30 November 2026: use purchasing organisation 0002 for all application transfers, including recovery. SAP remains authoritative for whether 0002 exists. Existing vendor 100051 is not modified by this source change; maintain or extend its purchasing data in ECC.

Vendor 100051 shows F2 224 and IBAN valid-from 31.12.9999. The inspected DEV routine APAR_IBAN_SET_VALIDITY_MAXDATE explicitly substitutes this date while bank confirmation is pending. SAP KBA 3198895 and 3401571 describe restoration to the creation date after confirmation; KBA 3597128 also lists ECC as affected. Do not overwrite TIBAN dates to conceal an unconfirmed bank record.

The desired integration is a confirmation step limited to a newly created VOB vendor, tied to the exact finance-approved payload and its approval audit evidence, with confirmation errors visible to the business. Later ECC edits must continue through normal dual control. A caller-supplied approved=true flag is insufficient proof.

DEV investigation: FK08 runs SAPMF02K screen 0505 with authorization object F_LFA1_APP. VMD_EI_API=>SET_LFA1_CONFS_DIRECT is PRIVATE and sets CONFS to '1' (pending); it is not a public confirmation API. A standard FK08 BDC sequence has now been recorded and exercised manually in DEV; the corresponding ABAP adapter is implemented in the export but still needs import, activation and an HTTP test through the separate confirmation destination. Do not clear CONFS/CONFS-related timestamps directly, modify SAP standard, or disable global sensitive-field configuration.

## Verified investigation, 1 December 2026

The full authenticated SAP KBA [3749979](https://me.sap.com/notes/0003749979), version 1, released 27 May 2026, addresses exactly this requirement and lists ECC among its environments. Its cause explains that creation is included in sensitive-field change processing; standard configuration cannot exclude creation while retaining checks on subsequent changes. Its resolution classifies this as standard behavior. This is not an inference from the public preview: the Cause and Resolution were read in SAP for Me.

Read-only inspection in DEV client 300 corroborated this:

- `CVI_EI_API=>CHECK_SENSITIVE_FIELDS` reads the configured entries from `T055F` for the account type and selected fields. The inspected method exposes no origin or initial-creation exemption.
- `VMD_EI_API=>CHECK_SENSITIVE_FIELD_LFA1` explicitly handles an empty old record: a nonempty new configured sensitive field is sensitive.
- `VMD_EI_API=>SET_LFA1_CONFS` checks LFA1, LFAS, LFBK, TIBAN and LFZA and sets the central confirmation status to pending. It contains no VOB-specific extension or bypass parameter.
- `SAPMF02K`, include `MF02KFB0`, form `BERECHTIGUNG_BESTAETIGUNG`, reads KRED change-document headers and checks records belonging to `SY-UNAME`. It also checks related address and IBAN change documents. The confirmer's SAP identity therefore matters; merely passing the Finance approver's name as metadata does not satisfy standard separation.
- `APAR_IBAN_SET_VALIDITY_CORRECT` is an update function that restores stored pending IBAN validity dates and removes the related pending records. It is not a complete vendor-confirmation API and must not be called alone to bypass FK08.

## Confirmation implementation boundary

The CAP side models this as a separate post-create step. It uses a distinct `vob-ecc-confirmation` connection; it never sends a username in the request body. The BTP destination name is `VOB_ECC_CONFIRM`, expected to authenticate as the separately authorized confirmation principal (VOB_TEST in DEV). Before calling it, CAP checks every saved approval step and recomputes the SHA-256 fingerprint of the exact create payload.

The ABAP export persists the CAP request UUID, company code and fingerprint in `ZVOB_REQLOG`; a retry with the same request number but different proof/data is rejected. `GET /vendors/{lifnr}/confirmation` validates that proof against the log and reads both `LFA1-CONFS` and `LFB1-CONFS`. It reports confirmed only when both scopes are confirmed. `POST /vendors/{lifnr}/confirm` now validates the same proof, requires the authenticated SAP user to differ from the logged creator, runs the recorded standard `FK08` transaction sequence with BDC, then reads both statuses back. It reports success only when both scopes are confirmed. It never edits confirmation fields directly. The source passes local ABAP parsing, but has not yet been imported, activated, or run through the ICF endpoint in ECC.

Eligibility must be established server-side: authenticated VOB origin, final Finance and required bank approval for the exact transferred revision, no vendor before this creation attempt, and an immutable request-to-vendor mapping. Confirmation must use an authorized SAP identity distinct from the maker where required by the standard checks. Do not create or grant access to an identity implicitly.

Commit and read back vendor creation before confirmation. The app now retains the vendor number in `CONFIRMATION_PENDING` or `CONFIRMATION_ERROR`; an admin retry verifies the vendor still exists and calls confirmation only, never creation. The app enters `CREATED` and sends completion notices only after the separate adapter returns success and the follow-up read-back says `sensitiveChangesConfirmed: true`. Retry is limited to requests whose status keeps finance fields locked. Audit events record creation, confirmation attempts, and confirmation outcome without bank values. This mock behavior has automated coverage; real SAP behavior remains unverified until the endpoint is implemented and tested.

Outstanding external dependency: import and activate the packaged source, then validate the ICF endpoint and authorization end to end under the existing DEV confirmation identity. No SAP standard modification, sensitive-field configuration change or direct confirmation-table update was made during this investigation.

## Destination identity split

The owner confirmed that the ECC destination used for vendor creation will authenticate as `CPICONNECT`. ECC will therefore record `CPICONNECT` as the maker. A request payload field naming `VOB_TEST` cannot change `SY-UNAME`, and the same `CPICONNECT` request must not be presented as an independent confirmation.

The target flow needs two independently authenticated calls:

1. `VOB_ECC` (create destination, user `CPICONNECT`) creates the vendor and returns a number. The CAP service must read the number back from ECC before continuing.
2. A separate confirmation destination calls the standard confirmation operation as `VOB_TEST` in DEV, or a dedicated authorized confirmation service identity in the deployed environment. The SAP change-confirmation transaction must do the real confirmation; neither CAP nor the ABAP REST wrapper may clear confirmation flags or manipulate confirmation tables directly.
3. CAP reports the request as complete only after SAP confirms the confirmation operation and a read-back shows the expected vendor state. If step 2 fails, retain the vendor number and record a confirmation-pending state. Retry step 2 only; never repeat creation.

The split is wired in CAP configuration and adapter code but not operational in ECC. The second destination must be created and its principal must have the required standard SAP confirmation authorization. The confirmation operation itself still needs a validated standard ECC interface/transaction adapter and read-back. The current `VOB_ECC` destination alone cannot fulfill the two-identity flow. Do not deploy this build to an SAP-connected environment until both the ABAP endpoint and `VOB_ECC_CONFIRM` principal are implemented, authorized, and tested. With the endpoint absent, the app deliberately retains the number and shows confirmation error instead of claiming success.

## Manual DEV confirmation verified, 1 December 2026

The owner nominated `VOB_TEST` and requested a retry. In DEV client 300, FK08 for synthetic vendor 100051 / IE01 allowed central confirmation under `VOB_TEST`. Company-code confirmation was display-only for this user, but its status was already Confirmed. The pending central sensitive change list contained IBAN validity. Central Confirm followed by Save returned "Changes have been made". Reopening FK08 showed both central and company-code status Confirmed. XK03 bank/IBAN display then showed Valid From 30.11.2026, replacing 31.12.9999. No direct table update or configuration change was used.

The manual SHDB recording `ZVOB_FK08` captured SAPMF02K/0505 (vendor and company code), then SAPMF02K/0530 with `=CONF` and `=UPDA`. `VOB_TEST` successfully performed central confirmation; the company-code scope was already confirmed. Reopening FK08 showed both scopes Confirmed. This validates the recorded screen sequence only for this vendor/status combination and identity. It does not prove a background `CALL TRANSACTION` succeeds under every status/authorization combination, or that company-code confirmation is authorized for future pending records. `MAYNOR` had previously received display-only access for this vendor; `VOB_TEST` performed its central confirmation.

## CAP recovery behavior added 1 December 2026

The application now separates a committed SAP vendor from a vendor whose sensitive changes have been confirmed:

- `CONFIRMATION_PENDING`: ECC create response and vendor read-back succeeded; the request remains open and no completion email is sent.
- `CONFIRMATION_ERROR`: automatic standard confirmation attempts did not verify; the SAP number is retained and admin retry is confirmation-only.
- `CREATED`: reached only after confirmation response and read-back agree on the same vendor number and the confirmed flag.

The HTTP adapter targets a separate BTP destination for confirmation. It expects `POST /vendors/{lifnr}/confirm` and `GET /vendors/{lifnr}/confirmation`. The ABAP source now validates the request log and fingerprint, checks that SAP authenticated a user other than the creator, calls the recorded standard FK08 transaction and reads central/company-code sensitive-change state back. The dev mock implements the contract for local automated tests only. CAP unit/E2E behavior and local ABAP parsing are not proof that ECC runtime behavior works; the ABAP source still requires activation and a real endpoint test in DEV.
