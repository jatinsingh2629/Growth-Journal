import { corsHeaders } from "../_shared/cors.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");

async function hmacSha256(secret: string, message: string) {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = await req.json();
    if (![razorpay_order_id, razorpay_payment_id, razorpay_signature].every((v) => typeof v === "string" && v.length > 0)) {
      return json({ error: "Missing payment verification details." }, 400);
    }

    const keyId = Deno.env.get("RAZORPAY_KEY_ID");
    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!keyId || !keySecret || !supabaseUrl || !serviceKey) return json({ error: "Payment service is not configured." }, 503);

    const headers = { "apikey": serviceKey, "Authorization": `Bearer ${serviceKey}` };
    const lookup = await fetch(
      `${supabaseUrl}/rest/v1/orders?select=id,booking_reference,amount_paise,currency,status,razorpay_order_id&razorpay_order_id=eq.${encodeURIComponent(razorpay_order_id)}&limit=1`,
      { headers },
    );
    const rows = await lookup.json();
    const order = rows?.[0];
    if (!lookup.ok || !order) return json({ error: "Booking order not found." }, 404);

    const expected = await hmacSha256(keySecret, `${order.razorpay_order_id}|${razorpay_payment_id}`);
    if (!safeEqual(expected, razorpay_signature)) return json({ error: "Payment signature is invalid." }, 400);

    const paymentResponse = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(razorpay_payment_id)}`, {
      headers: { "Authorization": "Basic " + btoa(keyId + ":" + keySecret) },
    });
    const payment = await paymentResponse.json();
    if (!paymentResponse.ok || payment.order_id !== order.razorpay_order_id ||
        payment.amount !== order.amount_paise || payment.currency !== order.currency ||
        payment.status !== "captured") {
      return json({ error: "Payment is not captured or does not match this booking." }, 409);
    }

    const update = await fetch(
      `${supabaseUrl}/rest/v1/orders?razorpay_order_id=eq.${encodeURIComponent(order.razorpay_order_id)}&status=eq.pending`,
      {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json", "Prefer": "return=minimal" },
        body: JSON.stringify({ status: "paid", razorpay_payment_id, paid_at: new Date().toISOString() }),
      },
    );
    if (!update.ok) return json({ error: "Could not update booking status." }, 502);

    return json({ verified: true, booking_reference: order.booking_reference, status: "paid" });
  } catch {
    return json({ error: "Payment verification failed. Contact support if money was deducted." }, 400);
  }
});
