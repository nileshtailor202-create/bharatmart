/* BharatMart Seller operations: own-stock controls and product reviews. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 let reviewRows=[],reviewsLoaded=false;
 const esc2=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function renderInventory(){
  const root=$("sellerInventoryRows");if(!root)return;
  const q=($("sellerInventorySearch")?.value||"").toLowerCase(),f=$("sellerInventoryFilter")?.value||"all";
  if(seller?.status!=="approved"){root.innerHTML='<tr><td colspan="5" class="empty">Seller approval के बाद stock manage कर पाएँगे।</td></tr>';return}
  const list=(products||[]).filter(p=>{const n=Number(p.stock||0);return (!q||(p.name+" "+p.category).toLowerCase().includes(q))&&(f==="all"||(f==="low"&&n>0&&n<=10)||(f==="out"&&n===0))}).sort((a,b)=>Number(a.stock||0)-Number(b.stock||0));
  root.innerHTML=list.map(p=>'<tr><td><b>'+esc2(p.name||"Product")+'</b><br><small class="muted">'+esc2(p.category||"—")+'</small></td><td>'+esc2(p.status||"—")+'</td><td><b>'+Number(p.stock||0)+'</b></td><td><input type="number" min="0" max="100000" value="'+Number(p.stock||0)+'" data-seller-stock-value="'+esc2(p.id)+'" style="width:95px;padding:8px;border:1px solid #d9e1ed;border-radius:12px"></td><td><button class="btn" data-seller-stock-save="'+esc2(p.id)+'">Save</button></td></tr>').join("")||'<tr><td colspan="5" class="empty">कोई Product नहीं मिला।</td></tr>';
 }
 function renderReviews(){
  const root=$("sellerReviewRows");if(!root)return;
  const q=($("sellerReviewSearch")?.value||"").toLowerCase(),f=$("sellerReviewFilter")?.value||"all";
  const rows=reviewRows.filter(r=>(f==="all"||String(r.rating)===f)&&((r.productName+" "+r.text).toLowerCase().includes(q)));
  const count=rows.length,avg=count?rows.reduce((n,r)=>n+Number(r.rating||0),0)/count:0;
  const summary=$("sellerReviewSummary");if(summary)summary.innerHTML='<div class="stat"><small>Reviews shown</small><strong>'+count+'</strong></div><div class="stat"><small>Average rating</small><strong>'+(count?avg.toFixed(1)+"/5":"—")+'</strong></div>';
  root.innerHTML=rows.map(r=>'<article class="panel" style="margin:10px 0"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><b>'+esc2(r.productName||"Product")+'</b><strong style="color:#c18a00">'+Number(r.rating||0)+'/5 ★</strong></div><p style="margin:9px 0 0;line-height:1.6">'+esc2(r.text||"—")+'</p></article>').join("")||'<div class="empty">'+(reviewsLoaded?"आपके products पर अभी कोई review नहीं है।":"Reviews लोड करें।")+'</div>';
 }
 async function loadReviews(){
  const root=$("sellerReviewRows");if(root)root.innerHTML='<div class="empty">आपके product reviews लोड हो रहे हैं…</div>';
  if(!user||!products?.length){reviewRows=[];reviewsLoaded=true;renderReviews();return}
  try{
   const ids=products.map(p=>p.id);let found=[];
   for(let i=0;i<ids.length;i+=10){
    const batch=ids.slice(i,i+10);
    const snaps=await Promise.all(batch.map(id=>db.collection("reviews").where("productId","==",id).limit(50).get()));
    snaps.forEach(snap=>snap.docs.forEach(d=>{const v=d.data(),p=products.find(x=>x.id===v.productId);found.push({id:d.id,...v,productName:p?.name||"Product"})}));
   }
   reviewRows=found;reviewsLoaded=true;renderReviews();
  }catch(err){reviewsLoaded=false;if(root)root.innerHTML='<div class="empty">Reviews नहीं खुले: '+esc2(err.message)+'</div>';}
 }
 const previousRender=render;
 render=function(){previousRender();renderInventory();};
 $("sellerInventorySearch")?.addEventListener("input",renderInventory);
 $("sellerInventoryFilter")?.addEventListener("change",renderInventory);
 $("sellerReviewSearch")?.addEventListener("input",renderReviews);
 $("sellerReviewFilter")?.addEventListener("change",renderReviews);
 $("sellerReviewRefresh")?.addEventListener("click",()=>{reviewsLoaded=false;loadReviews()});
 $("nav")?.addEventListener("click",e=>{
  if(e.target.closest('[data-tab="inventory"]'))renderInventory();
  if(e.target.closest('[data-tab="reviews"]')){reviewsLoaded=false;loadReviews()}
 });
 $("sellerInventoryExport")?.addEventListener("click",()=>{
  const rows=[["Product ID","Name","Category","Price","MRP","Stock","Status"],...(products||[]).map(p=>[p.id,p.name,p.category,p.price,p.mrp||p.oldPrice,p.stock,p.status])];
  const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
  const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"}));const a=document.createElement("a");a.href=url;a.download="bharatmart-my-inventory.csv";a.click();URL.revokeObjectURL(url);
 });
 document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-seller-stock-save]");if(!b)return;
  const id=b.dataset.sellerStockSave,input=document.querySelector('[data-seller-stock-value="'+id+'"]'),value=Number(input?.value);
  if(seller?.status!=="approved"){toast("Seller approval जरूरी है।");return}
  if(!Number.isInteger(value)||value<0||value>100000){toast("Stock 0 से 100000 के बीच पूरा अंक होना चाहिए।");return}
  b.disabled=true;
  try{await db.collection("products").doc(id).update({stock:value,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});toast("आपका stock अपडेट हो गया");await loadData()}
  catch(err){toast("Stock अपडेट नहीं हुआ: "+err.message);b.disabled=false}
 });
 if(document.readyState!=="loading")renderInventory();else document.addEventListener("DOMContentLoaded",renderInventory,{once:true});
})();