/* Admin-only delivery partner approval and dispatch controls. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let agents=[],orders=[];
function isAdminUser(user){return !!user&&(user.uid==="75DjndtGTyTvmX2zwMoHxVoHyn42"||String(user.email||"").trim().toLowerCase()==="nileshtailor202@gmail.com")}
function addUI(){
 const section=$("dispatch");if(!section||$("bmDeliveryAdminPanel"))return;
 const panel=document.createElement("div");panel.className="panel";panel.id="bmDeliveryAdminPanel";panel.innerHTML=
 '<h3>Delivery Partner & Dispatch Management</h3><p class="muted">Delivery partners के आवेदन approve करें और orders assign करें। Partner को assigned order ही दिखाई देगा।</p>'+
 '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin:10px 0"><strong>Partner Applications</strong><button class="btn secondary" id="bmRefreshDelivery">Refresh</button><a href="./delivery-dashboard.html" target="_blank" rel="noopener">Delivery Partner Portal ↗</a></div>'+
 '<div class="table-wrap"><table><thead><tr><th>Name</th><th>Email</th><th>Phone / City</th><th>Vehicle</th><th>Status</th><th>Action</th></tr></thead><tbody id="bmAgentRows"><tr><td colspan="6">लोड हो रहा है…</td></tr></tbody></table></div>'+
 '<h3 style="margin-top:20px">Order Assignment</h3><div id="bmAssignmentRows">ऑर्डर लोड हो रहे हैं…</div>';
 section.appendChild(panel);
 $("bmRefreshDelivery").onclick=load;
}
function pill(v){return '<span class="pill '+(v==="approved"?"good":v==="rejected"?"bad":"warn")+'">'+esc(v||"pending")+'</span>'}
function renderAgents(){
 const el=$("bmAgentRows");if(!el)return;
 el.innerHTML=agents.map(a=>'<tr><td><b>'+esc(a.name||"Partner")+'</b><br><small>#'+esc(a.id.slice(0,9))+'</small></td><td>'+esc(a.email||"—")+'</td><td>'+esc(a.phone||"—")+' / '+esc(a.city||"—")+'</td><td>'+esc(a.vehicleType||"—")+'</td><td>'+pill(a.status)+'</td><td>'+(a.status!=="approved"?'<button class="btn" data-bm-agent-approve="'+esc(a.id)+'">Approve</button>':'')+(a.status!=="rejected"?'<button class="btn secondary" data-bm-agent-reject="'+esc(a.id)+'">Reject</button>':'')+'</td></tr>').join("")||'<tr><td colspan="6">अभी कोई partner application नहीं है।</td></tr>';
}
function renderAssignments(){
 const el=$("bmAssignmentRows");if(!el)return;
 const choices=agents.filter(a=>a.status==="approved");
 const pending=orders.filter(o=>o.status!=="रद्द"&&o.status!=="डिलीवर");
 el.innerHTML=pending.map(o=>{
  const paymentReady=o.paymentMethod==="COD"||o.paymentStatus==="Verified";
  const paymentLabel=o.paymentMethod==="COD"?"COD · Due":(o.paymentStatus||"Payment status missing");
  return '<article style="border:1px solid #e5ebf3;border-radius:10px;padding:12px;margin:9px 0"><div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap"><strong>Order #'+esc(o.id.slice(0,9).toUpperCase())+' · ₹'+Number(o.total||0).toLocaleString("en-IN")+'</strong><span>'+esc(o.status||"नया")+'</span></div><small style="display:block;color:#68778d;margin:5px 0">'+esc(o.customerName||"Customer")+' · '+esc(o.phone||"")+' · '+esc(o.pincode||"")+'</small><div style="font-size:12px;margin:7px 0;color:'+(paymentReady?"#18734a":"#a15b00")+'">Payment: '+esc(paymentLabel)+(paymentReady?"":" · Payment verify होने तक dispatch बंद")+'</div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><select data-bm-order-agent="'+esc(o.id)+'" '+(!paymentReady?"disabled":"")+' style="min-width:220px;padding:9px;border:1px solid #d9e1ed;border-radius:8px"><option value="">Unassigned</option>'+choices.map(a=>'<option value="'+esc(a.id)+'" '+(o.deliveryAgentId===a.id?"selected":"")+'>'+esc(a.name||a.email||a.id.slice(0,8))+' · '+esc(a.city||"")+'</option>').join("")+'</select><button class="btn secondary" data-bm-assign-order="'+esc(o.id)+'" '+(!paymentReady?"disabled":"")+'>'+(!paymentReady?"Payment Pending":"Assign Partner")+'</button><small style="color:#68778d">'+(o.deliveryAgentId?"Assigned: "+esc(o.deliveryAgentName||o.deliveryAgentId):"Not assigned")+'</small></div></article>';
 }).join("")||'<div class="empty">अभी assign करने के लिए कोई open order नहीं है।</div>';
 if(!choices.length)el.insertAdjacentHTML("afterbegin",'<div class="notice">पहले कम से कम एक Delivery Partner application approve करें।</div>');
}
async function load(){
 if(typeof auth==="undefined"||typeof db==="undefined"||!isAdminUser(auth.currentUser))return;
 addUI();
 try{
  const [a,o]=await Promise.all([db.collection("deliveryAgents").get(),db.collection("orders").orderBy("createdAt","desc").limit(300).get()]);
  agents=a.docs.map(d=>({id:d.id,...d.data()}));orders=o.docs.map(d=>({id:d.id,...d.data()}));
  renderAgents();renderAssignments();
 }catch(e){const el=$("bmAssignmentRows");if(el)el.textContent="Delivery data नहीं खुला: "+e.message}
}
document.addEventListener("click",async e=>{
 const approve=e.target.closest("[data-bm-agent-approve]"),reject=e.target.closest("[data-bm-agent-reject]"),assign=e.target.closest("[data-bm-assign-order]");
 if(!approve&&!reject&&!assign)return;
 if(!isAdminUser(auth.currentUser))return alert("Admin अनुमति जरूरी है।");
 try{
  if(approve)await db.collection("deliveryAgents").doc(approve.dataset.bmAgentApprove).update({status:"approved",reviewedAt:firebase.firestore.FieldValue.serverTimestamp(),reviewedBy:auth.currentUser.uid});
  if(reject)await db.collection("deliveryAgents").doc(reject.dataset.bmAgentReject).update({status:"rejected",reviewedAt:firebase.firestore.FieldValue.serverTimestamp(),reviewedBy:auth.currentUser.uid});
  if(assign){const id=assign.dataset.bmAssignOrder,select=document.querySelector('[data-bm-order-agent="'+id+'"]');if(!select||select.disabled)return;const fresh=await db.collection("orders").doc(id).get();if(!fresh.exists)throw new Error("Order नहीं मिला।");const order=fresh.data();if(order.paymentMethod!=="COD"&&order.paymentStatus!=="Verified"){alert("UPI/QR payment verify होने तक delivery assign नहीं हो सकती।");await load();return}const agent=agents.find(a=>a.id===select.value);if(!agent){if(!confirm("इस order से delivery partner हटाना है?"))return;await db.collection("orders").doc(id).update({deliveryAgentId:firebase.firestore.FieldValue.delete(),deliveryAgentName:firebase.firestore.FieldValue.delete(),deliveryAssignedAt:firebase.firestore.FieldValue.delete()})}else{if(!confirm("यह order "+(agent.name||agent.email||"Delivery Partner")+" को assign करना है?"))return;await db.collection("orders").doc(id).update({deliveryAgentId:agent.id,deliveryAgentName:agent.name||agent.email||"Delivery Partner",deliveryAssignedAt:firebase.firestore.FieldValue.serverTimestamp(),status:order.status==="नया"?"प्रोसेसिंग":order.status})}}
  await load();
 }catch(err){alert("बदलाव सेव नहीं हुआ: "+err.message)}
});
if(typeof auth!=="undefined"&&auth.onAuthStateChanged)auth.onAuthStateChanged(user=>{if(isAdminUser(user))load()});
})();
