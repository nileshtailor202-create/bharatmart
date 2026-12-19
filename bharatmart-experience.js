/* BharatMart experience layer: theme, PWA install, splash and support requests. */
(function(){
 "use strict";
 const $=id=>document.getElementById(id);
 const THEME_KEY="bm_theme";
 function currentTheme(){try{return localStorage.getItem(THEME_KEY)||"light"}catch(_){return "light"}}
 function applyTheme(theme){
  document.body.classList.toggle("bm-dark-theme",theme==="dark");
  const b=$("bmThemeToggle");if(b){b.textContent=theme==="dark"?"☀️":"🌙";b.title=theme==="dark"?"Light Mode":"Dark Mode";b.setAttribute("aria-label",theme==="dark"?"Light Mode":"Dark Mode")}
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==="dark"?"#17243a":"#2874f0";
 }
 let theme=currentTheme();applyTheme(theme);
 $("bmThemeToggle")?.addEventListener("click",()=>{theme=theme==="dark"?"light":"dark";try{localStorage.setItem(THEME_KEY,theme)}catch(_){}applyTheme(theme)});
 function addSplash(){
  if(document.getElementById("bmSplash"))return;
  let seen=false;try{seen=sessionStorage.getItem("bm_splash_seen")==="1"}catch(_){}
  if(seen)return;
  const layer=document.createElement("div");layer.id="bmSplash";layer.className="bm-splash";
  layer.innerHTML='<div class="bm-splash-inner"><img src="assets/bharatmart-logo.svg?v=3" alt="BharatMart"><strong>Shop Smart, Live Better</strong><small>आपकी अपनी शॉपिंग ऐप</small></div>';
  document.body.appendChild(layer);
  try{sessionStorage.setItem("bm_splash_seen","1")}catch(_){}
  window.setTimeout(()=>layer.classList.add("hide"),900);
  window.setTimeout(()=>layer.remove(),1300);
 }
 addSplash();
 let deferredPrompt=null;
 window.addEventListener("beforeinstallprompt",event=>{
  event.preventDefault();deferredPrompt=event;
  const b=$("bmInstallApp");if(b){b.hidden=false;b.classList.add("bm-install-ready");b.textContent="⬇ Install"}
 });
 $("bmInstallApp")?.addEventListener("click",async()=>{
  if(!deferredPrompt){if(window.matchMedia&&window.matchMedia("(display-mode: standalone)").matches)return window.toast?.("BharatMart पहले से इंस्टॉल है।");return window.toast?.("Chrome मेन्यू खोलें और 'Install app' या 'Add to Home screen' चुनें।")}
  const promptEvent=deferredPrompt;deferredPrompt=null;
  try{await promptEvent.prompt();const choice=await promptEvent.userChoice;if(choice?.outcome==="accepted")window.toast?.("BharatMart इंस्टॉल शुरू हुआ।");}
  catch(_){window.toast?.("इंस्टॉल विकल्प अभी उपलब्ध नहीं है।")}
 });
 window.addEventListener("appinstalled",()=>{deferredPrompt=null;window.toast?.("BharatMart इंस्टॉल हो गया।")});

 async function submitSupport(form){
  const user=typeof currentUser!=="undefined"?currentUser:null;
  const result=$("bmSupportResult"),button=form.querySelector('button[type="submit"]');
  if(!user){result.textContent="अनुरोध भेजने के लिए पहले लॉगिन करें।";result.classList.add("error");if(typeof showAuth==="function")showAuth("Support अनुरोध के लिए लॉगिन करें",()=>showView("helpView"));return}
  if(typeof db==="undefined"||!db||typeof firebase==="undefined"){result.textContent="सेवा अभी उपलब्ध नहीं है।";result.classList.add("error");return}
  button.disabled=true;result.classList.remove("error");result.textContent="अनुरोध भेजा जा रहा है…";
  try{
   const doc=await db.collection("supportTickets").add({
    userId:user.uid,name:user.displayName||"Customer",email:user.email||"",
    topic:$("bmSupportTopic").value,orderId:$("bmSupportOrder").value.trim(),
    message:$("bmSupportMessage").value.trim(),status:"open",
    createdAt:firebase.firestore.FieldValue.serverTimestamp()
   });
   form.reset();result.textContent="अनुरोध भेज दिया गया। Ticket ID: "+doc.id.slice(0,10).toUpperCase();
  }catch(err){result.textContent="अनुरोध नहीं भेजा जा सका: "+(err.message||"Permission error");result.classList.add("error")}
  finally{button.disabled=false}
 }
 async function submitReturn(form){
  const user=typeof currentUser!=="undefined"?currentUser:null;
  const result=$("bmReturnResult"),button=form.querySelector('button[type="submit"]');
  if(!user){result.textContent="रिटर्न अनुरोध के लिए पहले लॉगिन करें।";result.classList.add("error");if(typeof showAuth==="function")showAuth("Return अनुरोध के लिए लॉगिन करें",()=>showView("returnsView"));return}
  if(typeof db==="undefined"||!db||typeof firebase==="undefined"){result.textContent="सेवा अभी उपलब्ध नहीं है।";result.classList.add("error");return}
  button.disabled=true;result.classList.remove("error");result.textContent="ऑर्डर की पात्रता जाँची जा रही है…";
  try{
   const orderId=$("bmReturnOrderId").value.trim();
   const order=await db.collection("orders").doc(orderId).get();
   if(!order.exists||order.data().userId!==user.uid){throw new Error("यह Order ID आपके अकाउंट से नहीं मिला।")}
   if(order.data().status!=="डिलीवर"){throw new Error("रिटर्न अनुरोध केवल डिलीवर ऑर्डर के लिए भेज सकते हैं।")}
   const doc=await db.collection("returnRequests").add({
    userId:user.uid,name:user.displayName||"Customer",email:user.email||"",
    orderId,reason:$("bmReturnReason").value,message:$("bmReturnMessage").value.trim(),
    status:"pending",createdAt:firebase.firestore.FieldValue.serverTimestamp()
   });
   form.reset();result.textContent="रिटर्न अनुरोध भेज दिया गया। Request ID: "+doc.id.slice(0,10).toUpperCase();
  }catch(err){result.textContent="अनुरोध नहीं भेजा जा सका: "+(err.message||"Permission error");result.classList.add("error")}
  finally{button.disabled=false}
 }
 document.addEventListener("submit",event=>{
  if(event.target?.id==="bmSupportForm"){event.preventDefault();submitSupport(event.target)}
  if(event.target?.id==="bmReturnForm"){event.preventDefault();submitReturn(event.target)}
 });
})();