(() => {
 const SUPABASE_URL = "https://cnerrzugccdkpyxnbrla.supabase.co";
 const SUPABASE_KEY = "sb_publishable_wmrre7oCJ0RByiwZCXhQog_Jz29_SAD";
 const grid = document.getElementById("product-grid");
 const money = n => new Intl.NumberFormat("es-CO",{style:"currency",currency:"COP",maximumFractionDigits:0}).format(n);
 let products = [], filter = "all", cart = [];
 const escapeHtml = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 async function loadProducts(){
  try{
   const response = await fetch(SUPABASE_URL + "/rest/v1/store_products?select=sku,product_type,reference_code,name,description,color,size,price_cop,stock_quantity,track_inventory,image_front_url,image_back_url,active&active=eq.true&order=sort_order.asc",{
    headers:{apikey:SUPABASE_KEY,Authorization:"Bearer "+SUPABASE_KEY}
   });
   if(!response.ok) throw new Error("No fue posible consultar el catálogo ("+response.status+").");
   products = await response.json(); render();
  }catch(error){grid.innerHTML='<p class="empty-state">No pudimos cargar el catálogo en este momento. Intenta actualizar la página.</p>';document.getElementById("product-count").textContent="Catálogo no disponible";console.error(error);}
 }
 function grouped(){
  const map=new Map();
  for(const p of products){
   const key=p.product_type==="shirt" ? "shirt-"+p.reference_code : p.sku;
   if(!map.has(key)) map.set(key,{...p,variants:[]});
   map.get(key).variants.push(p);
  }
  return [...map.values()];
 }
 function render(){
  const items=grouped().filter(p=>filter==="all"||p.product_type===filter||(filter==="sticker"&&p.product_type==="bundle"));
  document.getElementById("product-count").textContent=items.length+" productos";
  if(!items.length){grid.innerHTML='<p class="empty-state">No hay productos en esta categoría.</p>';return;}
  grid.innerHTML=items.map(p=>{
   const stock=p.product_type==="bundle"?Math.min(...products.filter(x=>x.product_type==="sticker"&&x.track_inventory).map(x=>x.stock_quantity??0)):p.variants.reduce((n,v)=>n+(v.track_inventory?(v.stock_quantity||0):0),0);
   const sizes=p.variants.map(v=>v.size).filter(Boolean);
   const img=p.image_front_url||"";
   const desc=p.product_type==="shirt" ? (p.color+" · "+(p.description||"Diseño oficial Perro Solar")) : (p.description||"Producto oficial Perro Solar");
   return '<article class="product-card"><img class="product-image" src="'+escapeHtml(img)+'" alt="'+escapeHtml(p.name)+'" loading="lazy"><div class="product-info"><p class="product-kicker">'+(p.product_type==="shirt"?"CAMISETA · REF. "+escapeHtml(p.reference_code):p.product_type==="bundle"?"PACK ESPECIAL":"STICKER")+'</p><h2>'+escapeHtml(p.name)+'</h2><p class="product-description">'+escapeHtml(desc)+'</p><div class="product-bottom"><strong class="product-price">'+money(p.price_cop)+'</strong><span class="stock-label">'+(stock>0?(stock+" disponibles"):"Agotado")+'</span></div><div class="product-actions">'+(sizes.length?'<select class="size-select" aria-label="Seleccionar talla" data-size="'+escapeHtml(p.reference_code)+'">'+sizes.map(s=>'<option value="'+escapeHtml(s)+'">'+escapeHtml(s)+'</option>').join("")+'</select>':'')+'<button class="add-cart" data-key="'+escapeHtml(p.sku)+'" '+(stock<=0?'disabled':'')+'>Agregar</button></div></div></article>';
  }).join("");
  grid.querySelectorAll(".add-cart").forEach(btn=>btn.addEventListener("click",()=>addToCart(btn.dataset.key,btn.closest(".product-card"))));
 }
 function availableStock(p){
  if(p.product_type==="bundle"){
   const components=products.filter(x=>x.product_type==="sticker"&&x.track_inventory);
   return components.length?Math.min(...components.map(x=>x.stock_quantity||0)):0;
  }
  return p.track_inventory?(p.stock_quantity||0):999;
 }
 function addToCart(sku,card){
  const p=products.find(x=>x.sku===sku);if(!p)return;
  const size=card.querySelector(".size-select")?.value;
  const variant=p.product_type==="shirt"?products.find(x=>x.product_type==="shirt"&&x.reference_code===p.reference_code&&x.size===size):p;
  if(!variant)return;
  const key=variant.sku, existing=cart.find(x=>x.sku===key);
  const available=availableStock(variant);
  if(existing && existing.quantity>=available){alert("No hay más unidades disponibles de esta talla.");return;}
  if(!existing && available<1){alert("Este producto está agotado.");return;}
  if(existing)existing.quantity++;else cart.push({...variant,quantity:1});
  renderCart();
 }
 function renderCart(){
  const count=cart.reduce((n,x)=>n+x.quantity,0),total=cart.reduce((n,x)=>n+x.quantity*x.price_cop,0);
  document.getElementById("cart-count").textContent=count;document.getElementById("cart-fab-count").textContent=count;document.getElementById("cart-total").textContent=money(total);
  const el=document.getElementById("cart-items");
  el.innerHTML=cart.length?cart.map(x=>'<div class="cart-line"><img src="'+escapeHtml(x.image_front_url||"")+'" alt=""><div><strong>'+escapeHtml(x.name)+'</strong><small>'+(x.size?"Talla "+escapeHtml(x.size)+" · ":"")+money(x.price_cop)+' × '+x.quantity+'</small></div><button class="remove-line" data-sku="'+escapeHtml(x.sku)+'" aria-label="Quitar producto">×</button></div>').join(""):'<p class="cart-empty">Aún no has agregado productos.</p>';
  el.querySelectorAll(".remove-line").forEach(b=>b.addEventListener("click",()=>{cart=cart.filter(x=>x.sku!==b.dataset.sku);renderCart()}));
 }
 document.querySelectorAll(".filter").forEach(b=>b.addEventListener("click",()=>{filter=b.dataset.filter;document.querySelectorAll(".filter").forEach(x=>x.classList.toggle("active",x===b));render()}));
 const panel=document.getElementById("cart-panel"),backdrop=document.getElementById("cart-backdrop");
 const open=()=>{panel.classList.add("open");backdrop.classList.add("open")},close=()=>{panel.classList.remove("open");backdrop.classList.remove("open")};
 document.getElementById("cart-open").addEventListener("click",open);document.getElementById("cart-close").addEventListener("click",close);backdrop.addEventListener("click",close);
 const toggle=document.querySelector(".menu-toggle"),nav=document.querySelector("header nav");
 if(toggle&&nav){toggle.addEventListener("click",()=>{nav.classList.toggle("active");toggle.setAttribute("aria-expanded",nav.classList.contains("active"))});nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>nav.classList.remove("active")))}
 loadProducts();
})();