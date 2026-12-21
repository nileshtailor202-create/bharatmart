/* BharatMart Admin operational pages. Uses existing collections/rules only. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 let reviewRows=[],reviewsLoaded=false;
 const esc2=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money2=v=>"₹"+Number(v||0).toLocaleString("en-IN");
 function renderInventory(){
  const root=$("adminInventoryRows");if(!root)return;
  const q=($("adminInventorySearch")?.value||"").toLowerCase(),f=$("adminInventoryFilter")?.value||"all";
  const list=(products||[]).filter(p=>{
   const stock=Number(p.stock||0),hay=(p.name+" "+p.category+" "+p.sellerId).toLowerCase();
   return (!q||hay.includes(q))&&(f==="all"||(f==="low"&&stock>0&&stock<=10)||(f==="out"&&stock===0)||(f==="available"&&stock>10));
  }).sort((x,y)=>Number(x.stock||0)-Number(y.stock||0));
  root.innerHTML=list.map(p=>'<tr><td><b>'+esc2(p.name||"Product")+'</b><br><small class="muted">'+esc2(p.category||"—")+'</small></td><td><small>'+esc2(p.sellerId||"Admin listing").slice(0,12)+'</small></td><td>'+esc2(p.status||"—")+'</td><td><b>'+Number(p.stock||0)+'</b></td><td><div class="actions"><input type="number" min="0" max="100000" value="'+Number(p.stock||0)+'" data-admin-stock-value="'+esc2(p.id)+'" style="width:90px;padding:8px;border:1px solid #d9e1ed;border-radius:12px"><button class="btn" data-admin-stock-save="'+esc2(p.id)+'">Save</button></div></td></tr>').join("")||'<tr><td colspan="5" class="empty">कोई Product नहीं मिला।</td></tr>';
 }
 function customerData(){
  const map=new Map();
  (orders||[]).forEach(o=>{
   const phone=String(o.phone||"").trim(),name=String(o.customerName||"Customer").trim(),key=phone||name;
   const item=map.get(key)||{name,phone,count:0,total:0};
   item.count++;if(o.status!=="रद्द")item.total+=Number(o.total||0);map.set(key,item);
  });
  return [...map.values()].sort((x,y)=>y.count-x.count);
 }
 function renderCustomers(){
  const root=$("adminCustomerRows");if(!root)return;
  const q=($("adminCustomerSearch")?.value||"").toLowerCase();
  const rows=customerData().filter(x=>(x.name+" "+x.phone).toLowerCase().includes(q));
  root.innerHTML=rows.map(x=>'<tr><td><b>'+esc2(x.name)+'</b></td><td>'+esc2(x.phone||"—")+'</td><td>'+x.count+'</td><td>'+money2(x.total)+'</td></tr>').join("")||'<tr><td colspan="4" class="empty">Customer records नहीं मिले।</td></tr>';
 }
 function renderReviews(){
  const root=$("adminReviewRows");if(!root)return;
  const q=($("adminReviewSearch")?.value||"").toLowerCase(),f=$("adminReviewFilter")?.value||"all";
  const rows=reviewRows.filter(r=>(f==="all"||String(r.rating)===f)&&((r.productName+" "+r.text).toLowerCase().includes(q)));
  root.innerHTML=rows.map(r=>'<tr><td><b>'+esc2(r.productName||"Product")+'</b><br><small class="muted">#'+esc2(r.productId||"").slice(0,10)+'</small></td><td><b>'+Number(r.rating||0)+'/5</b><br><span style="color:#d49a00">'+("★".repeat(Math.max(0,Math.min(5,Number(r.rating||0)))))+'</span></td><td>'+esc2(r.text||"—")+'</td><td><button class="btn danger" data-admin-review-delete="'+esc2(r.id)+'">Remove</button></td></tr>').join("")||'<tr><td colspan="4" class="empty">'+(reviewsLoaded?"अभी कोई Review नहीं मिला।":"Review लोड नहीं हुए।")+'</td></tr>';
 }
 async function loadReviews(){
  const root=$("adminReviewRows");if(root)root.innerHTML='<tr><td colspan="4" class="empty">Reviews लोड हो रहे हैं…</td></tr>';
  try{
   const snap=await db.collection("reviews").limit(300).get();
   reviewRows=snap.docs.map(d=>{const v=d.data(),p=(products||[]).find(x=>x.id===v.productId);return {id:d.id,...v,productName:p?.name||"Product"}});reviewsLoaded=true;renderReviews();
  }catch(err){reviewsLoaded=false;if(root)root.innerHTML='<tr><td colspan="4" class="empty">Reviews नहीं खुले: '+esc2(err.message)+'</td></tr>';}
 }
 // Extend the existing render cycle so these pages stay in sync with Refresh/actions.
 const previousRenderAll=renderAll;
 renderAll=function(){previousRenderAll();renderInventory();renderCustomers();};
 $("adminInventorySearch")?.addEventListener("input",renderInventory);
 $("adminInventoryFilter")?.addEventListener("change",renderInventory);
 $("adminCustomerSearch")?.addEventListener("input",renderCustomers);
 $("adminReviewSearch")?.addEventListener("input",renderReviews);
 $("adminReviewFilter")?.addEventListener("change",renderReviews);
 $("adminReviewRefresh")?.addEventListener("click",()=>{reviewsLoaded=false;loadReviews()});
 $("adminSyncSellerOrders")?.addEventListener("click",async()=>{
  if(!Array.isArray(orders)||!orders.length){toast("Sync करने के लिए कोई order नहीं मिला।");return}
  const byId=new Map((products||[]).map(p=>[p.id,p]));
  const batch=db.batch();let changed=0;
  (orders||[]).forEach(o=>{
   const items=(o.items||[]).map(item=>{const product=byId.get(item.productId),sellerId=item.sellerId||product?.sellerId||"";return sellerId?{...item,sellerId}:{...item}});
   const sellerIds=[...new Set(items.map(item=>item.sellerId).filter(Boolean))];
   if(!sellerIds.length)return;
   const sellerStatuses={...(o.sellerStatuses||{})};sellerIds.forEach(id=>{if(!sellerStatuses[id])sellerStatuses[id]="नया"});
   const oldIds=[...(o.sellerIds||[])].sort().join("|"),newIds=[...sellerIds].sort().join("|");
   if(oldIds!==newIds||JSON.stringify(o.items||[])!==JSON.stringify(items)||!o.sellerStatuses){batch.update(db.collection("orders").doc(o.id),{items,sellerIds,sellerStatuses});changed++}
  });
  if(!changed){toast("कोई पुराना Seller order update करने योग्य नहीं मिला।");return}
  const b=$("adminSyncSellerOrders");if(b){b.disabled=true;b.textContent="Sync हो रहा है…"}
  try{await batch.commit();toast(changed+" पुराने orders Seller mapping के साथ sync हुए");await loadAll()}
  catch(err){toast("Sync नहीं हुआ: "+err.message)}
  finally{if(b){b.disabled=false;b.textContent="Sync Seller Orders"}}
 });
 $("nav")?.addEventListener("click",e=>{if(e.target.closest('[data-tab="reviews"]'))loadReviews();if(e.target.closest('[data-tab="inventory"]'))renderInventory();if(e.target.closest('[data-tab="customers"]'))renderCustomers()});
 $("adminInventoryExport")?.addEventListener("click",()=>{
  const rows=[["Product ID","Name","Category","Seller ID","Stock","Status"],...(products||[]).map(p=>[p.id,p.name,p.category,p.sellerId,p.stock,p.status])];
  const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="bharatmart-inventory.csv";a.click();URL.revokeObjectURL(url);
 });
 $("adminCustomersExport")?.addEventListener("click",()=>{
  const rows=[["Customer","Phone","Orders","Order Total"],...customerData().map(x=>[x.name,x.phone,x.count,x.total])];
  const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="bharatmart-customers.csv";a.click();URL.revokeObjectURL(url);
 });
 document.addEventListener("click",async e=>{
  const stock=e.target.closest("[data-admin-stock-save]"),del=e.target.closest("[data-admin-review-delete]");
  if(stock){
   const id=stock.dataset.adminStockSave,input=document.querySelector('[data-admin-stock-value="'+id+'"]'),value=Number(input?.value);
   if(!Number.isInteger(value)||value<0||value>100000){toast("Stock 0 से 100000 के बीच पूरा अंक होना चाहिए।");return}
   stock.disabled=true;
   try{await db.collection("products").doc(id).update({stock:value,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});toast("Stock अपडेट हो गया");await loadAll()}
   catch(err){toast("Stock अपडेट नहीं हुआ: "+err.message);stock.disabled=false}
  }
  if(del){
   if(!confirm("यह review हटाना है?"))return;
   del.disabled=true;
   try{await db.collection("reviews").doc(del.dataset.adminReviewDelete).delete();reviewRows=reviewRows.filter(r=>r.id!==del.dataset.adminReviewDelete);renderReviews();toast("Review हटा दिया गया")}
   catch(err){toast("Review नहीं हटाया: "+err.message);del.disabled=false}
  }
 });
 if(document.readyState!=="loading")renderInventory();else document.addEventListener("DOMContentLoaded",renderInventory,{once:true});
})();