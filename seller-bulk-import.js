/* Seller CSV bulk listing importer; uses existing seller approval and Firestore rules. */
(function(){
"use strict";
const $=id=>document.getElementById(id);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function parseCSV(text){
 const rows=[];let row=[],cell="",quoted=false;
 for(let i=0;i<text.length;i++){const ch=text[i],next=text[i+1];
  if(ch==='"'&&quoted&&next==='"'){cell+='"';i++}
  else if(ch==='"')quoted=!quoted;
  else if(ch===","&&!quoted){row.push(cell.trim());cell=""}
  else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&next==="\n")i++;row.push(cell.trim());if(row.some(x=>x!==""))rows.push(row);row=[];cell=""}
  else cell+=ch;
 }
 row.push(cell.trim());if(row.some(x=>x!==""))rows.push(row);return rows;
}
function makePanel(){
 const nav=$("nav"),main=document.querySelector("main");if(!nav||!main||$("bulk"))return;
 const addButton=document.createElement("button");addButton.dataset.tab="bulk";addButton.innerHTML="⇧ Bulk Upload<small>CSV catalog import</small>";nav.appendChild(addButton);
 const section=document.createElement("section");section.id="bulk";section.className="page";section.innerHTML=
 '<div class="pagehead"><div><h1>Bulk Product Upload</h1><p>CSV फाइल से कई products को एक साथ approval के लिए भेजें।</p></div></div>'+
 '<div class="panel"><h3>CSV File चुनें</h3><p class="muted">Header: name,category,price,mrp,stock,emoji,imageUrl,description. Price और Name जरूरी हैं। सभी imported products Admin approval के बाद Live होंगे।</p>'+
 '<input id="bulkCsvFile" type="file" accept=".csv,text/csv" style="padding:10px;border:1px solid #d9e1ed;border-radius:8px;width:100%">'+
 '<div class="actions" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn secondary" id="bulkTemplate" type="button">CSV Template डाउनलोड</button><button class="btn" id="bulkImport" type="button">Import Products</button></div>'+
 '<div id="bulkPreview" class="notice" style="margin-top:12px">अभी कोई फाइल नहीं चुनी गई।</div><div id="bulkResult" class="muted" style="margin-top:10px"></div></div>';
 main.appendChild(section);
 nav.addEventListener("click",e=>{const b=e.target.closest('[data-tab="bulk"]');if(b)window.tab("bulk")});
 $("bulkTemplate").onclick=()=>{const csv='name,category,price,mrp,stock,emoji,imageUrl,description\nWireless Headphones,Electronics,999,1499,25,🎧,https://example.com/headphones.jpg,Wireless Bluetooth headphones';const blob=new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"});const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download="bharatmart-products-template.csv";a.click();URL.revokeObjectURL(url)};
 $("bulkImport").onclick=importFile;
}
async function importFile(){
 const file=$("bulkCsvFile")?.files?.[0];if(!file)return alert("पहले CSV file चुनें।");
 if(typeof user==="undefined"||!user||typeof seller==="undefined"||seller?.status!=="approved")return alert("पहले approved Seller account से login करें।");
 const result=$("bulkResult");result.textContent="CSV जाँची जा रही है…";
 try{
  const rows=parseCSV(await file.text());if(rows.length<2)throw new Error("CSV में कम से कम एक product row होनी चाहिए।");
  const headers=rows[0].map(x=>x.toLowerCase());const required=["name","category","price","mrp","stock"];
  for(const h of required)if(!headers.includes(h))throw new Error("CSV में '"+h+"' column जरूरी है।");
  const get=(r,k)=>r[headers.indexOf(k)]||"";
  const data=rows.slice(1).map((r,i)=>{
   const name=get(r,"name"),price=Number(get(r,"price")),mrp=Number(get(r,"mrp"))||price,stock=Number(get(r,"stock"))||0;
   if(!name)throw new Error("Row "+(i+2)+": Product name खाली है।");
   if(!Number.isFinite(price)||price<=0||!Number.isFinite(mrp)||mrp<price)throw new Error("Row "+(i+2)+": Price / MRP सही नहीं है।");
   if(!Number.isFinite(stock)||stock<0)throw new Error("Row "+(i+2)+": Stock सही नहीं है।");
   let imageUrl="";try{const u=new URL(get(r,"imageUrl"));if(u.protocol==="https:")imageUrl=u.href}catch(_){}
   return {sellerId:user.uid,name:name.slice(0,100),category:get(r,"category").slice(0,80)||"अन्य",price,mrp,oldPrice:mrp,stock,emoji:get(r,"emoji").slice(0,8)||"📦",imageUrl,description:get(r,"description").slice(0,1200),status:"pending",createdAt:firebase.firestore.FieldValue.serverTimestamp()};
  });
  if(data.length>450)throw new Error("एक बार में अधिकतम 450 Products import करें। बड़ी CSV को हिस्सों में बाँटें।");
  const batch=db.batch();data.forEach(p=>batch.set(db.collection("products").doc(),p));await batch.commit();
  result.textContent=data.length+" products सफलतापूर्वक approval के लिए भेजे गए।";
  $("bulkPreview").textContent="Import पूरा हुआ · "+file.name;
  $("bulkCsvFile").value="";
  if(typeof loadData==="function")await loadData();
 }catch(err){result.textContent="Import विफल: "+err.message}
}
function init(){
 if(!$("nav")||!document.querySelector("main"))return;
 makePanel();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
