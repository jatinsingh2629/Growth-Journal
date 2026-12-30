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
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const secret = Deno.env.get("RAZORPAY_WEBHOOK_SECRET");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!secret || !supabaseUrl || !serviceKey) return new Response("Webhook not configured", { status: 503 });

  const rawBody = await req.text();
  const received = req.headers.get("x-razorpay-signature") ?? "";
  const expected = await hmacSha256(secret, rawBody);
  if (!safeEqual(expected, received)) return new Response("Invalid signature", { status: 400 });

  try {
    const event = JSON.parse(rawBody);
    if (event.event === "payment.captured" || event.event === "order.paid") {
      const payment = event.payload?.payment?.entity;
      const orderEntity = event.payload?.order?.entity;
      const orderId = payment?.order_id ?? orderEntity?.id;
      const paymentId = payment?.id;
      const amount = payment?.amount ?? orderEntity?.amount_paid;
      const currency = payment?.currency ?? orderEntity?.currency;
      if (orderId && paymentId && amount === 12500 && currency === "INR") {
        await fetch(
          `${supabaseUrl}/rest/v1/orders?razorpay_order_id=eq.${encodeURIComponent(orderId)}&status=eq.pending`,
          {
            method: "PATCH",
            headers: {
              "apikey": serviceKey,
              "Authorization": `Bearer ${serviceKey}`,
              "Content-Type": "application/json",
              "Prefer": "return=minimal",
            },
            body: JSON.stringify({ status: "paid", razorpay_payment_id: paymentId, paid_at: new Date().toISOString() }),
          },
        );
      }
    }
    return new Response("ok", { status: 200 });
  } catch {
    return new Response("Invalid webhook payload", { status: 400 });
  }
});
