import { createClient } from "npm:@supabase/supabase-js@2";

const respond = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });

const nested = (obj: unknown, path: string): unknown =>
  path.split(".").reduce((v: any, k) => v == null ? undefined : v[k], obj as any);

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let n = 0;
  for (let i = 0; i < a.length; i++) n |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return n === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return respond(405, { error: "Método no permitido" });

  try {
    const eventsSecret = Deno.env.get("WOMPI_EVENTS_SECRET");
    const privateKey = Deno.env.get("WOMPI_PRIVATE_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
    const mailUrl = Deno.env.get("GOOGLE_APPS_SCRIPT_URL");
    const mailSecret = Deno.env.get("GOOGLE_APPS_SCRIPT_SECRET");

    if (!eventsSecret || !privateKey || !supabaseUrl || !serviceKey) {
      console.error("Falta configuración privada de Wompi/Supabase.");
      return respond(503, { error: "Configuración incompleta" });
    }

    const event = await req.json();
    if (event.event !== "transaction.updated") return respond(200, { received: true, ignored: true });
    if (event.environment !== "prod") return respond(400, { error: "Ambiente no permitido" });

    const properties = event.signature?.properties;
    const checks = [
      String(event.signature?.checksum ?? ""),
      String(req.headers.get("X-Event-Checksum") ?? "")
    ].map(v => v.trim().toUpperCase()).filter(v => /^[A-F0-9]{64}$/.test(v));

    if (!Array.isArray(properties) || !properties.length || !checks.length || !Number.isInteger(event.timestamp)) {
      return respond(400, { error: "Firma incompleta" });
    }

    let content = "";
    for (const path of properties) {
      if (typeof path !== "string") return respond(400, { error: "Propiedad inválida" });
      const value = nested(event.data, path);
      if (value === undefined || value === null || typeof value === "object") {
        return respond(400, { error: "Datos de firma inválidos" });
      }
      content += String(value);
    }
    content += String(event.timestamp) + eventsSecret;

    const calculated = await sha256(content);
    if (!checks.some(v => safeEqual(calculated, v))) return respond(401, { error: "Firma no válida" });

    const notified = event.data?.transaction;
    if (!notified?.id || typeof notified.id !== "string") {
      return respond(400, { error: "Transacción sin identificador" });
    }
    if (notified.status !== "APPROVED") {
      return respond(200, { received: true, approved: false, status: notified.status });
    }

    const verify = await fetch(
      "https://production.wompi.co/v1/transactions/" + encodeURIComponent(notified.id),
      { headers: { Authorization: "Bearer " + privateKey, Accept: "application/json" } }
    );
    if (!verify.ok) return respond(502, { error: "No fue posible verificar el pago" });

    const payload = await verify.json();
    const tx = payload.data;
    if (
      !tx || tx.id !== notified.id || tx.status !== "APPROVED" || tx.currency !== "COP" ||
      tx.reference !== notified.reference || tx.amount_in_cents !== notified.amount_in_cents ||
      typeof tx.reference !== "string" || !tx.reference.startsWith("PSSTORE-")
    ) return respond(400, { error: "Transacción no coincidente" });

    const orderId = tx.reference.slice("PSSTORE-".length);
    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });

    const { data: order, error: readError } = await supabase
      .from("store_orders")
      .select("id,order_number,customer_name,customer_email,customer_phone,delivery_address,delivery_city,subtotal_cop,shipping_cop,total_cop,status,wompi_reference,paid_at")
      .eq("id", orderId)
      .maybeSingle();

    if (readError || !order) return respond(404, { error: "Pedido no encontrado" });
    if (order.wompi_reference !== tx.reference || order.shipping_cop !== 10000 || order.total_cop !== order.subtotal_cop + order.shipping_cop || order.total_cop * 100 !== tx.amount_in_cents) {
      return respond(400, { error: "El pago no coincide con el pedido" });
    }

    const { data: result, error: paidError } = await supabase.rpc("mark_store_order_paid", {
      p_order_id: orderId,
      p_payment_reference: tx.id
    });
    if (paidError) {
      console.error("No se pudo confirmar pedido:", paidError.message);
      return respond(409, { error: "No se pudo confirmar el pedido" });
    }

    if (!mailUrl || !mailSecret) {
      console.error("Falta configurar GOOGLE_APPS_SCRIPT_URL o GOOGLE_APPS_SCRIPT_SECRET.");
      return respond(503, {
        received: true,
        approved: true,
        order_id: orderId,
        payment_confirmed: true,
        email_sent: false,
        error: "Pago confirmado; falta configurar el servicio de comprobantes."
      });
    }

    const { data: items, error: itemsError } = await supabase
      .from("store_order_items")
      .select("sku,product_name,product_type,size,quantity,unit_price_cop,line_total_cop")
      .eq("order_id", orderId)
      .order("created_at", { ascending: true });

    if (itemsError || !items?.length) {
      console.error("No fue posible leer los productos del pedido:", itemsError?.message ?? "sin productos");
      return respond(502, {
        received: true, approved: true, order_id: orderId,
        payment_confirmed: true, email_sent: false,
        error: "Pago confirmado; no fue posible obtener el detalle del pedido."
      });
    }

    const mailPayload = {
      secret: mailSecret,
      idempotencyKey: "store-order:" + orderId,
      order: {
        customerEmail: order.customer_email,
        orderNumber: order.order_number,
        items: items.map((item: any) => ({
          name: item.product_name,
          sku: item.sku,
          size: item.size,
          quantity: item.quantity,
          unitPriceCop: item.unit_price_cop,
          lineTotalCop: item.line_total_cop
        })),
        subtotalCop: order.subtotal_cop,
        shippingCop: order.shipping_cop,
        totalCop: order.total_cop,
        customerName: order.customer_name,
        deliveryAddress: order.delivery_address,
        deliveryCity: order.delivery_city,
        customerPhone: order.customer_phone,
        paymentReference: tx.id,
        paidAt: order.paid_at ?? new Date().toISOString()
      }
    };

    let mailResponse: Response;
    try {
      mailResponse = await fetch(mailUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mailPayload),
        redirect: "follow"
      });
    } catch (mailError) {
      console.error("No fue posible contactar el servicio de comprobantes:", mailError);
      return respond(502, {
        received: true, approved: true, order_id: orderId,
        payment_confirmed: true, email_sent: false,
        error: "Pago confirmado; falló la conexión con el servicio de correo."
      });
    }

    const mailText = await mailResponse.text();
    let mailResult: any = null;
    try { mailResult = JSON.parse(mailText); } catch { /* respuesta no JSON */ }

    if (!mailResponse.ok || mailResult?.success !== true) {
      console.error("El servicio de comprobantes no confirmó el envío. HTTP:", mailResponse.status);
      return respond(502, {
        received: true, approved: true, order_id: orderId,
        payment_confirmed: true, email_sent: false,
        error: "Pago confirmado; el comprobante no pudo enviarse.",
        mail_status: mailResponse.status
      });
    }

    return respond(200, {
      received: true,
      approved: true,
      order_id: orderId,
      already_processed: result?.already_processed === true,
      payment_confirmed: true,
      email_sent: true,
      email_already_sent: mailResult.alreadySent === true
    });
  } catch (error) {
    console.error("Error webhook tienda:", error instanceof Error ? error.message : "desconocido");
    return respond(500, { error: "Error interno" });
  }
});