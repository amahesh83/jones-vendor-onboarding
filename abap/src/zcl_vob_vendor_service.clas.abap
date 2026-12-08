"! Vendor creation for Jones Vendor Onboarding, wrapping the standard vendor API VMD_EI_API.
"! Idempotent on the request id (table ZVOB_REQLOG). Test run = no commit.
"! Every name marked VERIFY IN DEV must be checked in SE24/SE11 on the Jones DEV system.
CLASS zcl_vob_vendor_service DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    TYPES: BEGIN OF ty_message,
             type   TYPE bapi_mtype,
             id     TYPE symsgid,
             number TYPE symsgno,
             text   TYPE string,
             field  TYPE string,
           END OF ty_message,
           tt_messages TYPE STANDARD TABLE OF ty_message WITH DEFAULT KEY,
           BEGIN OF ty_result,
             result        TYPE string,     " SIMULATED, CREATED, ALREADY_CREATED, ERROR
             vendor_number TYPE lifnr,
             has_errors    TYPE abap_bool,
             messages      TYPE tt_messages,
           END OF ty_result,
           BEGIN OF ty_confirmation_proof,
             request_id       TYPE char36,
             request_number   TYPE char20,
             company_code     TYPE bukrs,
             payload_sha256   TYPE char64,
           END OF ty_confirmation_proof,
           BEGIN OF ty_confirmation,
             result                       TYPE string,
             vendor_number                TYPE lifnr,
             sensitive_changes_confirmed  TYPE abap_bool,
             central_confirmed            TYPE abap_bool,
             company_code_confirmed       TYPE abap_bool,
             has_errors                   TYPE abap_bool,
             messages                     TYPE tt_messages,
           END OF ty_confirmation,
           BEGIN OF ty_ping,
             ok      TYPE abap_bool,
             system  TYPE sysysid,
             client  TYPE symandt,
             release TYPE string,
             user    TYPE syuname,
           END OF ty_ping,
           BEGIN OF ty_match,
             vendor_number TYPE lifnr,
             name          TYPE name1_gp,
             city          TYPE ort01_gp,
             matched_on    TYPE string_table,
             blocked       TYPE abap_bool,
           END OF ty_match,
           BEGIN OF ty_duplicates,
             matches TYPE STANDARD TABLE OF ty_match WITH DEFAULT KEY,
           END OF ty_duplicates,
           BEGIN OF ty_company_code,
             code TYPE bukrs,
             name TYPE butxt,
             country TYPE land1,
             currency TYPE waers,
           END OF ty_company_code,
           tt_company_codes TYPE STANDARD TABLE OF ty_company_code WITH DEFAULT KEY,
           BEGIN OF ty_purchasing_org,
             code TYPE ekorg,
             name TYPE ekotx,
             company_code TYPE bukrs,
           END OF ty_purchasing_org,
           tt_purchasing_orgs TYPE STANDARD TABLE OF ty_purchasing_org WITH DEFAULT KEY,
           BEGIN OF ty_bank,
             country TYPE banks,
             bank_key TYPE bankk,
             name TYPE banka,
             swift TYPE swift,
           END OF ty_bank,
           tt_banks TYPE STANDARD TABLE OF ty_bank WITH DEFAULT KEY,
           BEGIN OF ty_recon_account,
             account TYPE akont,
             vendor_count TYPE i,
           END OF ty_recon_account,
           tt_recon_accounts TYPE STANDARD TABLE OF ty_recon_account WITH DEFAULT KEY,
           BEGIN OF ty_value_count,
             value TYPE c LENGTH 20,
             description TYPE string,
             vendor_count TYPE i,
           END OF ty_value_count,
           tt_value_counts TYPE STANDARD TABLE OF ty_value_count WITH DEFAULT KEY,
           BEGIN OF ty_payment_term,
             code TYPE dzterm,
             description TYPE string,
           END OF ty_payment_term,
           tt_payment_terms TYPE STANDARD TABLE OF ty_payment_term WITH DEFAULT KEY,
           BEGIN OF ty_recon_lookup,
             company_code TYPE bukrs,
             total_vendors TYPE i,
             uniform TYPE abap_bool,
             default_account TYPE akont,
             accounts TYPE tt_recon_accounts,
             payment_methods TYPE tt_value_counts,
             company_payment_terms TYPE tt_value_counts,
             company_payment_terms_default TYPE dzterm,
             payment_terms TYPE tt_payment_terms,
             sort_keys TYPE tt_value_counts,
             sort_key_uniform TYPE abap_bool,
             sort_key_default TYPE dzuawa,
             duplicate_invoice_values TYPE tt_value_counts,
             duplicate_invoice_uniform TYPE abap_bool,
             duplicate_invoice_default TYPE abap_bool,
           END OF ty_recon_lookup,
           BEGIN OF ty_purchasing_lookup,
             purchasing_org TYPE ekorg,
             total_vendors TYPE i,
             payment_terms TYPE tt_value_counts,
             payment_terms_default TYPE dzterm,
             currency_values TYPE tt_value_counts,
             currency_default TYPE waers,
             gr_based_iv_values TYPE tt_value_counts,
             gr_based_iv_uniform TYPE abap_bool,
             gr_based_iv_default TYPE abap_bool,
             automatic_po_values TYPE tt_value_counts,
             automatic_po_uniform TYPE abap_bool,
             automatic_po_default TYPE abap_bool,
           END OF ty_purchasing_lookup.

    METHODS ping RETURNING VALUE(rs_ping) TYPE ty_ping.
    METHODS company_codes RETURNING VALUE(rt_codes) TYPE tt_company_codes.
    METHODS purchasing_orgs RETURNING VALUE(rt_orgs) TYPE tt_purchasing_orgs.
    METHODS banks IMPORTING iv_country TYPE banks iv_bank_key TYPE bankk RETURNING VALUE(rt_banks) TYPE tt_banks.
    METHODS recon_accounts IMPORTING iv_company_code TYPE bukrs RETURNING VALUE(rs_lookup) TYPE ty_recon_lookup.
    METHODS purchasing_defaults IMPORTING iv_purchasing_org TYPE ekorg RETURNING VALUE(rs_lookup) TYPE ty_purchasing_lookup.
    METHODS duplicates IMPORTING iv_json TYPE string RETURNING VALUE(rs_dup) TYPE ty_duplicates.
    METHODS create_vendor IMPORTING iv_json TYPE string RETURNING VALUE(rs_result) TYPE ty_result.
    METHODS read_vendor IMPORTING iv_lifnr TYPE lifnr RETURNING VALUE(rs_result) TYPE ty_result.
    METHODS confirm_vendor
      IMPORTING iv_lifnr TYPE lifnr is_proof TYPE ty_confirmation_proof
      RETURNING VALUE(rs_result) TYPE ty_result.
    METHODS confirmation_state
      IMPORTING iv_lifnr TYPE lifnr is_proof TYPE ty_confirmation_proof
      RETURNING VALUE(rs_state) TYPE ty_confirmation.
    METHODS add_attachment IMPORTING iv_lifnr TYPE lifnr iv_json TYPE string RETURNING VALUE(rs_result) TYPE ty_result.

  PRIVATE SECTION.
    " Shape of the JSON body sent by the CAP app (srv/lib/sap/mapping.js)
    TYPES: BEGIN OF ty_payload,
             request_id    TYPE char20,
             vob_request_id TYPE char36,
             confirmation_fingerprint TYPE char64,
             test_run      TYPE abap_bool,
             recover_missing_vendor TYPE abap_bool,
             company_code  TYPE bukrs,
             account_group TYPE ktokk,
             BEGIN OF central,
               name1 TYPE name1_gp, name2 TYPE name2_gp, name3 TYPE name3_gp, name4 TYPE name4_gp,
               search_term TYPE sortl, country TYPE land1, language TYPE spras,
               street TYPE ad_street, district TYPE ad_city2, city TYPE ad_city1, post_code TYPE ad_pstcd1,
               phone TYPE ad_tlnmbr1, email TYPE ad_smtpadr, vat_number TYPE stceg, company_reg_no TYPE stcd1,
             END OF central,
             BEGIN OF contacts,
               accounts_clerk TYPE dzsabe, accounts_email TYPE intad, sales_person TYPE everk, sales_email TYPE ad_smtpadr,
             END OF contacts,
             BEGIN OF bank,
               country TYPE banks, bank_key TYPE bankk, bank_account TYPE bankn, iban TYPE iban, swift TYPE swift,
               bank_name TYPE banka, bank_address TYPE stras_gp, account_holder TYPE koinh_fi, create_missing_bank TYPE abap_bool,
             END OF bank,
             BEGIN OF company_data,
               company_code TYPE bukrs, recon_account TYPE akont, payment_terms TYPE dzterm, payment_methods TYPE dzwels,
               sort_key TYPE dzuawa, check_double_invoice TYPE abap_bool,
             END OF company_data,
             BEGIN OF purchasing,
               purchasing_org TYPE ekorg, currency TYPE waers, payment_terms TYPE dzterm,
               gr_based_invoice_verification TYPE abap_bool, automatic_purchase_order TYPE abap_bool,
               sales_person TYPE everk, phone TYPE telf1,
             END OF purchasing,
           END OF ty_payload.

    METHODS map_to_vmds
      IMPORTING is_p           TYPE ty_payload
      RETURNING VALUE(rs_main) TYPE vmds_ei_main.
    METHODS ensure_bank
      IMPORTING is_p        TYPE ty_payload
      CHANGING  ct_messages TYPE tt_messages.
