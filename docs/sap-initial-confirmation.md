# Initial creation confirmation

Owner request, 30 November 2026: use purchasing organisation 0002 for all application transfers, including recovery. SAP remains authoritative for whether 0002 exists. Existing vendor 100051 is not modified by this source change; maintain or extend its purchasing data in ECC.

Vendor 100051 shows F2 224 and IBAN valid-from 31.12.9999. The inspected DEV routine APAR_IBAN_SET_VALIDITY_MAXDATE explicitly substitutes this date while bank confirmation is pending. SAP KBA 3198895 and 3401571 describe restoration to the creation date after confirmation; KBA 3597128 also lists ECC as affected. Do not overwrite TIBAN dates to conceal an unconfirmed bank record.

The desired integration is a confirmation step limited to a newly created VOB vendor, tied to the exact finance-approved payload and its approval audit evidence, with confirmation errors visible to the business. Later ECC edits must continue through normal dual control. A caller-supplied approved=true flag is insufficient proof.

Read-only DEV investigation: FK08 runs SAPMF02K screen 0505 with authorization object F_LFA1_APP. VMD_EI_API=>SET_LFA1_CONFS_DIRECT is PRIVATE and sets CONFS to '1' (pending); it is not a public confirmation API. An application-only confirmation adapter has not yet been implemented or validated. Do not clear CONFS/CONFS-related timestamps directly, modify SAP standard, or disable global sensitive-field configuration. Validate the standard confirmation execution path and authorized integration identity before implementing automatic confirmation.
