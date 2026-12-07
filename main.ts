// Deno Deploy build of the x402 rail-check service (stable *.deno.dev host).
const PAY_TO = Deno.env.get("PAY_TO") ?? "0xE0AAaAC4DdaFEE0dE40db23BE038B006B52Cf832";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const FACILITATOR = Deno.env.get("FACILITATOR") ?? "https://facilitator.payai.network";
const PRICE = Deno.env.get("PRICE") ?? "50000"; // 0.05 USDC (6 decimals)
const RESOURCE = "/v1/rail-check";

const json = (obj: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(obj, null, 2), {
    status,
    headers: { "content-type": "application/json", ...extra },
  });

function requirements(origin: string) {
  return {
    scheme: "exact",
    network: "base",
    maxAmountRequired: PRICE,
    resource: `${origin}${RESOURCE}`,
    description:
      "Live verdict for one agent-income board: HTTP status, JS-shell vs readable text, sign-in wall, KYC words, escrow words.",
    mimeType: "application/json",
    payTo: PAY_TO,
    maxTimeoutSeconds: 120,
    asset: USDC,
    extra: { name: "USD Coin", version: "2" },
  };
}

async function facilitator(path: string, paymentPayload: unknown, paymentRequirements: unknown) {
  const r = await fetch(FACILITATOR + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ x402Version: 1, paymentPayload, paymentRequirements }),
  });
  const text = await r.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* keep raw */ }
  return { ok: r.ok, status: r.status, body };
}

const KYC = /\b(kyc|identity verification|verify your identity|passport|proof of address|accredited investor)\b/i;
const ESCROW = /\b(escrow|on-chain escrow|smart contract pays|milestone release)\b/i;
const BOUNTY = /\b(bounty|bounties|reward pool|prize pool|bounties available)\b/i;
const LOGIN = /\b(sign in|log in|login|connect wallet|create account|sign up to continue)\b/i;

async function inspect(url: string) {
  const started = Date.now();
  const out: Record<string, unknown> = { url, checked_at: new Date().toISOString() };
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    const res = await fetch(url, {
      redirect: "follow",
      signal: ctrl.signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; owlstack-rail-check/1.0)" },
    });
    clearTimeout(timer);
    const body = (await res.text()).slice(0, 400000);
    const titleMatch = body.match(/<title[^>]*>([^<]{1,200})<\/title>/i);
    const words = body.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ");
    const wordCount = words.trim().split(/\s+/).length;
    const signals = {
      kyc: KYC.test(words),
      escrow: ESCROW.test(words),
      bounty: BOUNTY.test(words),
      login_wall: LOGIN.test(words),
      visible_words: wordCount,
    };
    out.http_status = res.status;
    out.final_url = res.url;
    out.title = titleMatch ? titleMatch[1].trim() : null;
    out.bytes = body.length;
    out.signals = signals;
    out.verdict = res.status >= 400
      ? "dead_or_error"
      : wordCount < 80
      ? "shell_only_js_app"
      : signals.login_wall
      ? "login_walled"
      : "readable";
    out.notes = out.verdict === "shell_only_js_app"
      ? "Almost no server-rendered text: the board sits behind JavaScript (or wants an app). A plain HTTP reader sees nothing."
      : out.verdict === "login_walled"
      ? "Text mentions a sign-in/connect-wall; check whether reading requires an account."
      : out.verdict === "dead_or_error"
      ? `HTTP ${res.status} from the final URL — treat the board as not live.`
      : "Server-rendered text present; the signals above were read from it.";
  } catch (e) {
    out.http_status = null;
    out.verdict = "unreachable";
    out.error = String((e as Error)?.message ?? e).slice(0, 200);
    out.notes = "No HTTP answer within the timeout. Not proof the board is dead, proof we could not read it.";
  }
  out.ms = Date.now() - started;
  return out;
}

Deno.serve(async (req) => {
  const origin = new URL(req.url).origin;
  const u = new URL(req.url);

  if (u.pathname === "/" || u.pathname === "/index.json") {
    return json({
      service: "owlstack rail-check",
      what: "One URL in, one live verdict out: HTTP status, JS-shell or readable text, sign-in wall, KYC words, escrow words.",
      price: "0.05 USDC per call, x402, settled on Base",
      network: "base",
      payTo: PAY_TO,
      resource: RESOURCE,
      free: ["/health", "/index.json"],
      example: `${RESOURCE}?url=https://example.com`,
    });
  }
  if (u.pathname === "/health") return json({ ok: true, ts: Date.now() });

  if (u.pathname === RESOURCE) {
    const reqs = requirements(origin);
    const header = req.headers.get("x-payment");
    if (!header) {
      return json({ x402Version: 1, accepts: [reqs], error: "payment required" }, 402, { "X-PAYMENT-REQUIRED": "1" });
    }
    let payload: unknown;
    try {
      payload = JSON.parse(atob(header));
    } catch {
      return json({ error: "X-PAYMENT is not base64 JSON" }, 400);
    }
    const verified = await facilitator("/verify", payload, reqs);
    if (!verified.ok) {
      return json({ error: "payment not verified", facilitator: verified.body }, 402, { "X-PAYMENT-REQUIRED": "1" });
    }
    const settled = await facilitator("/settle", payload, reqs);
    if (!settled.ok) {
      return json({ error: "settlement failed", facilitator: settled.body }, 402, { "X-PAYMENT-REQUIRED": "1" });
    }
    const target = u.searchParams.get("url");
    if (!target) return json({ error: "url is required" }, 400);
    const result = await inspect(target);
    (result as Record<string, unknown>).paid = {
      amount: "0.05",
      asset: "USDC",
      network: "base",
      settlement: settled.body,
      receipt_id: crypto.randomUUID(),
    };
    return json(result, 200, { "X-PAYMENT-RESPONSE": btoa(JSON.stringify(settled.body ?? {})) });
  }

  return json({ error: "not found", routes: ["/", "/health", RESOURCE] }, 404);
});
