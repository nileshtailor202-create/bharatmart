(function(){
 "use strict";
 const key="bm_theme";
 function apply(theme){
  document.body.classList.toggle("bm-dark-theme",theme==="dark");
  const b=document.getElementById("bmDashTheme");
  if(b){b.textContent=theme==="dark"?"☀️ Light":"🌙 Dark";b.setAttribute("aria-label",theme==="dark"?"Light mode":"Dark mode")}
  const meta=document.querySelector('meta[name="theme-color"]');if(meta)meta.content=theme==="dark"?"#17243a":"#2874f0";
 }
 let theme="light";try{theme=localStorage.getItem(key)||"light"}catch(_){}
 apply(theme);
 const actions=document.querySelector(".top-actions");
 if(actions&&!document.getElementById("bmDashTheme")){
  const b=document.createElement("button");b.type="button";b.id="bmDashTheme";b.className="bm-dash-theme";
  b.addEventListener("click",()=>{theme=theme==="dark"?"light":"dark";try{localStorage.setItem(key,theme)}catch(_){}apply(theme)});
  actions.insertBefore(b,actions.firstChild);apply(theme);
 }
})();