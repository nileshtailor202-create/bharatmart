/* Seller-specific order list and fulfilment status controls. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 let rows=[],loaded=false;
 const esc2=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money2=v=>"₹"+Number(v||0).toLocaleString("en-IN");
 const statuses=["नया","तैयारी में","भेजने के लिए तैयार","भेज दिया"];
 function currentStatus(o){return ["रद्द","डिलीवर"].includes(o.status)?o.status:(o.sellerStatus||"नया")}
 function render(){
  const root=$("sellerOrdersList");if(!root)return;
  const q=($("sellerOrderSearch")?.value||"").toLowerCase(),f=$("sellerOrderFilter")?.value||"all";
  const list=rows.filter(o=>{
   const items=(o.items||[]).filter(i=>i.sellerId===user?.uid);
   const hay=[o.id,o.customerName,o.phone,...items.map(i=>i.name)].join(" ").toLowerCase();
   return items.length&&(!q||hay.includes(q))&&(f==="all"||currentStatus(o)===f);
  });
  const sellerOrders=rows.filter(o=>(o.items||[]).some(i=>i.sellerId===user?.uid));
  const sellerValue=sellerOrders.filter(o=>o.status!=="रद्द").reduce((sum,o)=>sum+(o.items||[]).filter(i=>i.sellerId===user?.uid).reduce((n,i)=>n+Number(i.price||0)*Number(i.quantity||1),0),0);
  const awaiting=sellerOrders.filter(o=>o.status!=="रद्द"&&["नया","तैयारी में","भेजने के लिए तैयार"].includes(currentStatus(o))).length;
  const delivered=sellerOrders.filter(o=>currentStatus(o)==="डिलीवर").length;
  if($("gOrderCount"))$("gOrderCount").textContent=sellerOrders.length;
  if($("gOrderValue"))$("gOrderValue").textContent=money2(sellerValue);
  if($("gAwaiting"))$("gAwaiting").textContent=awaiting;
  if($("gDelivered"))$("gDelivered").textContent=delivered;
  const summary=$("sellerOrdersSummary");
  if(summary)summary.innerHTML='<div class="stat"><small>आपके कुल Orders</small><strong>'+sellerOrders.length+'</strong></div><div class="stat"><small>तैयारी में</small><strong>'+list.filter(o=>["तैयारी में","भेजने के लिए तैयार"].includes(currentStatus(o))).length+'</strong></div><div class="stat"><small>भेज दिए</small><strong>'+list.filter(o=>["भेज दिया","डिलीवर"].includes(currentStatus(o))).length+'</strong></div><div class="stat"><small>नए Orders</small><strong>'+list.filter(o=>currentStatus(o)==="नया").length+'</strong></div>';
  root.innerHTML=list.map(o=>{
   const items=(o.items||[]).filter(i=>i.sellerId===user?.uid);
   const itemHtml=items.map(i=>'<div class="metric"><span>'+esc2(i.name||"Product")+' × '+Number(i.quantity||1)+'</span><b>'+money2(Number(i.price||0)*Number(i.quantity||1))+'</b></div>').join("");
   const created=o.createdAt?new Date(o.createdAt):null;
   const when=created&&Number.isFinite(created.getTime())?created.toLocaleString("en-IN"):"";
   const st=currentStatus(o),stageIndex=statuses.indexOf(st),paymentReady=o.paymentMethod==="COD"||o.paymentStatus==="Verified",canUpdate=paymentReady&&stageIndex>=0&&!["रद्द","डिलीवर"].includes(o.status);
   return '<article class="panel" style="margin:12px 0"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><div><h3 style="margin:0 0 5px">Order #'+esc2(o.id.slice(0,10).toUpperCase())+'</h3><small class="muted">'+esc2(when)+'</small></div><span class="pill '+(st==="डिलीवर"?"good":st==="भेज दिया"?"warn":"")+'">'+esc2(st)+'</span></div><h4 style="margin:14px 0 7px">आपके Products</h4>'+itemHtml+'<div class="metric"><span>Customer</span><b>'+esc2(o.customerName||"—")+'</b></div><div class="metric"><span>Phone</span><b>'+esc2(o.phone||"—")+'</b></div><div class="metric"><span>Delivery Address</span><b>'+esc2(o.address||"—")+', '+esc2(o.pincode||"")+'</b></div><div class="metric"><span>Payment</span><b>'+esc2(o.paymentMethod||"—")+' · '+esc2(o.paymentStatus||"—")+'</b></div>'+(paymentReady?'':'<div class="notice" style="margin-top:10px">ऑनलाइन पेमेंट Admin से Verified होने तक इस Order की तैयारी / dispatch रोकें।</div>')+(['रद्द','डिलीवर'].includes(o.status)?'<div class="notice" style="margin-top:10px">यह Order बंद हो चुका है; Seller status अब नहीं बदलेगा।</div>':'')+(st==="डिलीवर"&&o.status!=="डिलीवर"?'<div class="notice" style="margin-top:10px">Seller update में यह Order Delivered दिख रहा है। अंतिम delivery confirmation Delivery Partner/Admin से होगी।</div>':'')+(canUpdate?'<div class="actions" style="margin-top:12px"><select data-seller-order-next="'+esc2(o.id)+'" style="min-width:180px;padding:10px;border:1px solid #d9e1ed;border-radius:14px">'+statuses.slice(stageIndex).map(v=>'<option value="'+esc2(v)+'" '+(v===st?"selected":"")+'>'+esc2(v)+'</option>').join("")+'</select><button class="btn" data-seller-order-save="'+esc2(o.id)+'">Update Status</button></div>':'')+((paymentReady&&["भेजने के लिए तैयार","भेज दिया"].includes(st))?'<div class="panel" style="margin-top:12px;background:#f7faff"><b>📮 India Post से भेजें</b><p class="muted" style="margin:6px 0">पोस्ट ऑफिस से मिला Consignment / Tracking Number दर्ज करें।</p><div class="actions"><input data-india-post-tracking="'+esc2(o.id)+'" maxlength="20" placeholder="Tracking Number" value="'+esc2(o.trackingId||"")+'" style="flex:1;min-width:160px;padding:10px;border:1px solid #d9e1ed;border-radius:10px"><button class="btn" data-save-india-post="'+esc2(o.id)+'">Tracking सेव करें</button></div>'+(o.trackingId?'<small class="muted">India Post · '+esc2(o.trackingId)+'</small>':'')+'</div>':'')+'</article>';
  }).join("")||'<div class="empty">'+(loaded?"अभी आपके किसी Product का Order नहीं मिला। पुराने orders के लिए Admin से Sync Seller Orders चलवाएँ।":"Orders लोड करने के लिए tab खोलें।")+'</div>';
 }
 async function load(){
  const root=$("sellerOrdersList");if(!root)return;
  if(!user||seller?.status!=="approved"){loaded=true;rows=[];root.innerHTML='<div class="notice">Seller approval के बाद ही Seller Orders खुलेंगे।</div>';render();return}
  root.innerHTML='<div class="empty">आपके Orders लोड हो रहे हैं…</div>';
  try{
   const response=await window.bmTrustedCall("sellerOrders",{});
   rows=response?.data?.orders||[];
   rows.sort((a,b)=>Date.parse(b.createdAt||0)-Date.parse(a.createdAt||0));
   loaded=true;render();
  }catch(err){loaded=false;root.innerHTML='<div class="notice">Orders नहीं खुल पाए: '+esc2(err.message)+'<br>Admin/Seller Orders की नई Firestore Rules Firebase Console में Publish करना जरूरी है।</div>';}
 }
 document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-save-india-post]");if(!b)return;
  const id=b.dataset.saveIndiaPost,input=document.querySelector('[data-india-post-tracking="'+id+'"]'),trackingId=(input?.value||"").trim().toUpperCase();
  if(!/^[A-Z0-9]{8,20}$/.test(trackingId))return toast("India Post Tracking Number 8 से 20 अक्षर/अंक का भरें।");
  b.disabled=true;
  try{const response=await window.bmTrustedCall("sellerIndiaPostTracking",{orderId:id,trackingId});const order=rows.find(x=>x.id===id);if(order){order.shippingProvider="India Post";order.trackingId=response?.data?.trackingId||trackingId;order.trackingUrl=response?.data?.trackingUrl||"https://www.indiapost.gov.in/_layouts/15/dop.portal.tracking/trackconsignment.aspx";order.sellerStatus="भेज दिया";}toast("India Post Tracking सेव हो गई।");render();}
  catch(err){toast("Tracking सेव नहीं हुई: "+err.message);b.disabled=false;}
 });
 $("sellerOrdersRefresh")?.addEventListener("click",load);
 $("sellerOrderSearch")?.addEventListener("input",render);
 $("sellerOrderFilter")?.addEventListener("change",render);
 $("nav")?.addEventListener("click",e=>{const id=e.target.closest("[data-tab]")?.dataset.tab;if(id==="orders")load()});
 document.addEventListener("click",async e=>{
  const b=e.target.closest("[data-seller-order-save]");if(!b)return;
  if(seller?.status!=="approved")return toast("Approved Seller account जरूरी है।");
  const id=b.dataset.sellerOrderSave,next=document.querySelector('[data-seller-order-next="'+id+'"]')?.value;
  const order=rows.find(x=>x.id===id);if(!order)return toast("Order नहीं मिला।");if(["रद्द","डिलीवर"].includes(order.status))return toast("यह Order बंद हो चुका है; Seller status नहीं बदल सकता।");if(!(order.paymentMethod==="COD"||order.paymentStatus==="Verified"))return toast("Admin payment Verified होने के बाद ही Order status बदलें।");
  if(!statuses.includes(next))return toast("Order status सही चुनें।");
  b.disabled=true;
  try{
   await window.bmTrustedCall("sellerOrderStatus",{orderId:id,status:next});
   const item=rows.find(x=>x.id===id);if(item)item.sellerStatus=next;
   toast("आपके Order का status अपडेट हो गया");render();
  }catch(err){toast("Status अपडेट नहीं हुआ: "+err.message);b.disabled=false}
 });
})();