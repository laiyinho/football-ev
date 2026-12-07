These GraphQL request formats are the read-only football queries served by HKJC's public website at https://bet.hkjc.com/ch/football/had and https://bet.hkjc.com/ch/football/results.

Observed 2026-11-02 (Hong Kong time), asset: https://bet.hkjc.com/static/js/main.0e651d42.js.

The upstream service accepts allowlisted query shapes. Keep the complete field selection and variable names intact, even when the importer only needs a subset of the response. No downloaded JavaScript is executed by this project. These are website implementation details, not a guaranteed supported developer API. If HKJC changes the query shapes, refresh them from the public website.

Result decoding follows the website's own score display: resultType 1, stageId 5, payoutConfirmed true, resultConfirmType > 1; latest sequence wins. Stage 3 is half time and stage 9 is extra time. Pagination is one-based inclusive, 20 rows per request.
