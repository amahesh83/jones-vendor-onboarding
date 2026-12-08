# Jones Vendor Onboarding architecture

- [Interactive technical walkthrough](jones-vob-architecture-walkthrough.html) covers five data flows, component responsibilities and six lead review views. Download the HTML file from GitHub and open it in a browser to use the controls. The diagram works offline. Repository source links require network access.
- [Architecture snapshot](jones-vob-architecture.svg) is a single-page overview of trust boundaries, data flows and the path from invitation to confirmed vendor. Use the SVG as a standalone file for sharing.

Both diagrams describe the build/v1 architecture reviewed at commit [95b2959](https://github.com/amahesh83/jones-vendor-onboarding/commit/95b29595a627cecce482ba2265a4e60c5224a5ea) on 8 December 2026. The central-only FK08 confirmation detail reflects local working-copy changes at that review. Automated confirmation through the separate destination and live BTP integration still require target-environment verification.

See the [solution design](../01-solution-design.md), [deployment runbook](../deployment-runbook.md) and [SAP confirmation notes](../sap-initial-confirmation.md) for implementation and rollout details.