ENDCLASS.

CLASS zcl_vob_vendor_service IMPLEMENTATION.

  METHOD ping.
    rs_ping = VALUE #( ok = abap_true system = sy-sysid client = sy-mandt release = sy-saprl user = sy-uname ).
  ENDMETHOD.

  METHOD company_codes.
    SELECT bukrs AS code, butxt AS name, land1 AS country, waers AS currency
      FROM t001
      ORDER BY bukrs
      INTO CORRESPONDING FIELDS OF TABLE @rt_codes.
  ENDMETHOD.

  METHOD purchasing_orgs.
    " VERIFY IN DEV: T024E-EKOTX and T024E-BUKRS are present and describe the intended mapping.
    SELECT ekorg AS code, ekotx AS name, bukrs AS company_code
      FROM t024e
      ORDER BY ekorg
      INTO CORRESPONDING FIELDS OF TABLE @rt_orgs.
  ENDMETHOD.

  METHOD banks.
    " Exact lookup only: do not expose/download a country's full bank directory.
    " VERIFY IN DEV: BNKA-BANKL technical type is BANKK in this ECC release.
    SELECT SINGLE banks, bankl, banka, swift
      FROM bnka
      WHERE banks = @iv_country AND bankl = @iv_bank_key
      INTO @DATA(ls_bank_row).
    IF sy-subrc = 0.
      APPEND VALUE #( country = ls_bank_row-banks bank_key = ls_bank_row-bankl
                      name = ls_bank_row-banka swift = ls_bank_row-swift ) TO rt_banks.
    ENDIF.
  ENDMETHOD.

  METHOD recon_accounts.
    " VERIFY IN DEV: T042E-ZBUKR/ZLSCH, T042Z-LAND1/ZLSCH/TEXT1, T052/T052U join,
    " and LFB1-ZUAWA/REPRF/ZTERM fields and data-element types.
    " T042E limits the list to payment methods enabled for this company code;
    " LFB1-ZWELS is vendor usage data and is not the allowed-methods lookup.
    rs_lookup-company_code = iv_company_code.
    SELECT SINGLE land1 FROM t001 WHERE bukrs = @iv_company_code INTO @DATA(lv_country).
    SELECT COUNT( * ) FROM lfb1 WHERE bukrs = @iv_company_code INTO @rs_lookup-total_vendors.
    SELECT akont AS account, COUNT( * ) AS vendor_count
      FROM lfb1
      WHERE bukrs = @iv_company_code AND akont <> @space
      GROUP BY akont
      INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-accounts.
    IF lines( rs_lookup-accounts ) = 1 AND rs_lookup-accounts[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-uniform = abap_true.
      rs_lookup-default_account = rs_lookup-accounts[ 1 ]-account.
    ENDIF.
    IF lv_country IS NOT INITIAL.
      SELECT e~zlsch AS value, z~text1 AS description
        FROM t042e AS e
        INNER JOIN t042z AS z
          ON z~zlsch = e~zlsch
        WHERE e~zbukr = @iv_company_code AND z~land1 = @lv_country
        ORDER BY e~zlsch
        INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-payment_methods.
    ENDIF.
    SELECT DISTINCT t052~zterm AS code, t052u~text1 AS description
      FROM t052
      LEFT OUTER JOIN t052u
        ON t052u~zterm = t052~zterm
       AND t052u~ztagg = t052~ztagg
       AND t052u~spras = @sy-langu
      ORDER BY t052~zterm, t052u~text1
      INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-payment_terms.
    DELETE ADJACENT DUPLICATES FROM rs_lookup-payment_terms COMPARING code.
    SELECT zterm AS value, COUNT( * ) AS vendor_count
      FROM lfb1
      WHERE bukrs = @iv_company_code AND zterm <> @space
      GROUP BY zterm
      INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-company_payment_terms.
    IF lines( rs_lookup-company_payment_terms ) = 1 AND rs_lookup-company_payment_terms[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-company_payment_terms_default = CONV dzterm( rs_lookup-company_payment_terms[ 1 ]-value ).
    ENDIF.
    SELECT zuawa AS value, COUNT( * ) AS vendor_count
      FROM lfb1
      WHERE bukrs = @iv_company_code AND zuawa <> @space
      GROUP BY zuawa
      INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-sort_keys.
    IF lines( rs_lookup-sort_keys ) = 1 AND rs_lookup-sort_keys[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-sort_key_uniform = abap_true.
      rs_lookup-sort_key_default = CONV dzuawa( rs_lookup-sort_keys[ 1 ]-value ).
    ENDIF.
    SELECT reprf AS value, COUNT( * ) AS vendor_count
      FROM lfb1
      WHERE bukrs = @iv_company_code
      GROUP BY reprf
      INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-duplicate_invoice_values.
    IF lines( rs_lookup-duplicate_invoice_values ) = 1 AND rs_lookup-duplicate_invoice_values[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-duplicate_invoice_uniform = abap_true.
      rs_lookup-duplicate_invoice_default = COND #( WHEN rs_lookup-duplicate_invoice_values[ 1 ]-value = 'X' THEN abap_true ELSE abap_false ).
    ENDIF.
  ENDMETHOD.

  METHOD purchasing_defaults.
    " VERIFY IN DEV: LFM1-WEBRE and LFM1-KZAUT technical fields and their values.
    rs_lookup-purchasing_org = iv_purchasing_org.
    SELECT COUNT( * ) FROM lfm1 WHERE ekorg = @iv_purchasing_org INTO @rs_lookup-total_vendors.
    SELECT zterm AS value, COUNT( * ) AS vendor_count
      FROM lfm1 WHERE ekorg = @iv_purchasing_org AND zterm <> @space
      GROUP BY zterm INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-payment_terms.
    IF lines( rs_lookup-payment_terms ) = 1 AND rs_lookup-payment_terms[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-payment_terms_default = CONV dzterm( rs_lookup-payment_terms[ 1 ]-value ).
    ENDIF.
    SELECT waers AS value, COUNT( * ) AS vendor_count
      FROM lfm1 WHERE ekorg = @iv_purchasing_org AND waers <> @space
      GROUP BY waers INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-currency_values.
    IF lines( rs_lookup-currency_values ) = 1 AND rs_lookup-currency_values[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-currency_default = CONV waers( rs_lookup-currency_values[ 1 ]-value ).
    ENDIF.
    SELECT webre AS value, COUNT( * ) AS vendor_count
      FROM lfm1 WHERE ekorg = @iv_purchasing_org
      GROUP BY webre INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-gr_based_iv_values.
    IF lines( rs_lookup-gr_based_iv_values ) = 1 AND rs_lookup-gr_based_iv_values[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-gr_based_iv_uniform = abap_true.
      rs_lookup-gr_based_iv_default = COND #( WHEN rs_lookup-gr_based_iv_values[ 1 ]-value = 'X' THEN abap_true ELSE abap_false ).
    ENDIF.
    SELECT kzaut AS value, COUNT( * ) AS vendor_count
      FROM lfm1 WHERE ekorg = @iv_purchasing_org
      GROUP BY kzaut INTO CORRESPONDING FIELDS OF TABLE @rs_lookup-automatic_po_values.
    IF lines( rs_lookup-automatic_po_values ) = 1 AND rs_lookup-automatic_po_values[ 1 ]-vendor_count = rs_lookup-total_vendors.
      rs_lookup-automatic_po_uniform = abap_true.
      rs_lookup-automatic_po_default = COND #( WHEN rs_lookup-automatic_po_values[ 1 ]-value = 'X' THEN abap_true ELSE abap_false ).
    ENDIF.
  ENDMETHOD.

  METHOD duplicates.
    DATA ls_query TYPE zif_vob_duplicate_store=>ty_query.
    /ui2/cl_json=>deserialize( EXPORTING json = iv_json pretty_name = /ui2/cl_json=>pretty_mode-camel_case CHANGING data = ls_query ).
    DATA(lo_check) = NEW zcl_vob_duplicate_check( ).
    rs_dup-matches = CORRESPONDING #( lo_check->check( ls_query ) ).
  ENDMETHOD.

  METHOD create_vendor.
    DATA ls_p TYPE ty_payload.
    DATA ls_reqlog TYPE zvob_reqlog.
    /ui2/cl_json=>deserialize( EXPORTING json = iv_json pretty_name = /ui2/cl_json=>pretty_mode-camel_case CHANGING data = ls_p ).
    " Owner policy: all VOB transfers use 0002, including recovery of old requests.
    ls_p-purchasing-purchasing_org = '0002'.

    IF ls_p-request_id IS INITIAL OR ls_p-company_code IS INITIAL
      OR ls_p-vob_request_id IS INITIAL OR ls_p-confirmation_fingerprint IS INITIAL
      OR ( ls_p-account_group <> 'YBIV' AND ls_p-account_group <> 'YBCS'
       AND ls_p-account_group <> 'YBSP' AND ls_p-account_group <> 'YBVE' ).
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' text = 'Request ID, a company code and an allowed account group are required.' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    FIND REGEX '^[A-Fa-f0-9]{64}$' IN ls_p-confirmation_fingerprint.
    IF sy-subrc <> 0.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' text = 'A valid 64-character approved-payload fingerprint is required.' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    SELECT SINGLE bukrs FROM t001 WHERE bukrs = @ls_p-company_code INTO @DATA(lv_company_code).
    IF sy-subrc <> 0 OR ls_p-company_data-company_code <> ls_p-company_code.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' id = 'F2' number = '001'
                      text = |Company code { ls_p-company_code } is not a valid, matching SAP company code.| field = 'companyCode' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    " VERIFY IN DEV: generic ENQUEUE_E_TABLE lock key layout and scope for ZVOB_REQLOG.
    DATA lv_lock_key TYPE rstable-varkey.
    CONCATENATE sy-mandt ls_p-request_id INTO lv_lock_key.
    CALL FUNCTION 'ENQUEUE_E_TABLE'
      EXPORTING tabname = 'ZVOB_REQLOG' varkey = lv_lock_key
      EXCEPTIONS foreign_lock = 1 system_failure = 2 OTHERS = 3.
    IF sy-subrc <> 0.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' text = 'This request is already being processed. Please retry.' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    " Idempotency: one vendor per request id, ever.
    DATA lv_replace_stale TYPE abap_bool.
    SELECT SINGLE * FROM zvob_reqlog WHERE request_id = @ls_p-request_id AND status = 'CREATED' INTO @DATA(ls_existing_log).
    IF sy-subrc = 0 AND ls_p-test_run = abap_false.
      DATA(lv_existing) = ls_existing_log-lifnr.
      SELECT SINGLE lifnr FROM lfa1 WHERE lifnr = @lv_existing INTO @DATA(lv_confirmed).
      IF sy-subrc <> 0.
        IF ls_p-recover_missing_vendor = abap_true.
          SELECT SINGLE lifnr FROM lfb1 WHERE lifnr = @lv_existing INTO @DATA(lv_orphan_company).
          DATA(lv_orphan_company_subrc) = sy-subrc.
          SELECT SINGLE lifnr FROM lfm1 WHERE lifnr = @lv_existing INTO @DATA(lv_orphan_purchasing).
          IF lv_orphan_company_subrc <> 0 AND sy-subrc <> 0.
            lv_replace_stale = abap_true.
          ENDIF.
        ENDIF.
        IF lv_replace_stale = abap_false.
        rs_result-has_errors = abap_true.
        rs_result-result = 'ERROR'.
        APPEND VALUE #( type = 'E' text = 'Request log points to a missing vendor. Reconcile LFA1 and ZVOB_REQLOG before retrying; no new vendor was attempted.' ) TO rs_result-messages.
        RETURN.
        ENDIF.
      ENDIF.
      IF lv_replace_stale = abap_false.
      IF ls_existing_log-vob_request_id <> ls_p-vob_request_id
        OR ls_existing_log-company_code <> ls_p-company_code
        OR ls_existing_log-payload_hash <> ls_p-confirmation_fingerprint.
        rs_result-has_errors = abap_true.
        rs_result-result = 'ERROR'.
        APPEND VALUE #( type = 'E' text = 'This request already created a vendor with different approved data. Do not create again; correct the existing vendor directly in ECC.' ) TO rs_result-messages.
        RETURN.
      ENDIF.
      SELECT SINGLE lifnr FROM lfb1 WHERE lifnr = @lv_existing AND bukrs = @ls_p-company_code INTO @DATA(lv_existing_company).
      DATA(lv_existing_company_subrc) = sy-subrc.
      SELECT SINGLE lifnr FROM lfm1 WHERE lifnr = @lv_existing AND ekorg = @ls_p-purchasing-purchasing_org INTO @DATA(lv_existing_purchasing).
      IF lv_existing_company_subrc <> 0 OR sy-subrc <> 0.
        rs_result-has_errors = abap_true.
        rs_result-result = 'ERROR'.
        APPEND VALUE #( type = 'E' text = 'Request log points to an incomplete vendor. Reconcile company and purchasing data before retrying.' ) TO rs_result-messages.
        RETURN.
      ENDIF.
      rs_result = VALUE #( result = 'ALREADY_CREATED' vendor_number = lv_existing
                           messages = VALUE #( ( type = 'S' text = |Vendor { lv_existing } already exists for { ls_p-request_id }| ) ) ).
      RETURN.
      ENDIF.
    ENDIF.

    IF ls_p-recover_missing_vendor = abap_true AND ls_p-test_run = abap_false.
      DATA(lo_recovery_check) = NEW zcl_vob_duplicate_check( ).
      DATA(lt_recovery_matches) = lo_recovery_check->check( VALUE #(
        company_code = ls_p-company_code country = ls_p-central-country
        name = |{ ls_p-central-name1 } { ls_p-central-name2 }|
        post_code = ls_p-central-post_code vat_number = ls_p-central-vat_number iban = ls_p-bank-iban ) ).
      DATA lv_tax_match TYPE lifnr.
      IF ls_p-central-company_reg_no IS NOT INITIAL.
        SELECT SINGLE lifnr FROM lfa1 WHERE stcd1 = @ls_p-central-company_reg_no
          AND land1 = @ls_p-central-country INTO @lv_tax_match.
      ENDIF.
      IF lt_recovery_matches IS NOT INITIAL OR lv_tax_match IS NOT INITIAL.
        rs_result-has_errors = abap_true.
        rs_result-result = 'ERROR'.
        APPEND VALUE #( type = 'E' text = 'A matching vendor is already present in ECC. Make changes directly in ECC; reprocessing is blocked.' ) TO rs_result-messages.
        RETURN.
      ENDIF.
    ENDIF.

    ensure_bank( EXPORTING is_p = ls_p CHANGING ct_messages = rs_result-messages ).
    IF line_exists( rs_result-messages[ type = 'E' ] ).
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      RETURN.
    ENDIF.

    DATA(ls_main) = map_to_vmds( ls_p ).
    DATA: ls_correct TYPE vmds_ei_main,
          ls_mes     TYPE cvis_message,
          ls_mes_err TYPE cvis_message.

    vmd_ei_api=>initialize( ).                                  " VERIFY IN DEV
    vmd_ei_api=>maintain_bapi(                                  " VERIFY IN DEV: parameter names
      EXPORTING iv_test_run         = ls_p-test_run
                iv_collect_messages = abap_true
                is_master_data      = ls_main
      IMPORTING es_master_data_correct = ls_correct
                es_message_correct     = ls_mes
                es_master_data_defective = DATA(ls_defective)
                es_message_defective   = ls_mes_err ).

    LOOP AT ls_mes_err-messages INTO DATA(ls_m).
      APPEND VALUE #( type = ls_m-type id = ls_m-id number = ls_m-number text = ls_m-message ) TO rs_result-messages.
    ENDLOOP.
    LOOP AT ls_mes-messages INTO ls_m.
      APPEND VALUE #( type = ls_m-type id = ls_m-id number = ls_m-number text = ls_m-message ) TO rs_result-messages.
    ENDLOOP.

    IF ls_mes_err-is_error = abap_true OR line_exists( rs_result-messages[ type = 'E' ] )
      OR line_exists( rs_result-messages[ type = 'A' ] ) OR line_exists( rs_result-messages[ type = 'X' ] ).
      ROLLBACK WORK.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      RETURN.
    ENDIF.

    IF ls_p-test_run = abap_true.
      ROLLBACK WORK.
      rs_result-result = 'SIMULATED'.
      APPEND VALUE #( type = 'S' text = 'Test run: no errors found. Nothing was saved.' ) TO rs_result-messages.
      RETURN.
    ENDIF.

    READ TABLE ls_correct-vendors INTO DATA(ls_vendor) INDEX 1.   " VERIFY IN DEV: header-object_instance-lifnr
    rs_result-vendor_number = ls_vendor-header-object_instance-lifnr.
    IF rs_result-vendor_number IS INITIAL.
      ROLLBACK WORK.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' text = 'SAP did not return a vendor number. Nothing was committed.' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    rs_result-result = 'CREATED'.
    ls_reqlog-request_id = ls_p-request_id.
    ls_reqlog-vob_request_id = ls_p-vob_request_id.
    ls_reqlog-company_code = ls_p-company_code.
    ls_reqlog-payload_hash = ls_p-confirmation_fingerprint.
    ls_reqlog-lifnr      = rs_result-vendor_number.
    ls_reqlog-status     = 'CREATED'.
    ls_reqlog-created_by = sy-uname.
    ls_reqlog-created_on = sy-datum.
    ls_reqlog-created_at = sy-uzeit.
    IF lv_replace_stale = abap_true.
      MODIFY zvob_reqlog FROM @ls_reqlog.
    ELSE.
      INSERT zvob_reqlog FROM @ls_reqlog.
    ENDIF.
    IF sy-subrc <> 0.
      ROLLBACK WORK.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' text = 'Could not save the idempotency record. Nothing was committed.' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    COMMIT WORK AND WAIT.
    " VERIFY IN DEV: update task completion and table read-back on the installed VMD_EI_API.
    DATA(lv_commit_subrc) = sy-subrc.
    SELECT SINGLE lifnr INTO @DATA(lv_saved_vendor) FROM lfa1 BYPASSING BUFFER
      WHERE lifnr = @rs_result-vendor_number.
    DATA(lv_central_subrc) = sy-subrc.
    SELECT SINGLE lifnr INTO @DATA(lv_saved_company) FROM lfb1 BYPASSING BUFFER
      WHERE lifnr = @rs_result-vendor_number AND bukrs = @ls_p-company_code.
    DATA(lv_company_subrc) = sy-subrc.
    SELECT SINGLE lifnr INTO @DATA(lv_saved_purchasing) FROM lfm1 BYPASSING BUFFER
      WHERE lifnr = @rs_result-vendor_number AND ekorg = @ls_p-purchasing-purchasing_org.
    IF lv_commit_subrc <> 0 OR lv_central_subrc <> 0 OR lv_company_subrc <> 0 OR sy-subrc <> 0.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' text = 'SAP commit or vendor read-back failed. Outcome unconfirmed: inspect SM13, ST22 and ZVOB_REQLOG before retrying. A number may have been allocated.' ) TO rs_result-messages.
    ENDIF.
  ENDMETHOD.

  METHOD map_to_vmds.
    " VERIFY IN DEV: every structure/field below against VMDS_EI_MAIN in SE11 (ECC 6.0 EHP8, SAP_APPL 618).
    DATA ls_vendor TYPE vmds_ei_extern.
    ls_vendor-header-object_task = 'I'.
    ls_vendor-central_data-central-data-ktokk = is_p-account_group.
    ls_vendor-central_data-central-data-stceg = is_p-central-vat_number.
    ls_vendor-central_data-central-data-stcd1 = is_p-central-company_reg_no.
    ls_vendor-central_data-central-datax-ktokk = abap_true.
    ls_vendor-central_data-central-datax-stceg = abap_true.
    ls_vendor-central_data-central-datax-stcd1 = abap_true.

    ls_vendor-central_data-address-postal-data = VALUE #(
      name = is_p-central-name1 name_2 = is_p-central-name2 name_3 = is_p-central-name3 name_4 = is_p-central-name4
      street = is_p-central-street district = is_p-central-district city = is_p-central-city
      postl_cod1 = is_p-central-post_code country = is_p-central-country langu = 'E' sort1 = is_p-central-search_term ).
    ls_vendor-central_data-address-postal-datax = VALUE #(
      name = abap_true name_2 = abap_true name_3 = abap_true name_4 = abap_true street = abap_true district = abap_true
      city = abap_true postl_cod1 = abap_true country = abap_true langu = abap_true sort1 = abap_true ).

    " Bank: VERIFY IN DEV structure CVIS_EI_BANKDETAIL / IBAN field name
    APPEND VALUE #( task = 'I'
                    data_key = VALUE #( banks = is_p-bank-country bankl = is_p-bank-bank_key bankn = is_p-bank-bank_account )
                    data = VALUE #( koinh = is_p-bank-account_holder iban = is_p-bank-iban
                                    iban_from_date = COND #( WHEN is_p-bank-iban IS NOT INITIAL THEN sy-datum ) )
                    datax = VALUE #( koinh = abap_true iban = abap_true
                                     iban_from_date = xsdbool( is_p-bank-iban IS NOT INITIAL ) ) )
      TO ls_vendor-central_data-bankdetail-bankdetails.

    " Company code data
    APPEND VALUE #( task = 'I'
                    data_key = VALUE #( bukrs = is_p-company_code )
                    data = VALUE #( akont = is_p-company_data-recon_account zterm = is_p-company_data-payment_terms
                                    zwels = is_p-company_data-payment_methods zuawa = is_p-company_data-sort_key
                                    reprf = is_p-company_data-check_double_invoice
                                    zsabe = is_p-contacts-accounts_clerk intad = is_p-contacts-accounts_email )
                    datax = VALUE #( akont = abap_true zterm = abap_true zwels = abap_true zuawa = abap_true
                                     reprf = abap_true zsabe = abap_true intad = abap_true ) )
      TO ls_vendor-company_data-company.

    " Purchasing data
    APPEND VALUE #( task = 'I'
                    data_key = VALUE #( ekorg = is_p-purchasing-purchasing_org )
                    data = VALUE #( waers = is_p-purchasing-currency zterm = is_p-purchasing-payment_terms
                                    webre = is_p-purchasing-gr_based_invoice_verification kzaut = is_p-purchasing-automatic_purchase_order
                                    verkf = is_p-purchasing-sales_person telf1 = is_p-purchasing-phone )
                    datax = VALUE #( waers = abap_true zterm = abap_true webre = abap_true kzaut = abap_true verkf = abap_true telf1 = abap_true ) )
      TO ls_vendor-purchasing_data-purchasing.

    " Withholding tax (RCT / CIS): VERIFY IN DEV structure VMDS_EI_WTAX_TYPE under company data

    APPEND ls_vendor TO rs_main-vendors.
  ENDMETHOD.

  METHOD ensure_bank.
    IF is_p-bank-country IS INITIAL OR is_p-bank-bank_key IS INITIAL.
      APPEND VALUE #( type = 'E' id = 'AR' number = '190'
                      text = 'Bank country and SAP bank key are required. A BIC is not a bank key.' field = 'bank.bankKey' ) TO ct_messages.
      RETURN.
    ENDIF.
    SELECT SINGLE bankl FROM bnka WHERE banks = @is_p-bank-country AND bankl = @is_p-bank-bank_key INTO @DATA(lv_bankl).
    IF sy-subrc = 0.
      RETURN.
    ENDIF.
    IF is_p-bank-create_missing_bank = abap_false.
      APPEND VALUE #( type = 'E' id = 'AR' number = '191'
                      text = |Bank key { is_p-bank-bank_key } does not exist for country { is_p-bank-country } (BNKA)| field = 'bank.bankKey' ) TO ct_messages.
      RETURN.
    ENDIF.
    DATA: ls_addr   TYPE bapi1011_address,
          ls_return TYPE bapiret2.
    ls_addr = VALUE #( bank_name = is_p-bank-bank_name street = is_p-bank-bank_address swift_code = is_p-bank-swift ).
    CALL FUNCTION 'BAPI_BANK_CREATE'
      EXPORTING bank_ctry = is_p-bank-country bank_key = is_p-bank-bank_key bank_address = ls_addr
                i_xupdate = COND #( WHEN is_p-test_run = abap_true THEN abap_false ELSE abap_true )   " VERIFY IN DEV
      IMPORTING return = ls_return.
    IF ls_return-type CA 'EA'.
      APPEND VALUE #( type = 'E' id = ls_return-id number = ls_return-number text = ls_return-message ) TO ct_messages.
    ENDIF.
  ENDMETHOD.

  METHOD read_vendor.
    SELECT SINGLE lifnr FROM lfa1 WHERE lifnr = @iv_lifnr INTO @rs_result-vendor_number.
    rs_result-result = COND #( WHEN sy-subrc = 0 THEN 'FOUND' ELSE 'NOT_FOUND' ).
  ENDMETHOD.

  METHOD confirmation_state.
    rs_state-vendor_number = iv_lifnr.
    rs_state-result = 'NOT_CONFIRMED'.
    IF iv_lifnr IS INITIAL OR is_proof-request_id IS INITIAL
      OR is_proof-request_number IS INITIAL OR is_proof-company_code IS INITIAL
      OR is_proof-payload_sha256 IS INITIAL.
      rs_state-has_errors = abap_true.
      APPEND VALUE #( type = 'E' text = 'Vendor number and complete VOB confirmation proof are required.' ) TO rs_state-messages.
      RETURN.
    ENDIF.
    SELECT SINGLE * FROM zvob_reqlog
      WHERE request_id = @is_proof-request_number
        AND vob_request_id = @is_proof-request_id
        AND company_code = @is_proof-company_code
        AND payload_hash = @is_proof-payload_sha256
        AND lifnr = @iv_lifnr
        AND status = 'CREATED'
      INTO @DATA(ls_reqlog).
    IF sy-subrc <> 0.
      rs_state-has_errors = abap_true.
      APPEND VALUE #( type = 'E' text = 'No matching created-vendor request log and payload fingerprint were found.' ) TO rs_state-messages.
      RETURN.
    ENDIF.
    SELECT SINGLE confs FROM lfa1 WHERE lifnr = @iv_lifnr INTO @DATA(lv_central_status).
    IF sy-subrc <> 0.
      rs_state-has_errors = abap_true.
      APPEND VALUE #( type = 'E' text = 'The vendor master record is missing in LFA1.' ) TO rs_state-messages.
      RETURN.
    ENDIF.
    SELECT SINGLE confs FROM lfb1
      WHERE lifnr = @iv_lifnr AND bukrs = @is_proof-company_code
      INTO @DATA(lv_company_status).
    IF sy-subrc <> 0.
      rs_state-has_errors = abap_true.
      APPEND VALUE #( type = 'E' text = 'The vendor company-code record is missing in LFB1.' ) TO rs_state-messages.
      RETURN.
    ENDIF.
    " VERIFY IN DEV: CONFS initial = confirmed; '1' = pending and '2' = rejected on this ECC build.
    rs_state-central_confirmed = xsdbool( lv_central_status IS INITIAL ).
    rs_state-company_code_confirmed = xsdbool( lv_company_status IS INITIAL ).
    rs_state-sensitive_changes_confirmed = xsdbool(
      rs_state-central_confirmed = abap_true AND rs_state-company_code_confirmed = abap_true ).
    IF rs_state-sensitive_changes_confirmed = abap_true.
      rs_state-result = 'CONFIRMED'.
    ENDIF.
  ENDMETHOD.

  METHOD confirm_vendor.
    DATA lt_bdc_data TYPE STANDARD TABLE OF bdcdata WITH DEFAULT KEY.
    DATA lt_bdc_messages TYPE STANDARD TABLE OF bdcmsgcoll WITH DEFAULT KEY.
    DATA lv_creator TYPE syuname.
    DATA lv_bdc_subrc TYPE sy-subrc.
    DATA lv_message_text TYPE string.

    DATA(ls_state) = confirmation_state( iv_lifnr = iv_lifnr is_proof = is_proof ).
    rs_result-vendor_number = iv_lifnr.
    IF ls_state-has_errors = abap_true.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      rs_result-messages = ls_state-messages.
      RETURN.
    ENDIF.
    IF ls_state-sensitive_changes_confirmed = abap_true.
      rs_result-result = 'CONFIRMED'.
      APPEND VALUE #( type = 'S' text = 'SAP standard confirmation was already completed and read back.' ) TO rs_result-messages.
      RETURN.
    ENDIF.

    " The DEV SHDB recording ZVOB_FK08 captured this standard FK08 sequence.
    " It must run under an SAP identity different from the vendor creator.
    SELECT SINGLE created_by FROM zvob_reqlog
      WHERE request_id = @is_proof-request_number
        AND vob_request_id = @is_proof-request_id
        AND company_code = @is_proof-company_code
        AND payload_hash = @is_proof-payload_sha256
        AND lifnr = @iv_lifnr
        AND status = 'CREATED'
      INTO @lv_creator.
    IF sy-subrc <> 0 OR lv_creator IS INITIAL.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' id = 'VOB' number = 'MAKER'
        text = 'The SAP request log does not identify the vendor creator; independent confirmation was not attempted.' ) TO rs_result-messages.
      RETURN.
    ENDIF.
    IF lv_creator = sy-uname.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      APPEND VALUE #( type = 'E' id = 'VOB' number = 'DUALCTRL'
        text = 'SAP confirmation must run under an authorized user different from the vendor creator.' ) TO rs_result-messages.
      RETURN.
    ENDIF.

    " SAPMF02K/0505: select vendor and company code, then enter FK08.
    APPEND VALUE #( program = 'SAPMF02K' dynpro = '0505' dynbegin = abap_true ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'BDC_CURSOR' fval = 'RF02K-BUKRS' ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'BDC_OKCODE' fval = '/00' ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'RF02K-LIFNR' fval = iv_lifnr ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'RF02K-BUKRS' fval = is_proof-company_code ) TO lt_bdc_data.

    " SAPMF02K/0530: confirm the pending central sensitive changes and save.
    " Company-code confirmation is only performed by standard SAP if this user is
    " authorized and SAP presents that scope as pending; no status tables are edited.
    APPEND VALUE #( program = 'SAPMF02K' dynpro = '0530' dynbegin = abap_true ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'BDC_CURSOR' fval = 'RF02K-LIFNR' ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'BDC_OKCODE' fval = '=CONF' ) TO lt_bdc_data.
    APPEND VALUE #( program = 'SAPMF02K' dynpro = '0530' dynbegin = abap_true ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'BDC_CURSOR' fval = 'RF02K-LIFNR' ) TO lt_bdc_data.
    APPEND VALUE #( fnam = 'BDC_OKCODE' fval = '=UPDA' ) TO lt_bdc_data.

    CALL TRANSACTION 'FK08' USING lt_bdc_data MODE 'N' UPDATE 'S' MESSAGES INTO lt_bdc_messages.
    lv_bdc_subrc = sy-subrc.

    " A transaction return code or success message is not proof. Re-read both scopes.
    ls_state = confirmation_state( iv_lifnr = iv_lifnr is_proof = is_proof ).
    IF ls_state-has_errors = abap_false AND ls_state-sensitive_changes_confirmed = abap_true.
      rs_result-result = 'CONFIRMED'.
      APPEND VALUE #( type = 'S' text = 'FK08 completed and SAP read-back confirms central and company-code status.' ) TO rs_result-messages.
      RETURN.
    ENDIF.

    rs_result-has_errors = abap_true.
    rs_result-result = 'ERROR'.
    LOOP AT lt_bdc_messages INTO DATA(ls_bdc_message).
      CLEAR lv_message_text.
      MESSAGE ID ls_bdc_message-msgid TYPE ls_bdc_message-msgtyp
        NUMBER ls_bdc_message-msgnr
        WITH ls_bdc_message-msgv1 ls_bdc_message-msgv2
             ls_bdc_message-msgv3 ls_bdc_message-msgv4
        INTO lv_message_text.
      APPEND VALUE #( type = ls_bdc_message-msgtyp id = ls_bdc_message-msgid
        number = ls_bdc_message-msgnr text = lv_message_text ) TO rs_result-messages.
    ENDLOOP.
    IF ls_state-messages IS NOT INITIAL.
      APPEND LINES OF ls_state-messages TO rs_result-messages.
    ENDIF.
    IF rs_result-messages IS INITIAL OR lv_bdc_subrc <> 0.
      APPEND VALUE #( type = 'E' id = 'VOB' number = 'FK08'
        text = |FK08 did not confirm both sensitive-change scopes (return code { lv_bdc_subrc }). SAP read-back remains authoritative.| ) TO rs_result-messages.
    ENDIF.
  ENDMETHOD.

  METHOD add_attachment.
    " VERIFY IN DEV: SAPoffice API structures and GOS LFA1 object key convention.
    TYPES: BEGIN OF ty_attachment,
             file_name TYPE string, mime_type TYPE string, content_base64 TYPE string,
           END OF ty_attachment.
    DATA ls_input TYPE ty_attachment.
    DATA lv_binary TYPE xstring.
    DATA lt_binary TYPE solix_tab.
    DATA lt_headers TYPE STANDARD TABLE OF soli WITH DEFAULT KEY.
    DATA ls_folder TYPE soodk.
    DATA ls_document TYPE sodocchgi1.
    DATA ls_info TYPE sofolenti1.
    DATA ls_vendor TYPE borident.
    DATA ls_object TYPE borident.
    /ui2/cl_json=>deserialize( EXPORTING json = iv_json pretty_name = /ui2/cl_json=>pretty_mode-camel_case CHANGING data = ls_input ).
    IF ls_input-content_base64 IS INITIAL OR ls_input-file_name IS INITIAL.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      RETURN.
    ENDIF.
    CALL FUNCTION 'SCMS_BASE64_DECODE_STR'
      EXPORTING input = ls_input-content_base64 IMPORTING output = lv_binary
      EXCEPTIONS failed = 1 OTHERS = 2.
    IF sy-subrc <> 0 OR xstrlen( lv_binary ) > 10485760.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      RETURN.
    ENDIF.
    CALL FUNCTION 'SCMS_XSTRING_TO_BINARY'
      EXPORTING buffer = lv_binary TABLES binary_tab = lt_binary.
    CALL FUNCTION 'SO_FOLDER_ROOT_ID_GET'
      EXPORTING region = 'B' IMPORTING folder_id = ls_folder
      EXCEPTIONS OTHERS = 1.
    IF sy-subrc <> 0.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      RETURN.
    ENDIF.
    ls_document-obj_descr = ls_input-file_name.
    ls_document-obj_langu = sy-langu.
    ls_document-doc_size = xstrlen( lv_binary ).
    APPEND VALUE #( line = |&SO_FILENAME={ ls_input-file_name }| ) TO lt_headers.
    APPEND VALUE #( line = '&SO_FORMAT=BIN' ) TO lt_headers.
    CALL FUNCTION 'SO_DOCUMENT_INSERT_API1'
      EXPORTING folder_id = ls_folder document_data = ls_document document_type = 'EXT'
      IMPORTING document_info = ls_info
      TABLES object_header = lt_headers contents_hex = lt_binary
      EXCEPTIONS OTHERS = 1.
    IF sy-subrc <> 0.
      ROLLBACK WORK.
      rs_result-has_errors = abap_true.
      rs_result-result = 'ERROR'.
      RETURN.
    ENDIF.
    ls_vendor-objtype = 'LFA1'.
    ls_vendor-objkey = iv_lifnr.
    ls_object-objtype = 'MESSAGE'.
    ls_object-objkey = ls_info-doc_id.
    CALL FUNCTION 'BINARY_RELATION_CREATE_COMMIT'
      EXPORTING obj_rolea = ls_vendor obj_roleb = ls_object relationtype = 'ATTA'
      EXCEPTIONS OTHERS = 1.
    rs_result-has_errors = xsdbool( sy-subrc <> 0 ).
    rs_result-result = COND #( WHEN rs_result-has_errors = abap_true THEN 'ERROR' ELSE 'ATTACHED' ).
    rs_result-vendor_number = iv_lifnr.
    APPEND VALUE #( type = COND #( WHEN rs_result-has_errors = abap_true THEN 'E' ELSE 'S' )
      text = COND #( WHEN rs_result-has_errors = abap_true THEN 'GOS attachment failed.' ELSE 'Document attached.' ) ) TO rs_result-messages.
  ENDMETHOD.

ENDCLASS.
