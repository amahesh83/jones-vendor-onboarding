# Outbound email mode

Master data admins can switch the non-production VOB instance between **Actual email** and **Test mailbox** in Admin → Configuration.

- **Actual email** sends through the configured Microsoft Graph destination. VOB does not send anything merely because an admin selected this mode; a user action that normally sends a message triggers delivery.
- **Test mailbox** stores generated messages in the non-production VOB database. Nothing is sent to recipients. Admins can retrieve test invite links and one-time codes in the configuration page.
- The selection is saved in the `Settings` table and recorded as an audit event. It takes effect for the next message. Previously captured test messages are not resent or removed when switching modes.
- The mailbox can contain login codes and invitation links. Keep access restricted to VOB master data admins, use synthetic vendor data, and clear the non-production data when the test is finished.

Test mode requires both runtime values `VOB_ENVIRONMENT=nonprod` and `VOB_ALLOW_TEST_MAILBOX=true`. The base MTA fails closed (`production` / `false`). To enable the setup-page switch when deploying to the Jones Applications Non-Prod subaccount, pass the separate `mta-nonprod.mtaext` extension, for example `cf deploy gen/vob.mtar -e mta-nonprod.mtaext`. Do not use that extension for production. The server refuses test mode without both values, even if someone changes the database setting directly.

Switching mail mode does not change the SAP adapter, BTP destination, Cloud Connector, approvals, or vendor data flow.
