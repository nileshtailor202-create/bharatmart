/* BharatMart marketplace upgrades: compare, voice search, filters and feature pages.
   This layer reuses the existing storefront state and Firebase-backed catalog. */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const money = (n) => "₹" + Number(n || 0).toLocaleString("en-IN");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const readIds = () => {
    try { return JSON.parse(localStorage.getItem("bm_compare") || "[]").slice(0, 3); }
    catch (_) { return []; }
  };
  let compareIds = readIds();
  let activeCollection = "trending";

  const style = document.createElement("style");
  style.textContent = `
    .bm-extra-tools{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}
    .bm-tool-btn{border:1px solid #dce5f2;background:#fff;color:#175fc9;border-radius:9px;padding:9px 12px;font-weight:750;font-size:12px}
    .bm-tool-btn:active{transform:scale(.97)}
    .bm-compare-btn{margin-top:6px;width:100%;border:1px solid #d8e3f1;background:#f5f8ff;color:#175fc9;border-radius:7px;padding:7px 5px;font-size:11px;font-weight:750}
    .bm-compare-tray{position:fixed;z-index:34;left:50%;bottom:78px;transform:translateX(-50%);width:min(520px,calc(100% - 24px));background:#102a56;color:#fff;border-radius:14px;padding:10px 12px;display:none;align-items:center;gap:10px;box-shadow:0 10px 30px #102a5640}
    .bm-compare-tray.show{display:flex;animation:bmPop .25s ease both}
    .bm-compare-tray strong{font-size:12px;flex:1}
    .bm-compare-tray button{border:0;border-radius:8px;padding:8px 10px;font-weight:800;background:#ffd814;color:#172337}
    .bm-compare-table{width:100%;border-collapse:collapse;background:#fff;border-radius:12px;overflow:hidden;font-size:12px}
    .bm-compare-table th,.bm-compare-table td{padding:11px 9px;border-bottom:1px solid #e9eef5;text-align:left;vertical-align:top}
    .bm-compare-table th{background:#f2f6fd;color:#163b75}
    .bm-compare-table td{min-width:100px}
    .bm-compare-product{font-size:12px;font-weight:800}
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
    @media(max-width:520px){.bm-compare-tray{bottom:82px}.bm-feature-tiles{grid-template-columns:1fr 1fr}.bm-compare-table{font-size:11px}.bm-compare-table th,.bm-compare-table td{padding:8px 6px}}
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
  function productById(id) { return getProducts().find((p) => p.id === id); }
  function persistCompare() {
    localStorage.setItem("bm_compare", JSON.stringify(compareIds));
    renderCompareTray();
  }
  function renderCompareTray() {
    let tray = $("bmCompareTray");
    if (!tray) {
      tray = document.createElement("div");
      tray.id = "bmCompareTray";
      tray.className = "bm-compare-tray";
      tray.innerHTML = '<strong id="bmCompareCount"></strong><button type="button" id="bmCompareOpen">Compare</button><button type="button" id="bmCompareClear" aria-label="Clear comparison">×</button>';
      document.body.appendChild(tray);
      $("bmCompareOpen").addEventListener("click", () => window.showView("compareView"));
      $("bmCompareClear").addEventListener("click", () => { compareIds = []; persistCompare(); });
    }
    tray.classList.toggle("show", compareIds.length > 0);
    $("bmCompareCount").textContent = compareIds.length + " / 3 प्रोडक्ट तुलना के लिए चुने";
  }
  function renderCompare() {
    const section = ensurePage("compareView", "Product Comparison", "तीन तक प्रोडक्ट की कीमत और जानकारी साथ-साथ देखें।", "bmCompareContent");
    if (!section) return;
    const items = compareIds.map(productById).filter(Boolean);
    if (!items.length) {
      $("bmCompareContent").innerHTML = '<div class="empty">तुलना के लिए कम से कम एक प्रोडक्ट चुनें। Product कार्ड पर “तुलना” दबाएँ।</div>';
      return;
    }
    const rows = [
      ["प्रोडक्ट", (p) => '<span class="bm-compare-product">' + esc(p.name) + '</span><br><small>' + esc(p.category || "—") + '</small>'],
      ["कीमत", (p) => '<strong>' + money(p.price) + '</strong>'],
      ["MRP", (p) => money(p.mrp || p.oldPrice || p.price)],
      ["बचत", (p) => money(Math.max(0, Number(p.oldPrice || p.mrp || p.price) - Number(p.price)))],
      ["कैटेगरी", (p) => esc(p.category || "—")],
      ["स्टॉक", (p) => Number(p.stock || 0) > 0 ? "उपलब्ध" : "स्टॉक की पुष्टि जरूरी"],
      ["Seller", (p) => esc(p.brand || p.sellerName || "BharatMart Seller")],
    ];
    $("bmCompareContent").innerHTML = '<div class="bm-extra-tools"><button class="bm-tool-btn" id="bmCompareClearAll">सभी हटाएँ</button><button class="bm-tool-btn" id="bmCompareContinue">खरीदारी जारी रखें</button></div><div style="overflow:auto"><table class="bm-compare-table"><thead><tr><th>विशेषता</th>' +
      items.map((p) => '<th>' + esc(p.name) + '<br><button class="bm-tool-btn" style="margin-top:7px" data-bm-remove-compare="' + esc(p.id) + '">हटाएँ</button></th>').join("") +
      '</tr></thead><tbody>' + rows.map(([label, render]) => '<tr><th>' + label + '</th>' + items.map((p) => '<td>' + render(p) + '</td>').join("") + '</tr>').join("") +
      '<tr><th>कार्रवाई</th>' + items.map((p) => '<td><button class="btn blue" data-bm-compare-buy="' + esc(p.id) + '">कार्ट में डालें</button></td>').join("") + '</tr></tbody></table></div>';
    $("bmCompareClearAll").onclick = () => { compareIds = []; persistCompare(); renderCompare(); };
    $("bmCompareContinue").onclick = () => window.showView("categoriesView");
  }

  function appendCompareButtons(root) {
    (root || document).querySelectorAll(".card[data-detail] .cardactions").forEach((actions) => {
      if (actions.querySelector(".bm-compare-btn")) return;
      const card = actions.closest(".card");
      if (!card) return;
      const id = card.getAttribute("data-detail");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "bm-compare-btn";
      button.dataset.bmCompare = id;
      button.textContent = compareIds.includes(id) ? "✓ तुलना में जोड़ा" : "⇄ तुलना करें";
      actions.appendChild(button);
    });
  }

  function addToCompare(id) {
    if (!productById(id)) return;
    if (compareIds.includes(id)) {
      compareIds = compareIds.filter((x) => x !== id);
    } else {
      if (compareIds.length >= 3) return window.toast("एक बार में अधिकतम 3 प्रोडक्ट की तुलना कर सकते हैं।");
      compareIds.push(id);
    }
    persistCompare();
    appendCompareButtons();
    if ($("compareView")?.classList.contains("active")) renderCompare();
  }

  function addFeatureHub() {
    const profile = $("profileView");
    if (profile && !$("bmFeatureHubLink")) {
      const section = document.createElement("section");
      section.className = "bm-account-section";
      section.innerHTML = '<h3>More Shopping Features</h3><div class="bm-extra-tools"><button class="bm-tool-btn" id="bmFeatureHubLink">सभी सुविधाएँ देखें →</button><button class="bm-tool-btn" data-bm-go="compareView">Product Comparison</button></div>';
      const more = [...profile.querySelectorAll(".bm-account-section")].pop();
      (more || profile).after(section);
      $("bmFeatureHubLink").addEventListener("click", () => window.showView("bmFeaturesView"));
    }
    const hub = ensurePage("bmFeaturesView", "सभी सुविधाएँ", "खरीदारी, अकाउंट और सहायता के सभी shortcuts एक जगह।", "bmFeaturesContent");
    if (hub && !$("bmFeaturesContent").dataset.ready) {
      const tiles = [
        ["⇄","Product Comparison","Compare up to 3 products","compareView"],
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
    appendCompareButtons(target);
  }

  const originalShowView = window.showView;
  if (typeof originalShowView === "function") {
    window.showView = function (id) {
      if (id === "compareView") renderCompare();
      if (id === "bmFeaturesView") addFeatureHub();
      if (id === "trendingView") renderCollection(id, "Trending Products", "लोकप्रिय और ट्रेंडिंग प्रोडक्ट देखें।", (a) => a.slice().reverse());
      if (id === "newArrivalsView") renderCollection(id, "New Arrivals", "हाल में जोड़े गए उपलब्ध प्रोडक्ट।", (a) => a.slice().reverse());
      if (id === "festivalView") renderCollection(id, "Festival Store", "त्योहारों और खास मौकों की खरीदारी।", (a) => a.filter((p) => Number(p.oldPrice || p.price) > Number(p.price)));
      const result = originalShowView(id);
      if (id === "compareView") renderCompare();
      return result;
    };
  }

  document.addEventListener("click", (event) => {
    const compare = event.target.closest("[data-bm-compare]");
    if (compare) {
      event.preventDefault(); event.stopPropagation();
      addToCompare(compare.dataset.bmCompare);
      compare.textContent = compareIds.includes(compare.dataset.bmCompare) ? "✓ तुलना में जोड़ा" : "⇄ तुलना करें";
      return;
    }
    const remove = event.target.closest("[data-bm-remove-compare]");
    if (remove) {
      compareIds = compareIds.filter((x) => x !== remove.dataset.bmRemoveCompare);
      persistCompare(); renderCompare(); appendCompareButtons(); return;
    }
    const buy = event.target.closest("[data-bm-compare-buy]");
    if (buy) { if (typeof window.addCart === "function") window.addCart(buy.dataset.bmCompare); return; }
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
      const current = typeof products !== "undefined" && Array.isArray(products) ? products : [];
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
    appendCompareButtons();
    addFeatureHub();
    installFilters();
    installVoiceSearch();
    renderCompareTray();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
  else wire();
  const observer = new MutationObserver(() => {
    appendCompareButtons();
    if ($("profileView")) addFeatureHub();
  });
  observer.observe(document.body, { childList: true, subtree: true });
})();
