/* Shared mobile navigation and responsive table labels for BharatMart dashboards. */
(function(){
 "use strict";
 const sidebar=document.querySelector(".sidebar");
 const nav=document.getElementById("nav");
 const mobileNav=document.getElementById("bmMobileNav");
 function closeMenu(){
  if(sidebar)sidebar.classList.remove("bm-menu-open");
  const more=mobileNav?.querySelector("[data-more-toggle]");
  if(more)more.setAttribute("aria-expanded","false");
 }
 mobileNav?.addEventListener("click",function(e){
  const button=e.target.closest("button");
  if(!button)return;
  if(button.hasAttribute("data-more-toggle")){
   const opening=!sidebar?.classList.contains("bm-menu-open");
   sidebar?.classList.toggle("bm-menu-open",opening);
   button.setAttribute("aria-expanded",String(opening));
   return;
  }
  const id=button.dataset.tab;
  if(!id)return;
  const menuButton=[...(nav?.querySelectorAll("[data-tab]")||[])].find(x=>x.dataset.tab===id);
  if(menuButton)menuButton.click();
  closeMenu();
 });
 nav?.addEventListener("click",function(e){
  if(e.target.closest("[data-tab]"))closeMenu();
 });
 document.addEventListener("click",function(e){
  if(!sidebar?.classList.contains("bm-menu-open"))return;
  if(sidebar.contains(e.target)||mobileNav?.contains(e.target))return;
  closeMenu();
 });
 function addLabels(table){
  const labels=[...(table.querySelectorAll("thead th")||[])].map(x=>x.textContent.trim());
  if(!labels.length)return;
  table.querySelectorAll("tbody tr").forEach(row=>{
   [...row.children].forEach((cell,index)=>{
    if(cell.tagName!=="TD"||cell.hasAttribute("colspan"))return;
    if(labels[index])cell.dataset.label=labels[index];
   });
  });
 }
 document.querySelectorAll(".table-wrap table").forEach(table=>{
  addLabels(table);
  const body=table.querySelector("tbody");
  if(body&&window.MutationObserver){
   new MutationObserver(()=>addLabels(table)).observe(body,{childList:true,subtree:true});
  }
 });
})();