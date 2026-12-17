(() => {
 const SUPABASE_URL = "https://cnerrzugccdkpyxnbrla.supabase.co";
 const SUPABASE_KEY = "sb_publishable_wmrre7oCJ0RByiwZCXhQog_Jz29_SAD";
 const grid = document.getElementById("product-grid");
 const SHIPPING_COP = 10000;
 const money = n => new Intl.NumberFormat("es-CO",{style:"currency",currency:"COP",maximumFractionDigits:0}).format(Number(n)||0);
 let products = [], filter = "all", cart = [], submitting = false;
 const escapeHtml = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const byId = id => document.getElementById(id);

 async function loadProducts(){
  try{
   const response = await fetch(SUPABASE_URL + "/rest/v1/store_products?select=sku,product_type,reference_code,name,description,color,size,price_cop,stock_quantity,track_inventory,image_front_url,image_back_url,active&active=eq.true&order=sort_order.asc",{
    headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY}
   });
   if(!response.ok) throw new Error("No fue posible consultar el catálogo ("+response.status+").");
   products = await response.json();
   render();
  }catch(error){
   grid.innerHTML='<p class="empty-state">No pudimos cargar el catálogo en este momento. Intenta actualizar la página.</p>';
   byId("product-count").textContent="Catálogo no disponible";
   console.error(error);
  }
 }

 function grouped(){
  const map=new Map();
  for(const p of products){
   // Los stickers individuales se conservan como componentes de inventario,
   // pero el catálogo comercial muestra únicamente el paquete de cuatro.
   if(p.product_type==="sticker") continue;
   const key=p.product_type==="shirt" ? "shirt-"+p.reference_code : p.sku;
   if(!map.has(key)) map.set(key,{...p,variants:[]});
   map.get(key).variants.push(p);
  }
  return [...map.values()];
 }

 function availableStock(p){
  if(p.product_type==="bundle"){
   const components=products.filter(x=>x.product_type==="sticker"&&x.track_inventory);
   return components.length?Math.min(...components.map(x=>Number(x.stock_quantity)||0)):0;
  }
  return p.track_inventory?(Number(p.stock_quantity)||0):999;
 }

 function render(){
  const items=grouped().filter(p=>filter==="all"||p.product_type===filter||(filter==="sticker"&&p.product_type==="bundle"));
  byId("product-count").textContent=items.length+" productos";
  if(!items.length){grid.innerHTML='<p class="empty-state">No hay productos en esta categoría.</p>';return;}
  grid.innerHTML=items.map(p=>{
   const stock=p.product_type==="shirt"?p.variants.reduce((n,v)=>n+availableStock(v),0):availableStock(p);
   const sizes=p.variants.map(v=>v.size).filter(Boolean);
   const img=p.image_front_url||"";
   const desc=p.product_type==="shirt"?(p.color+" · "+(p.description||"Diseño oficial Perro Solar")):(p.description||"Producto oficial Perro Solar");
   const kicker=p.product_type==="shirt"?"CAMISETA · REF. "+escapeHtml(p.reference_code):p.product_type==="bundle"?"PACK ESPECIAL":"STICKER";
   return '<article class="product-card"><img class="product-image" src="'+escapeHtml(img)+'" alt="'+escapeHtml(p.name)+'" loading="lazy"><div class="product-info"><p class="product-kicker">'+kicker+'</p><h2>'+escapeHtml(p.name)+'</h2><p class="product-description">'+escapeHtml(desc)+'</p><div class="product-bottom"><strong class="product-price">'+money(p.price_cop)+'</strong><span class="stock-label">'+(stock>0?(stock+" disponibles"):"Agotado")+'</span></div><div class="product-actions">'+(sizes.length?'<select class="size-select" aria-label="Seleccionar talla">'+sizes.map(s=>'<option value="'+escapeHtml(s)+'">'+escapeHtml(s)+'</option>').join("")+'</select>':'')+'<button class="add-cart" data-key="'+escapeHtml(p.sku)+'" '+(stock<=0?'disabled':'')+'>Agregar</button></div></div></article>';
  }).join("");
  grid.querySelectorAll(".add-cart").forEach(btn=>btn.addEventListener("click",()=>addToCart(btn.dataset.key,btn.closest(".product-card"))));
 }

 function addToCart(sku,card){
  const p=products.find(x=>x.sku===sku);if(!p)return;
  const size=card.querySelector(".size-select")?.value;
  const variant=p.product_type==="shirt"?products.find(x=>x.product_type==="shirt"&&x.reference_code===p.reference_code&&x.size===size):p;
  if(!variant)return;
  const existing=cart.find(x=>x.sku===variant.sku);
  const available=availableStock(variant);
  if((existing?.quantity||0)>=available){alert("No hay más unidades disponibles de esta variante.");return;}
  if(existing)existing.quantity++;else cart.push({...variant,quantity:1});
  renderCart();
 }

 function renderCart(){
  const count=cart.reduce((n,x)=>n+x.quantity,0),total=cart.reduce((n,x)=>n+x.quantity*x.price_cop,0);
  byId("cart-count").textContent=count;
  byId("cart-fab-count").textContent=count;
  byId("cart-total").textContent=money(total);
  byId("cart-shipping").textContent=money(count?SHIPPING_COP:0);
  byId("cart-grand-total").textContent=money(total+(count?SHIPPING_COP:0));
  byId("checkout-subtotal").textContent=money(total);
  byId("checkout-shipping").textContent=money(count?SHIPPING_COP:0);
  byId("checkout-total").textContent=money(total+(count?SHIPPING_COP:0));
  byId("checkout-open").disabled=count===0||submitting;
  const el=byId("cart-items");
  el.innerHTML=cart.length?cart.map(x=>'<div class="cart-line"><img src="'+escapeHtml(x.image_front_url||"")+'" alt=""><div><strong>'+escapeHtml(x.name)+'</strong><small>'+(x.size?"Talla "+escapeHtml(x.size)+" · ":"")+money(x.price_cop)+' × '+x.quantity+'</small></div><button class="remove-line" data-sku="'+escapeHtml(x.sku)+'" aria-label="Quitar producto">×</button></div>').join(""):'<p class="cart-empty">Aún no has agregado productos.</p>';
  el.querySelectorAll(".remove-line").forEach(b=>b.addEventListener("click",()=>{cart=cart.filter(x=>x.sku!==b.dataset.sku);renderCart()}));
 }

 document.querySelectorAll(".filter").forEach(b=>b.addEventListener("click",()=>{
  filter=b.dataset.filter;
  document.querySelectorAll(".filter").forEach(x=>x.classList.toggle("active",x===b));
  render();
 }));

 const panel=byId("cart-panel"),backdrop=byId("cart-backdrop");
 const openCart=()=>{panel.classList.add("open");backdrop.classList.add("open")};
 const closeCart=()=>{panel.classList.remove("open");backdrop.classList.remove("open")};
 byId("cart-open").addEventListener("click",openCart);
 byId("cart-close").addEventListener("click",closeCart);
 backdrop.addEventListener("click",closeCart);

 const modal=byId("checkout-modal"),checkoutForm=byId("checkout-form");
 const openCheckout=()=>{
  if(!cart.length)return;
  closeCart();
  byId("checkout-error").textContent="";
  modal.classList.add("open");
  modal.setAttribute("aria-hidden","false");
  const subtotal=cart.reduce((n,x)=>n+x.quantity*x.price_cop,0);
  byId("checkout-subtotal").textContent=money(subtotal);
  byId("checkout-shipping").textContent=money(SHIPPING_COP);
  byId("checkout-total").textContent=money(subtotal+SHIPPING_COP);
 };
 const closeCheckout=()=>{
  if(submitting)return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden","true");
 };
 byId("checkout-open").addEventListener("click",openCheckout);
 byId("checkout-close").addEventListener("click",closeCheckout);
 modal.addEventListener("click",event=>{if(event.target===modal)closeCheckout()});

 function addHidden(form,name,value){
  const input=document.createElement("input");
  input.type="hidden";input.name=name;input.value=String(value??"");
  form.appendChild(input);
 }

 checkoutForm.addEventListener("submit",async event=>{
  event.preventDefault();
  if(submitting||!cart.length)return;
  const submit=byId("checkout-submit"),error=byId("checkout-error");
  error.textContent="";
  submitting=true;submit.disabled=true;submit.textContent="Preparando pago…";
  byId("checkout-open").disabled=true;
  try{
   const values=Object.fromEntries(new FormData(checkoutForm).entries());
   const items=cart.map(item=>({sku:item.sku,quantity:item.quantity,size:item.size||null}));
   const response=await fetch(SUPABASE_URL+"/functions/v1/create-store-checkout",{
    method:"POST",
    headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY,"Content-Type":"application/json"},
    body:JSON.stringify({
     customer_name:values.customer_name,
     customer_email:values.customer_email,
     customer_phone:values.customer_phone,
     delivery_address:values.delivery_address,
     delivery_city:values.delivery_city,
     notes:values.notes||null,
     items
    })
   });
   const data=await response.json().catch(()=>({}));
   if(!response.ok||data.success!==true||!data.checkout)throw new Error(data.error||"No fue posible iniciar el pedido. Verifica tus datos e intenta nuevamente.");
   const checkout=data.checkout;
   const wompiForm=document.createElement("form");
   wompiForm.method="GET";wompiForm.action=checkout.url||"https://checkout.wompi.co/p/";
   addHidden(wompiForm,"public-key",checkout.public_key);
   addHidden(wompiForm,"currency",checkout.currency);
   addHidden(wompiForm,"amount-in-cents",checkout.amount_in_cents);
   addHidden(wompiForm,"reference",checkout.reference);
   addHidden(wompiForm,"signature:integrity",checkout.signature_integrity);
   const redirect=new URL(window.location.href);
   redirect.searchParams.set("pedido",data.order_number||data.order_id);
   redirect.searchParams.set("pago","pendiente");
   addHidden(wompiForm,"redirect-url",redirect.toString());
   if(data.expires_at)addHidden(wompiForm,"expiration-time",data.expires_at);
   addHidden(wompiForm,"customer-data:email",values.customer_email);
   addHidden(wompiForm,"customer-data:full-name",values.customer_name);
   addHidden(wompiForm,"customer-data:phone-number",values.customer_phone);
   addHidden(wompiForm,"customer-data:phone-number-prefix","+57");
   document.body.appendChild(wompiForm);
   wompiForm.submit();
  }catch(err){
   error.textContent=err instanceof Error?err.message:"Ocurrió un error al preparar el pago.";
   submitting=false;submit.disabled=false;submit.textContent="Continuar a Wompi";
   byId("checkout-open").disabled=cart.length===0;
  }
 });

 const params=new URLSearchParams(window.location.search);
 if(params.has("pedido")&&params.get("pago")==="pendiente"){
  const note=document.createElement("div");
  note.className="payment-return-note";
  note.textContent="Tu pedido "+params.get("pedido")+" está pendiente de verificación. La confirmación se enviará a tu correo cuando Wompi reporte el pago.";
  const hero=document.querySelector(".shop-hero");
  hero?.appendChild(note);
 }

 const toggle=document.querySelector(".menu-toggle"),nav=document.querySelector("header nav");
 if(toggle&&nav){
  toggle.addEventListener("click",()=>{
   nav.classList.toggle("active");
   toggle.setAttribute("aria-expanded",nav.classList.contains("active"));
  });
  nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>nav.classList.remove("active")));
 }
 renderCart();
 loadProducts();
})();