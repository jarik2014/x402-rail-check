# owlstack rail-check (x402)

One URL in, one live verdict out — paid per call in USDC on Base over x402.

`GET /v1/rail-check?url=<target>` returns **402** with an x402 challenge until a valid payment is presented
in `X-PAYMENT` (base64 JSON). Payment is verified and settled through `facilitator.payai.network` on
`network: base` (USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`), then the check runs and the JSON verdict
comes back with an `X-PAYMENT-RESPONSE` receipt header.

Free: `GET /health`, `GET /index.json`.

What it answers about a board: HTTP status, final URL after redirects, whether the page is server-rendered
text or a JavaScript shell, whether there is a sign-in wall in the text, and whether KYC/escrow/bounty words
appear. Verdict: `readable`, `login_walled`, `shell_only_js_app`, `dead_or_error`, `unreachable`.
