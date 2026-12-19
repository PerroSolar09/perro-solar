import { createClient } from "npm:@supabase/supabase-js@2";

const allowedOrigins = new Set([
  "https://perrosolar.com",
  "https://www.perrosolar.com",
  "https://fix-tienda-seguridad-y-reser.perro-solar.pages.dev",
  "http://localhost:5500",
  "http://127.0.0.1:5500"
]);
const cors = (origin: string) => ({
  "Access-Control-Allow-Origin": origin,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json"
});
const json = (status: number, body: Record<string, unknown>, headers: Record<string,string>) =>
  new Response(JSON.stringify(body), {status, headers});

async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2,"0")).join("");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin") ?? "";
  const headers = cors(origin);
  if (req.method === "OPTIONS") return allowedOrigins.has(origin)
    ? new Response("ok", {headers}) : new Response("Origen no permitido", {status:403});
  if (req.method !== "POST") return json(405,{error:"Método no permitido"},headers);
  if (!allowedOrigins.has(origin)) return json(403,{error:"Origen no permitido"},headers);
  if (origin === "https://fix-tienda-seguridad-y-reser.perro-solar.pages.dev") {
    return json(403,{error:"Los pagos reales están desactivados en la vista previa. Puedes revisar el catálogo y el carrito, pero no se generarán cobros."},headers);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SECRET_KEY");
    const publicKey = Deno.env.get("WOMPI_PUBLIC_KEY")?.trim();
    const integritySecret = Deno.env.get("WOMPI_INTEGRITY_SECRET")?.trim();
    if (!supabaseUrl || !serviceKey || !publicKey || !integritySecret) {
      console.error("Falta configurar Supabase o Wompi.");
      return json(503,{error:"El sistema de pagos aún no está configurado."},headers);
    }
    if (!publicKey.startsWith("pub_prod_")) {
      return json(503,{error:"La llave pública Wompi no está configurada para producción."},headers);
    }
    const body = await req.json();
    const items = body.items;
    if (!Array.isArray(items) || items.length < 1 || items.length > 20) {
      return json(400,{error:"La selección de productos no es válida."},headers);
    }
    const supabase = createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
    const ipAddress = req.headers.get("cf-connecting-ip")
      ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
      ?? req.headers.get("x-real-ip")
      ?? "unknown";
    const rateKey = await sha256(serviceKey + ":" + ipAddress);
    const {data: rateAllowed,error: rateError} = await supabase.rpc("consume_store_checkout_attempt", {
      p_ip_hash: rateKey
    });
    if (rateError) {
      console.error("No fue posible validar el límite de checkout.");
      return json(503,{error:"No fue posible iniciar el pedido en este momento."},headers);
    }
    if (rateAllowed !== true) {
      return json(429,{error:"Has realizado varios intentos. Espera unos minutos antes de intentarlo de nuevo."},headers);
    }

    const {data: orderData,error: orderError} = await supabase.rpc("create_store_order",{
      p_customer_name: body.customer_name,
      p_customer_email: body.customer_email,
      p_customer_phone: body.customer_phone,
      p_delivery_address: body.delivery_address,
      p_delivery_city: body.delivery_city,
      p_items: items,
      p_notes: body.notes ?? null
    });
    if (orderError) {
      console.error("No se pudo crear pedido:",orderError.message);
      return json(409,{error:"No fue posible reservar los productos. Revisa las existencias y los datos."},headers);
    }
    const order = Array.isArray(orderData) ? orderData[0] : orderData;
    const orderId = String(order.order_id);
    const subtotalCop = Number(order.subtotal_cop);
    const expiresAt = new Date(order.expires_at);
    if (!orderId || !Number.isSafeInteger(subtotalCop) || subtotalCop <= 0 || !Number.isFinite(expiresAt.getTime()) || expiresAt.getTime() <= Date.now()) {
      throw new Error("La reserva devolvió datos inválidos.");
    }
    const reference = "PSSTORE-" + orderId;
    const {data: savedOrder,error:updateError} = await supabase.from("store_orders")
      .update({wompi_reference:reference})
      .eq("id",orderId)
      .eq("status","pending_payment")
      .select("subtotal_cop,shipping_cop,total_cop")
      .single();
    if (updateError || !savedOrder) throw new Error("No se pudo asociar la referencia del pago.");
    const shippingCop = Number(savedOrder.shipping_cop);
    const totalCop = Number(savedOrder.total_cop);
    if (shippingCop !== 10000 || totalCop !== subtotalCop + shippingCop || !Number.isSafeInteger(totalCop)) {
      throw new Error("El total del pedido no coincide con la tarifa de envío configurada.");
    }
    const amountInCents = totalCop * 100;
    const signature = await sha256(reference + String(amountInCents) + "COP" + integritySecret);
    return json(200,{
      success:true,
      order_id:orderId,
      order_number:order.order_number,
      subtotal_cop:subtotalCop,
      shipping_cop:shippingCop,
      total_cop:totalCop,
      expires_at:expiresAt.toISOString(),
      checkout:{
        url:"https://checkout.wompi.co/p/",
        public_key:publicKey,
        currency:"COP",
        amount_in_cents:amountInCents,
        reference,
        signature_integrity:signature
      }
    },headers);
  } catch (error) {
    console.error("Error en checkout:",error instanceof Error ? error.message : "desconocido");
    return json(500,{error:"No fue posible iniciar el pago."},headers);
  }
});