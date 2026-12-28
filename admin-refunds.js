(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money=value=>"₹"+Number(value||0).toLocaleString("en-IN");
 let requests=[];
 function toast(message){
  const el=$("toast");
  if(el){el.textContent=message;el.style.display="block";clearTimeout(window._bmAdminRefundToast);window._bmAdminRefundToast=setTimeout(()=>el.style.display="none",3200)}
 }
 function copyText(value){
  if(navigator.clipboard&&window.isSecureContext)return navigator.clipboard.writeText(value);
  return new Promise((resolve,reject)=>{
   const input=document.createElement("textarea");input.value=value;input.style.position="fixed";input.style.opacity="0";document.body.appendChild(input);input.select();
   try{document.execCommand("copy")?resolve():reject(new Error("Copy नहीं हुआ"))}catch(e){reject(e)}finally{input.remove()}
  });
 }
 function render(){
  const queue=$("adminRefundQueue"),history=$("adminRefundHistory"),summary=$("adminRefundsSummary");
  if(!queue||!history||!summary)return;
  const pending=requests.filter(r=>r.status==="seller_approved"),done=requests.filter(r=>r.status==="refunded");
  summary.innerHTML='<div class="stat"><small>Refund Queue</small><strong>'+pending.length+'</strong><em>Seller-approved</em></div><div class="stat"><small>Completed</small><strong>'+done.length+'</strong><em>Manual payout recorded</em></div><div class="stat"><small>Pending Amount</small><strong>'+money(pending.reduce((n,r)=>n+Number(r.maxRefundAmount??r.itemSubtotal??0),0))+'</strong><em>Maximum item value</em></div><div class="stat"><small>Completed Amount</small><strong>'+money(done.reduce((n,r)=>n+Number(r.refundAmount||0),0))+'</strong><em>Refund ledger</em></div>';
  const style='<style>.bm-admin-refund-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:10px}.bm-admin-refund{background:#fff;border:1px solid #e4eaf2;border-radius:18px;padding:17px;box-shadow:0 10px 28px #092b620b;min-width:0}.bm-admin-refund-head{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}.bm-admin-refund h3{margin:0 0 5px;color:#092b62;font-size:16px}.bm-admin-refund small{color:#6e7e95}.bm-admin-refund .pill{white-space:nowrap}.bm-admin-refund-meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:14px 0}.bm-admin-refund-meta div{padding:10px;border-radius:11px;background:#f5f8fd;min-width:0}.bm-admin-refund-meta span{display:block;font-size:10px;color:#718096}.bm-admin-refund-meta b{display:block;margin-top:4px;overflow-wrap:anywhere;font-size:13px}.bm-admin-refund-upi{display:flex;gap:8px;align-items:center;padding:12px;border:1px solid #e8d59b;background:#fff9e8;border-radius:13px;margin:12px 0}.bm-admin-refund-upi strong{overflow-wrap:anywhere;color:#684d0a;flex:1}.bm-admin-refund-photo{display:block;max-width:100%;max-height:190px;object-fit:contain;margin:10px 0;border:1px solid #e5eaf2;border-radius:12px;background:#f7f9fc}.bm-admin-refund-inputs{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:12px}.bm-admin-refund-inputs label{display:grid;gap:5px;font-size:11px;font-weight:800;color:#596981}.bm-admin-refund-inputs input{min-width:0;width:100%;padding:11px;border:1px solid #dbe3ef;border-radius:10px}.bm-admin-refund-action{width:100%;margin-top:12px;border:0;border-radius:12px;padding:13px;background:linear-gradient(110deg,#082b63,#1769e8);color:#fff;font-weight:850}.bm-admin-refund-action:disabled{opacity:.5}.bm-admin-refund .notice{margin:10px 0;text-align:left}.bm-admin-refund-complete{border-radius:12px;background:#eaf8f0;color:#116743;padding:11px;margin-top:12px;font-size:12px;line-height:1.7}@media(max-width:780px){.bm-admin-refund-list{grid-template-columns:1fr}.bm-admin-refund{padding:14px}.bm-admin-refund-inputs{grid-template-columns:1fr}}</style>';
  queue.innerHTML=style+(pending.length?'<div class="bm-admin-refund-list">'+pending.map(r=>{
   const photo=r.imageDataUrl?'<a href="'+esc(r.imageDataUrl)+'" target="_blank" rel="noopener"><img class="bm-admin-refund-photo" src="'+esc(r.imageDataUrl)+'" alt="Customer return evidence"></a>':'<small>Customer ने फोटो नहीं जोड़ी।</small>';
   return '<article class="bm-admin-refund"><div class="bm-admin-refund-head"><div><h3>'+esc(r.productName||"Product")+'</h3><small>Order #'+esc(String(r.orderId||"").slice(0,12))+' · Return #'+esc(r.id.slice(0,10))+'</small></div><span class="pill warn">Refund Pending</span></div><div class="bm-admin-refund-meta"><div><span>Customer</span><b>'+esc(r.customerName||"Customer")+'</b></div><div><span>Seller ID</span><b>'+esc(r.sellerId||"—")+'</b></div><div><span>Quantity</span><b>'+Number(r.quantity||1)+'</b></div><div><span>Max Refund (after discount)</span><b>'+money(r.maxRefundAmount??r.itemSubtotal??0)+'</b></div><div><span>Return Reason</span><b>'+esc(r.reason||"—")+'</b></div><div><span>Seller Decision</span><b>Approved</b></div></div><p>'+esc(r.message||"Customer ने अतिरिक्त विवरण नहीं दिया।")+'</p>'+(r.sellerNote?'<div class="notice">Seller Note: '+esc(r.sellerNote)+'</div>':'')+photo+'<div class="bm-admin-refund-upi"><div style="font-size:18px">₹</div><strong>'+esc(r.upiId||"UPI ID missing")+'</strong><button type="button" class="btn secondary" data-rf-copy="'+esc(r.id)+'">Copy UPI</button></div><div class="bm-admin-refund-inputs"><label>Refund Amount (₹)<input type="number" min="0.01" max="'+Number(r.maxRefundAmount??r.itemSubtotal??0)+'" step="0.01" data-rf-amount="'+esc(r.id)+'" value="'+Number(r.maxRefundAmount??r.itemSubtotal??0)+'"></label><label>UPI / Bank Transaction ID<input type="text" maxlength="120" data-rf-txn="'+esc(r.id)+'" placeholder="Refund UTR / Reference"></label></div><button type="button" class="bm-admin-refund-action" data-rf-complete="'+esc(r.id)+'">मैंने भुगतान किया — Refund पूरा करें ✓</button><small>इस बटन से पैसा नहीं भेजा जाता। वास्तविक भुगतान UPI / Bank ऐप से करने के बाद ही इसे दबाएँ।</small></article>';
  }).join("")+'</div>':'<div class="empty">अभी कोई Seller-approved Refund Pending नहीं है।</div>');
  history.innerHTML=done.length?'<div class="bm-admin-refund-list">'+done.map(r=>'<article class="bm-admin-refund"><div class="bm-admin-refund-head"><div><h3>'+esc(r.productName||"Product")+'</h3><small>Order #'+esc(String(r.orderId||"").slice(0,12))+'</small></div><span class="pill good">Refund Completed</span></div><div class="bm-admin-refund-meta"><div><span>Customer</span><b>'+esc(r.customerName||"Customer")+'</b></div><div><span>UPI ID</span><b>'+esc(r.upiId||"—")+'</b></div><div><span>Refund Amount</span><b>'+money(r.refundAmount)+'</b></div><div><span>Transaction Reference</span><b>'+esc(r.refundTransactionId||"—")+'</b></div></div><div class="bm-admin-refund-complete">✓ Admin ने Refund Completed दर्ज किया।<br>Completed: '+esc(r.refundCompletedAt?new Date(r.refundCompletedAt).toLocaleString("en-IN"):"—")+'</div></article>').join("")+'</div>':'<div class="empty">अभी कोई Refund पूरा नहीं हुआ है।</div>';
 }
 async function load(){
  const queue=$("adminRefundQueue");
  if(!queue)return;
  queue.innerHTML='<div class="empty">Refund Queue जाँची जा रही है…</div>';
  try{
   const response=await window.bmTrustedCall("adminRefunds",{});
   requests=response.data?.requests||[];
   render();
  }catch(error){queue.innerHTML='<div class="notice bad">Refund Queue लोड नहीं हुई: '+esc(error.message||error)+'</div>'}
 }
 document.addEventListener("click",async event=>{
  const copy=event.target.closest("[data-rf-copy]");
  if(copy){
   const id=copy.dataset.rfCopy,request=requests.find(r=>r.id===id);if(!request?.upiId)return toast("UPI ID उपलब्ध नहीं है।");
   try{await copyText(request.upiId);toast("Customer UPI ID कॉपी हो गई।")}catch(e){toast("UPI ID कॉपी नहीं हुई।")}
   return;
  }
  const button=event.target.closest("[data-rf-complete]");
  if(!button)return;
  const id=button.dataset.rfComplete;
  const amountInput=document.querySelector('[data-rf-amount="'+CSS.escape(id)+'"]');
  const transactionInput=document.querySelector('[data-rf-txn="'+CSS.escape(id)+'"]');
  const amount=Number(amountInput?.value),transactionRef=(transactionInput?.value||"").trim();
  const request=requests.find(r=>r.id===id);
  if(!request)return toast("Refund request refresh करके दोबारा खोलें।");
  if(!Number.isFinite(amount)||amount<=0||amount>Number(request.maxRefundAmount??request.itemSubtotal??0))return toast("Refund Amount सही भरें।");
  if(!transactionRef)return toast("पैसा भेजने के बाद UPI / Bank Transaction ID भरें।");
  if(!window.confirm("क्या आपने अपने UPI / Bank ऐप से "+money(amount)+" इस UPI ID पर वास्तव में भेज दिए हैं?\n\nUPI ID: "+request.upiId+"\nOrder: "+request.orderId+"\nTransaction: "+transactionRef+"\n\nसिर्फ सफल भुगतान के बाद OK दबाएँ।"))return;
  button.disabled=true;button.textContent="Refund record सेव हो रहा है…";
  try{
   await window.bmTrustedCall("adminRefundComplete",{requestId:id,amount:amount,transactionRef:transactionRef});
   toast("Refund Completed दर्ज हो गया। Customer को status दिखेगा।");
   await load();
  }catch(error){toast("Refund complete नहीं हुआ: "+(error.message||error));button.disabled=false;button.textContent="मैंने भुगतान किया — Refund पूरा करें ✓"}
 });
 $("adminRefundsRefresh")?.addEventListener("click",load);
 $("nav")?.addEventListener("click",event=>{
  const b=event.target.closest('[data-tab="refunds"]');
  if(b)load();
 });
})();
