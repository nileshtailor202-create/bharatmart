(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money=value=>"₹"+Number(value||0).toLocaleString("en-IN");
 let requests=[];
 function toast(message){
  const el=$("toast");
  if(el){el.textContent=message;el.style.display="block";clearTimeout(window._bmSellerReturnToast);window._bmSellerReturnToast=setTimeout(()=>el.style.display="none",2800)}
 }
 function stateLabel(status){
  return ({requested:"Return Request नई है",return_received:"Product Seller को मिल गया",seller_approved:"Refund Admin को भेजा गया",seller_rejected:"Return अस्वीकार",refunded:"Refund पूरा"})[status]||status||"Pending";
 }
 function render(){
  const summary=$("sellerReturnsSummary"),host=$("sellerReturnsList");
  if(!summary||!host)return;
  const count=status=>requests.filter(r=>r.status===status).length;
  summary.innerHTML='<div class="stat"><small>नई Return Requests</small><strong>'+count("requested")+'</strong></div><div class="stat"><small>Seller को मिले</small><strong>'+count("return_received")+'</strong></div><div class="stat"><small>Refund मंजूर</small><strong>'+count("seller_approved")+'</strong></div><div class="stat"><small>Rejected</small><strong>'+count("seller_rejected")+'</strong></div>';
  const style='<style>.bm-seller-return-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:13px;margin-top:14px}.bm-seller-return{background:#fff;border:1px solid #e3eaf3;border-radius:18px;padding:16px;box-shadow:0 8px 25px #092b620b;min-width:0}.bm-seller-return-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.bm-seller-return h3{margin:0 0 5px;font-size:16px;color:#132c5b}.bm-seller-return small{color:#718096}.bm-seller-return .pill{white-space:nowrap}.bm-seller-return-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0}.bm-seller-return-meta div{background:#f5f8fd;border-radius:11px;padding:10px}.bm-seller-return-meta span{display:block;color:#718096;font-size:10px}.bm-seller-return-meta b{display:block;margin-top:4px;font-size:13px}.bm-seller-return-photo{display:block;max-width:100%;width:auto;max-height:180px;object-fit:contain;margin:10px 0;border:1px solid #e5eaf2;border-radius:12px;background:#f7f9fc}.bm-seller-return textarea{width:100%;min-height:64px;border:1px solid #dbe3ef;border-radius:11px;padding:10px;margin:10px 0}.bm-seller-return-actions{display:flex;gap:8px;flex-wrap:wrap}.bm-seller-return-actions .btn{flex:1;min-width:120px}.bm-seller-return .notice{margin:10px 0;text-align:left}.bm-return-status{display:inline-block;border-radius:30px;padding:6px 10px;background:#fff4d7;color:#77540a;font-size:10px;font-weight:800}.bm-return-status.good{background:#e6f7ef;color:#126b48}.bm-return-status.bad{background:#ffeded;color:#a02c37}@media(max-width:760px){.bm-seller-return-grid{grid-template-columns:1fr}.bm-seller-return{padding:14px}}</style>';
  const cards=requests.map(r=>{
   let actions="";
   if(r.status==="requested"){
    actions='<textarea data-rf-note="'+esc(r.id)+'" placeholder="Note (वैकल्पिक)"></textarea><div class="bm-seller-return-actions"><button class="btn" data-rf-received="'+esc(r.id)+'">✓ Product मिल गया</button><button class="btn danger" data-rf-reject-initial="'+esc(r.id)+'">Reject Request</button></div>';
   }else if(r.status==="return_received"){
    actions='<div class="notice good">Return Parcel की प्राप्ति दर्ज हो गई है। Product की जाँच करके निर्णय लें।</div><textarea data-rf-note="'+esc(r.id)+'" placeholder="जाँच / Reject का कारण (वैकल्पिक)"></textarea><div class="bm-seller-return-actions"><button class="btn" data-rf-approve="'+esc(r.id)+'">Approve Refund</button><button class="btn danger" data-rf-reject-final="'+esc(r.id)+'">Reject Return</button></div>';
   }else if(r.status==="seller_approved"){
    actions='<div class="notice good">Seller ने Return मंजूर कर दिया। यह request Admin के Refund queue में पहुँच गई है।</div>';
   }else if(r.status==="seller_rejected"){
    actions='<div class="notice bad">यह Return Request Reject की गई। '+esc(r.sellerNote||"")+'</div>';
   }else{
    actions='<div class="notice good">'+esc(stateLabel(r.status))+'</div>';
   }
   const photo=r.imageDataUrl?'<a href="'+esc(r.imageDataUrl)+'" target="_blank" rel="noopener"><img class="bm-seller-return-photo" src="'+esc(r.imageDataUrl)+'" alt="Customer return photo"></a>':'<small>Customer ने फोटो नहीं जोड़ी।</small>';
   return '<article class="bm-seller-return"><div class="bm-seller-return-head"><div><h3>'+esc(r.productName||"Product")+'</h3><small>Return #'+esc(r.id.slice(0,10))+' · Order #'+esc(r.orderId.slice(0,10))+'</small></div><span class="bm-return-status '+(r.status==="seller_approved"?"good":r.status==="seller_rejected"?"bad":"")+'">'+esc(stateLabel(r.status))+'</span></div><div class="bm-seller-return-meta"><div><span>Customer</span><b>'+esc(r.customerName||"Customer")+'</b></div><div><span>Quantity</span><b>'+Number(r.quantity||1)+'</b></div><div><span>Item Value</span><b>'+money(r.itemSubtotal)+'</b></div><div><span>Return Reason</span><b>'+esc(r.reason||"—")+'</b></div></div><p>'+esc(r.message||"कोई अतिरिक्त विवरण नहीं दिया गया।")+'</p>'+photo+actions+'</article>';
  }).join("");
  host.innerHTML=style+(cards?'<div class="bm-seller-return-grid">'+cards+'</div>':'<div class="empty">अभी आपके लिए कोई Return Order नहीं है।</div>');
 }
 async function load(){
  const host=$("sellerReturnsList");
  if(!host)return;
  host.innerHTML='<div class="empty">Return Orders लोड हो रहे हैं…</div>';
  try{
   const response=await window.bmTrustedCall("sellerReturns",{});
   requests=response.data?.requests||[];
   render();
  }catch(error){
   host.innerHTML='<div class="notice bad">Return Orders लोड नहीं हुए: '+esc(error.message||error)+'</div>';
  }
 }
 async function runAction(button,action,route){
  const id=button.dataset[action];
  const note=document.querySelector('[data-rf-note="'+CSS.escape(id)+'"]')?.value.trim()||"";
  if(action==="rfRejectInitial"&&!window.confirm("क्या Parcel वास्तव में Seller को नहीं मिला और आप Return Request reject करना चाहते हैं?"))return;
  if(action==="rfRejectFinal"&&!window.confirm("क्या Product की जाँच के बाद Return reject करना चाहते हैं?"))return;
  const previous=button.textContent;button.disabled=true;button.textContent="सेव हो रहा है…";
  try{
   const response=await window.bmTrustedCall(route,{requestId:id,action:action==="rfReceived"?"received":action==="rfRejectInitial"?"reject":action==="rfApprove"?"approve":"reject",note:note});
   toast(response.data?.status==="return_received"?"Product Seller के पास Received दर्ज हुआ।":response.data?.status==="seller_approved"?"Refund Admin को भेज दिया गया।":"Return decision सेव हो गया।");
   await load();
  }catch(error){toast("Update नहीं हुआ: "+(error.message||error));button.disabled=false;button.textContent=previous}
 }
 document.addEventListener("click",event=>{
  const b=event.target.closest("[data-rf-received],[data-rf-reject-initial],[data-rf-approve],[data-rf-reject-final]");
  if(!b)return;
  if(b.dataset.rfReceived)return runAction(b,"rfReceived","sellerConfirmReturn");
  if(b.dataset.rfRejectInitial)return runAction(b,"rfRejectInitial","sellerConfirmReturn");
  if(b.dataset.rfApprove)return runAction(b,"rfApprove","sellerDecideReturn");
  if(b.dataset.rfRejectFinal)return runAction(b,"rfRejectFinal","sellerDecideReturn");
 });
 $("sellerReturnsRefresh")?.addEventListener("click",load);
 $("nav")?.addEventListener("click",event=>{
  const b=event.target.closest('[data-tab="returns"]');
  if(b)load();
 });
})();
