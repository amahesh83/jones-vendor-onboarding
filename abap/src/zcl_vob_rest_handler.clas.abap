"! ZVOB REST API for Jones Vendor Onboarding (ICF node /sap/zvob/v1).
"! Contract: docs/01-solution-design.md section 9. ABAP 7.50 syntax only (ECC 6.0 EHP8).
"! Routes: GET /ping, POST /duplicates, POST /vendors, GET /vendors/{lifnr}, POST /vendors/{lifnr}/confirm, GET /vendors/{lifnr}/confirmation, POST /vendors/{lifnr}/attachments
CLASS zcl_vob_rest_handler DEFINITION PUBLIC FINAL CREATE PUBLIC.
  PUBLIC SECTION.
    INTERFACES if_http_extension.
  PRIVATE SECTION.
    METHODS reply
      IMPORTING io_server TYPE REF TO if_http_server
                iv_status TYPE i
                iv_json   TYPE string.
    METHODS to_json
      IMPORTING ig_data        TYPE any
      RETURNING VALUE(rv_json) TYPE string.
ENDCLASS.

CLASS zcl_vob_rest_handler IMPLEMENTATION.

  METHOD if_http_extension~handle_request.
    DATA: lv_path   TYPE string,
          lv_method TYPE string,
          lv_body   TYPE string,
          lt_parts  TYPE STANDARD TABLE OF string WITH DEFAULT KEY.

    lv_method = server->request->get_header_field( '~request_method' ).
    lv_path   = server->request->get_header_field( '~path_info' ).
    lv_body   = server->request->get_cdata( ).
    SPLIT lv_path AT '/' INTO TABLE lt_parts.
    DELETE lt_parts WHERE table_line IS INITIAL.

    DATA(lo_service) = NEW zcl_vob_vendor_service( ).

    TRY.
        IF lv_method = 'GET' AND lines( lt_parts ) = 1 AND lt_parts[ 1 ] = 'ping'.
          reply( io_server = server iv_status = 200 iv_json = to_json( lo_service->ping( ) ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 2 AND lt_parts[ 1 ] = 'lookups' AND lt_parts[ 2 ] = 'companies'.
          reply( io_server = server iv_status = 200 iv_json = to_json( lo_service->company_codes( ) ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 2 AND lt_parts[ 1 ] = 'lookups' AND lt_parts[ 2 ] = 'purchasing-orgs'.
          reply( io_server = server iv_status = 200 iv_json = to_json( lo_service->purchasing_orgs( ) ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 4 AND lt_parts[ 1 ] = 'lookups' AND lt_parts[ 2 ] = 'banks'.
          DATA(lt_banks) = lo_service->banks( iv_country = CONV banks( lt_parts[ 3 ] )
                                               iv_bank_key = CONV bankk( lt_parts[ 4 ] ) ).
          reply( io_server = server iv_status = 200 iv_json = to_json( lt_banks ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 3 AND lt_parts[ 1 ] = 'lookups' AND lt_parts[ 2 ] = 'recon-accounts'.
          DATA(ls_recon) = lo_service->recon_accounts( CONV bukrs( lt_parts[ 3 ] ) ).
          reply( io_server = server iv_status = 200 iv_json = to_json( ls_recon ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 3 AND lt_parts[ 1 ] = 'lookups' AND lt_parts[ 2 ] = 'purchasing-defaults'.
          DATA(ls_purchasing_defaults) = lo_service->purchasing_defaults( CONV ekorg( lt_parts[ 3 ] ) ).
          reply( io_server = server iv_status = 200 iv_json = to_json( ls_purchasing_defaults ) ).

        ELSEIF lv_method = 'POST' AND lines( lt_parts ) = 1 AND lt_parts[ 1 ] = 'duplicates'.
          reply( io_server = server iv_status = 200 iv_json = to_json( lo_service->duplicates( lv_body ) ) ).

        ELSEIF lv_method = 'POST' AND lines( lt_parts ) = 1 AND lt_parts[ 1 ] = 'vendors'.
          DATA(ls_result) = lo_service->create_vendor( lv_body ).
          reply( io_server = server
                 iv_status = COND #( WHEN ls_result-has_errors = abap_true THEN 422 ELSE 200 )
                 iv_json   = to_json( ls_result ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 2 AND lt_parts[ 1 ] = 'vendors'.
          reply( io_server = server iv_status = 200 iv_json = to_json( lo_service->read_vendor( CONV lifnr( lt_parts[ 2 ] ) ) ) ).

        ELSEIF lv_method = 'POST' AND lines( lt_parts ) = 3 AND lt_parts[ 1 ] = 'vendors' AND lt_parts[ 3 ] = 'confirm'.
          DATA ls_confirmation_proof TYPE zcl_vob_vendor_service=>ty_confirmation_proof.
          /ui2/cl_json=>deserialize( EXPORTING json = lv_body pretty_name = /ui2/cl_json=>pretty_mode-camel_case CHANGING data = ls_confirmation_proof ).
          DATA(ls_confirmation_result) = lo_service->confirm_vendor(
            iv_lifnr = CONV lifnr( lt_parts[ 2 ] ) is_proof = ls_confirmation_proof ).
          reply( io_server = server
            iv_status = COND #( WHEN ls_confirmation_result-has_errors = abap_true THEN 422 ELSE 200 )
            iv_json = to_json( ls_confirmation_result ) ).

        ELSEIF lv_method = 'GET' AND lines( lt_parts ) = 3 AND lt_parts[ 1 ] = 'vendors' AND lt_parts[ 3 ] = 'confirmation'.
          " VERIFY IN DEV: IF_HTTP_REQUEST->GET_FORM_FIELD returns URL query parameters on this ECC ICM build.
          DATA(ls_confirmation_query) = VALUE zcl_vob_vendor_service=>ty_confirmation_proof(
            request_id = server->request->get_form_field( 'requestId' )
            request_number = server->request->get_form_field( 'requestNumber' )
            company_code = server->request->get_form_field( 'companyCode' )
            payload_sha256 = server->request->get_form_field( 'fingerprint' ) ).
          DATA(ls_confirmation_state) = lo_service->confirmation_state(
            iv_lifnr = CONV lifnr( lt_parts[ 2 ] ) is_proof = ls_confirmation_query ).
          reply( io_server = server iv_status = 200 iv_json = to_json( ls_confirmation_state ) ).

        ELSEIF lv_method = 'POST' AND lines( lt_parts ) = 3 AND lt_parts[ 1 ] = 'vendors' AND lt_parts[ 3 ] = 'attachments'.
          DATA(ls_attachment) = lo_service->add_attachment( iv_lifnr = CONV lifnr( lt_parts[ 2 ] ) iv_json = lv_body ).
          reply( io_server = server iv_status = COND #( WHEN ls_attachment-has_errors = abap_true THEN 422 ELSE 200 )
            iv_json = to_json( ls_attachment ) ).

        ELSE.
          reply( io_server = server iv_status = 404 iv_json = '{"messages":[{"type":"E","text":"Unknown route"}]}' ).
        ENDIF.
      CATCH cx_root INTO DATA(lx).
        reply( io_server = server iv_status = 500 iv_json = |\{"messages":[\{"type":"E","text":"{ escape( val = lx->get_text( ) format = cl_abap_format=>e_json_string ) }"\}]\}| ).
    ENDTRY.
  ENDMETHOD.

  METHOD reply.
    io_server->response->set_status( code = iv_status reason = '' ).
    io_server->response->set_header_field( name = 'Content-Type' value = 'application/json; charset=utf-8' ).
    io_server->response->set_cdata( iv_json ).
  ENDMETHOD.

  METHOD to_json.
    " VERIFY IN DEV: /UI2/CL_JSON exists in this ECC release (UI2 add-on). Fallback: CALL TRANSFORMATION id with sXML JSON writer.
    rv_json = /ui2/cl_json=>serialize( data = ig_data pretty_name = /ui2/cl_json=>pretty_mode-camel_case ).
  ENDMETHOD.

ENDCLASS.
