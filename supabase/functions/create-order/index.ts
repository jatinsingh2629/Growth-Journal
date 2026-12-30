import { corsHeaders } from "../_shared/cors.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const origin = req.headers.get("origin") ?? "";
  const allowedOrigin = Deno.env.get("ALLOWED_ORIGIN");
  if (allowedOrigin && origin !== allowedOrigin) return json({ error: "Origin not allowed" }, 403);

  try {
    const { name, email } = await req.json();
    if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 100) {
      return json({ error: "Enter a valid name." }, 400);
    }
    if (typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return json({ error: "Enter a valid email address." }, 400);
    }

    const keyId = Deno.env.get("RAZORPAY_KEY_ID");
    const keySecret = Deno.env.get("RAZORPAY_KEY_SECRET");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!keyId || !keySecret || !supabaseUrl || !serviceKey) {
      return json({ error: "Payment service is not configured yet." }, 503);
    }

    const bookingReference = crypto.randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase();
    const rp = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Authorization": "Basic " + btoa(keyId + ":" + keySecret),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: 12500,
        currency: "INR",
        receipt: bookingReference,
        notes: { booking_reference: bookingReference, product: "Everday Growth Journal pre-order" },
      }),
    });
    const rpOrder = await rp.json();
    if (!rp.ok) return json({ error: "Could not create payment order." }, 502);

    const db = await fetch(`${supabaseUrl}/rest/v1/orders`, {
      method: "POST",
      headers: {
        "apikey": serviceKey,
        "Authorization": `Bearer ${serviceKey}`,
        "Content-Type": "application/json",
        "Prefer": "return=minimal",
      },
      body: JSON.stringify({
        booking_reference: bookingReference,
        customer_name: name.trim(),
        customer_email: email.trim().toLowerCase(),
        amount_paise: 12500,
        currency: "INR",
        status: "pending",
        razorpay_order_id: rpOrder.id,
      }),
    });
    if (!db.ok) {
      // Do not expose database details or secret values to the browser.
      return json({ error: "Could not save your booking. Please retry." }, 502);
    }

    return json({
      key_id: keyId,
      order_id: rpOrder.id,
      amount: 12500,
      currency: "INR",
      booking_reference: bookingReference,
      name: name.trim(),
      email: email.trim().toLowerCase(),
    });
  } catch {
    return json({ error: "Invalid request. Please try again." }, 400);
  }
});
