/* BharatMart marketplace upgrades: voice search, filters and feature pages.
   This layer reuses the existing storefront state and Firebase-backed catalog. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  const style = document.createElement("style");
  style.textContent = `
    .bm-extra-tools{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
    .bm-tool-btn{border:1px solid #dce5f2;background:#fff;color:#175fc9;border-radius:9px;padding:9px 12px;font-weight:750;font-size:12px}
    .bm-tool-btn:active{transform:scale(.97)}
    .bm-feature-tiles{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .bm-feature-tile{border:1px solid #e5ebf4;background:#fff;border-radius:13px;padding:14px;text-align:left;color:#19283e;min-height:88px}
    .bm-feature-tile span{font-size:23px;display:block;margin-bottom:6px}
    .bm-feature-tile strong{display:block;font-size:13px}
    .bm-feature-tile small{display:block;color:#65748b;margin-top:3px;font-size:11px}
    .bm-filterbar{display:flex;gap:8px;align-items:end;flex-wrap:wrap;background:#fff;border:1px solid #e8edf5;padding:10px;border-radius:12px;margin:10px 0}
    .bm-filterbar label{font-size:11px;color:#58677b;display:grid;gap:4px}
    .bm-filterbar input{width:105px;max-width:36vw;border:1px solid #dce4ef;border-radius:7px;padding:8px}
    .bm-search-mic{border:0;background:#fff;color:#1769e8;border-radius:8px;padding:0 12px;font-weight:800}
    .bm-collection-hero{background:linear-gradient(115deg,#092b62,#2874f0);color:white;border-radius:14px;padding:18px;margin:8px 0 14px}
    .bm-collection-hero h2{margin:0 0 5px;font-size:20px}.bm-collection-hero p{margin:0;font-size:12px;opacity:.9}
    @media(max-width:520px){.bm-feature-tiles{grid-template-columns:1fr 1fr}}
  `;
  document.head.appendChild(style);

  function ensurePage(id, title, subtitle, contentId) {
    if ($(id)) return $(id);
    const main = document.querySelector("main");
    if (!main) return null;
    const section = document.createElement("section");
    section.className = "view";
    section.id = id;
    section.innerHTML = '<div class="bm-subhead"><button class="bm-back" data-bm-back>‹</button><div><small>BHARATMART</small><h2>' + title + '</h2></div></div>' +
      '<div class="bm-collection-hero"><h2>' + title + '</h2><p>' + subtitle + '</p></div><div id="' + contentId + '"></div>';
    main.appendChild(section);
    section.querySelector("[data-bm-back]").addEventListener("click", () => window.showView("profileView"));
    return section;
  }

  function getProducts() {
    return typeof products !== "undefined" && Array.isArray(products) ? products : [];
  }
  function addFeatureHub() {
    const profile = $("profileView");
    if (profile && !$("bmFeatureHubLink")) {
      const section = document.createElement("section");
      section.className = "bm-account-section";
      section.innerHTML = '<h3>More Shopping Features</h3><div class="bm-extra-tools"><button class="bm-tool-btn" id="bmFeatureHubLink">सभी सुविधाएँ देखें →</button></div>';
      const more = [...profile.querySelectorAll(".bm-account-section")].pop();
      (more || profile).after(section);
      $("bmFeatureHubLink").addEventListener("click", () => window.showView("bmFeaturesView"));
    }
    const hub = ensurePage("bmFeaturesView", "सभी सुविधाएँ", "खरीदारी, अकाउंट और सहायता के सभी shortcuts एक जगह।", "bmFeaturesContent");
    if (hub && !$("bmFeaturesContent").dataset.ready) {
      const tiles = [
        ["♡","Wishlist","Saved products","wishlistView"],
        ["🏷️","Best Deals","Discounted products","dealsView"],
        ["🔥","Trending","Popular catalog","trendingView"],
        ["🆕","New Arrivals","Latest catalog items","newArrivalsView"],
        ["🎉","Festival Store","Seasonal shopping collection","festivalView"],
        ["📦","My Orders","Order history and tracking","ordersView"],
        ["📍","Saved Addresses","Manage delivery addresses","addressesView"],
        ["🎟️","Coupons & Offers","Available offers","couponsView"],
        ["🎧","Help Centre","FAQs and order help","helpView"],
        ["↩️","Returns & Refunds","Return policy and support","returnsView"],
        ["🏪","Seller Zone","Start selling on BharatMart","sellerView"],
        ["🛡️","Admin Panel","Marketplace controls","adminView"],
        ["🪙","Wallet & Rewards","Wallet and reward information","walletView"],
        ["🚚","Delivery Partner","Delivery agent login and assigned orders","deliveryPortal"],
      ];
      $("bmFeaturesContent").innerHTML = '<div class="bm-feature-tiles">' + tiles.map(([icon,title,desc,target]) =>
        target === "deliveryPortal"
          ? '<a class="bm-feature-tile" href="./delivery-dashboard.html"><span>' + icon + '</span><strong>' + title + '</strong><small>' + desc + '</small></a>'
          : '<button class="bm-feature-tile" type="button" data-bm-go="' + target + '"><span>' + icon + '</span><strong>' + title + '</strong><small>' + desc + '</small></button>'
      ).join("") + '</div>';
      $("bmFeaturesContent").dataset.ready = "1";
    }
  }

  function renderCollection(viewId, title, subtitle, selector) {
    const section = ensurePage(viewId, title, subtitle, viewId + "Content");
    if (!section) return;
    let list = getProducts().filter((p) => p.status === "approved" || p.demo);
    list = selector(list);
    const target = $(viewId + "Content");
    if (!list.length) target.innerHTML = '<div class="empty">इस सेक्शन में अभी कोई प्रोडक्ट उपलब्ध नहीं है।</div>';
    else target.innerHTML = '<div class="grid">' + list.slice(0, 40).map((p) => window.card(p)).join("") + '</div>';
  }

  const originalShowView = window.showView;
  if (typeof originalShowView === "function") {
    window.showView = function (id) {
      if (id === "bmFeaturesView") addFeatureHub();
      if (id === "trendingView") renderCollection(id, "Trending Products", "लोकप्रिय और ट्रेंडिंग प्रोडक्ट देखें।", (a) => a.slice().reverse());
      if (id === "newArrivalsView") renderCollection(id, "New Arrivals", "हाल में जोड़े गए उपलब्ध प्रोडक्ट।", (a) => a.slice().reverse());
      if (id === "festivalView") renderCollection(id, "Festival Store", "त्योहारों और खास मौकों की खरीदारी।", (a) => a.filter((p) => Number(p.oldPrice || p.price) > Number(p.price)));
      const result = originalShowView(id);
      return result;
    };
  }

  document.addEventListener("click", (event) => {
    const go = event.target.closest("[data-bm-go]");
    if (go) { window.showView(go.dataset.bmGo); return; }
  }, true);

  function installFilters() {
    const categoryView = $("categoryDetailView");
    if (!categoryView || $("bmPriceFilters")) return;
    const bar = document.createElement("div");
    bar.className = "bm-filterbar";
    bar.id = "bmPriceFilters";
    bar.innerHTML = '<label>न्यूनतम कीमत ₹<input type="number" min="0" id="bmMinPrice" placeholder="0"></label><label>अधिकतम कीमत ₹<input type="number" min="0" id="bmMaxPrice" placeholder="अधिकतम"></label><button class="btn blue" type="button" id="bmApplyFilters">Filter लागू करें</button><button class="bm-tool-btn" type="button" id="bmClearFilters">Reset</button>';
    const products = $("categoryPageProducts");
    products?.before(bar);
    function apply() {
      const min = Number($("bmMinPrice").value || 0);
      const max = Number($("bmMaxPrice").value || 0);
      if (max && max < min) return window.toast("अधिकतम कीमत, न्यूनतम कीमत से कम नहीं हो सकती।");
      // Read the live product data, not the DOM container named "products".
      // The previous code treated that element as an array, so every lookup
      // returned undefined and a minimum-price filter hid all product cards.
      const current = typeof getProducts === "function" ? getProducts() : [];
      products?.querySelectorAll(".card[data-detail]").forEach((node) => {
        const p = current.find((x) => x.id === node.dataset.detail);
        const price = Number(p?.price || 0);
        node.style.display = price >= min && (!max || price <= max) ? "" : "none";
      });
    }
    $("bmApplyFilters").addEventListener("click", apply);
    $("bmClearFilters").addEventListener("click", () => { $("bmMinPrice").value = ""; $("bmMaxPrice").value = ""; apply(); });
  }

  function installVoiceSearch() {
    const form = $("searchForm");
    const input = $("searchInput");
    if (!form || !input || $("bmVoiceSearch")) return;
    const mic = document.createElement("button");
    mic.type = "button"; mic.id = "bmVoiceSearch"; mic.className = "bm-search-mic"; mic.textContent = "🎙️";
    mic.title = "बोलकर खोजें";
    form.appendChild(mic);
    mic.addEventListener("click", () => {
      const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!Speech) return window.toast("इस ब्राउज़र में Voice Search उपलब्ध नहीं है। Chrome में प्रयास करें।");
      const recognition = new Speech();
      recognition.lang = "hi-IN";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      mic.textContent = "🔴 सुन रहा है…";
      recognition.onresult = (event) => {
        input.value = event.results[0][0].transcript;
        form.requestSubmit();
      };
      recognition.onerror = () => window.toast("आवाज़ समझ नहीं आई। दोबारा प्रयास करें।");
      recognition.onend = () => { mic.textContent = "🎙️"; };
      try { recognition.start(); } catch (_) { mic.textContent = "🎙️"; window.toast("Voice Search शुरू नहीं हो सकी।"); }
    });
  }

  function wire() {
    addFeatureHub();
    installFilters();
    installVoiceSearch();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
  const observer = new MutationObserver(() => {
    if ($("profileView")) addFeatureHub();
  });
  observer.observe(document.body, { childList: true, subtree: true });
})();
