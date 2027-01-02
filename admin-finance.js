/* BharatMart Admin commission and settlement controls. */
(function () {
  "use strict";
  const money = value => "₹" + Number(value || 0).toLocaleString("en-IN", {maximumFractionDigits:2});
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const $ = id => document.getElementById(id);
  let data = { sellers: [], settlements: [] };

  function addPanel() {
    const root = $("modules"), grid = root && root.querySelector(".module-grid");
    if (!root || !grid || $("bmAdminSettlementPanel")) return;
    const panel = document.createElement("section");
    panel.className = "panel"; panel.id = "bmAdminSettlementPanel"; panel.style.marginTop = "16px";
    panel.innerHTML =
      '<div class="pagehead"><div><h2>Seller Commission & Settlements</h2><p>Delivery पूरी होने और payment receive होने के बाद seller-wise earning तथा manual payout दर्ज करें।</p></div><button type="button" class="btn secondary" id="bmAdminFinanceRefresh">Refresh</button></div>' +
      '<div class="notice">पहले Seller की commission rate सेट करें। Payout को Paid तभी करें जब बैंक/UPI से वास्तविक transfer पूरा हो चुका हो। यह स्क्रीन पैसा transfer नहीं करती; केवल reference दर्ज करती है।</div>' +
      '<div class="stats" style="margin:14px 0"><div class="stat"><small>Total Commission</small><strong id="bmTotalCommission">—</strong></div><div class="stat"><small>Seller Payable Pending</small><strong id="bmPendingPayable">—</strong></div><div class="stat"><small>Seller Paid</small><strong id="bmSellerPaidTotal">—</strong></div><div class="stat"><small>Settlement Orders</small><strong id="bmSettlementCount">—</strong></div></div>' +
      '<h3 style="margin-top:18px">Commission Rates (0–50%)</h3><div class="table-wrap"><table><thead><tr><th>Seller</th><th>Status</th><th>Commission %</th><th>Action</th></tr></thead><tbody id="bmCommissionRows"><tr><td colspan="4">Finance data लोड हो रहा है…</td></tr></tbody></table></div>' +
      '<h3 style="margin-top:20px">Delivered Orders — Seller Payout Ledger</h3><div class="toolbar"><input id="bmSettlementSearch" type="search" placeholder="Order ID / Seller खोजें…"><select id="bmSettlementFilter"><option value="all">सभी</option><option value="pending">Pending</option><option value="rate_required">Rate required</option><option value="paid">Paid</option></select></div>' +
      '<div class="table-wrap"><table><thead><tr><th>Order</th><th>Seller</th><th>Gross</th><th>Commission</th><th>Seller Net</th><th>Status / Payout</th></tr></thead><tbody id="bmSettlementRows"><tr><td colspan="6">Settlement data लोड हो रहा है…</td></tr></tbody></table></div>' +
      '<p class="muted">अधिकतम 300 seller-order settlement rows दिखाई जाती हैं। बड़े marketplace के लिए आगे pagination जोड़ी जा सकती है।</p>';
    grid.insertAdjacentElement("afterend", panel);
    $("bmAdminFinanceRefresh").addEventListener("click", load);
    $("bmSettlementSearch").addEventListener("input", renderSettlements);
    $("bmSettlementFilter").addEventListener("change", renderSettlements);
  }

  function renderSellers() {
    const root = $("bmCommissionRows"); if (!root) return;
    root.innerHTML = data.sellers.map(seller =>
      '<tr><td><b>' + esc(seller.name || "Seller") + '</b><br><small>#' + esc(seller.id.slice(0, 12)) + '</small></td>' +
      '<td>' + esc(seller.status) + '</td><td><input type="number" min="0" max="50" step="0.01" data-bm-commission-rate="' + esc(seller.id) +
      '" value="' + (seller.commissionRate == null ? "2" : esc(seller.commissionRate)) + '" placeholder="उदा. 10" style="width:100px;padding:8px;border:1px solid #d9e1ed;border-radius:9px"></td>' +
      '<td><button type="button" class="btn secondary" data-bm-save-commission="' + esc(seller.id) + '" ' + (seller.status !== "approved" ? "disabled" : "") + '>Save Rate</button></td></tr>'
    ).join("") || '<tr><td colspan="4" class="empty">अभी Seller records नहीं मिले।</td></tr>';
  }

  function renderSettlements() {
    const root = $("bmSettlementRows"); if (!root) return;
    const query = ($("bmSettlementSearch")?.value || "").toLowerCase();
    const filter = $("bmSettlementFilter")?.value || "all";
    const rows = data.settlements.filter(row => {
      const text = [row.orderId, row.sellerName, row.sellerId, row.transactionRef].join(" ").toLowerCase();
      return (filter === "all" || row.status === filter) && (!query || text.includes(query));
    });
    root.innerHTML = rows.map(row => {
      let action = "";
      if (row.status === "paid") action = '<span class="pill good">Paid</span><br><small>' + esc(row.transactionRef || "Reference saved") + '</small>';
      else if (row.status === "rate_required") action = '<span class="pill warn">Commission rate required</span>';
      else action = '<span class="pill warn">Pending</span><br><button type="button" class="btn" data-bm-mark-settlement="' + esc(row.orderId) + '" data-bm-settlement-seller="' + esc(row.sellerId) + '">Mark Paid</button>';
      return '<tr><td><b>#' + esc(row.orderId.slice(0, 12)) + '</b><br><small>' + esc(row.createdAt || "") + '</small></td>' +
        '<td>' + esc(row.sellerName) + '<br><small>#' + esc(row.sellerId.slice(0, 10)) + '</small></td>' +
        '<td>' + money(row.grossAmount) + '</td><td>' + (row.commissionAmount == null ? "—" : money(row.commissionAmount) + ' (' + esc(row.commissionRate) + '%)') + '</td>' +
        '<td><b>' + (row.netAmount == null ? "Rate needed" : money(row.netAmount)) + '</b></td><td>' + action + '</td></tr>';
    }).join("") || '<tr><td colspan="6" class="empty">इस filter में कोई delivered seller settlement नहीं है।</td></tr>';
  }

  async function load() {
    addPanel();
    const root = $("bmSettlementRows");
    if (root) root.innerHTML = '<tr><td colspan="6">Ledger लोड हो रहा है…</td></tr>';
    try {
      const result = await window.bmTrustedCall("adminFinance", {});
      data = result?.data || { sellers: [], settlements: [] };
      const rows = data.settlements || [];
      const commission = rows.reduce((sum, row) => sum + Number(row.commissionAmount || 0), 0);
      const pending = rows.filter(row => row.status !== "paid").reduce((sum, row) => sum + Number(row.netAmount || 0), 0);
      const paid = rows.filter(row => row.status === "paid").reduce((sum, row) => sum + Number(row.netAmount || 0), 0);
      if ($("bmTotalCommission")) $("bmTotalCommission").textContent = money(commission);
      if ($("bmPendingPayable")) $("bmPendingPayable").textContent = money(pending);
      if ($("bmSellerPaidTotal")) $("bmSellerPaidTotal").textContent = money(paid);
      if ($("bmSettlementCount")) $("bmSettlementCount").textContent = rows.length;
      renderSellers(); renderSettlements();
    } catch (error) {
      if (root) root.innerHTML = '<tr><td colspan="6" class="empty">Ledger नहीं खुला: ' + esc(error.message) + '</td></tr>';
    }
  }

  document.addEventListener("click", async event => {
    const commission = event.target.closest("[data-bm-save-commission]");
    const settle = event.target.closest("[data-bm-mark-settlement]");
    if (!commission && !settle) return;
    try {
      if (commission) {
        const sellerId = commission.dataset.bmSaveCommission;
        const input = Array.from(document.querySelectorAll("[data-bm-commission-rate]")).find(el => el.dataset.bmCommissionRate === sellerId);
        const rate = Number(input?.value);
        if (!input || input.value.trim() === "" || !Number.isFinite(rate) || rate < 0 || rate > 50) {
          alert("Commission 0 से 50 के बीच दर्ज करें।"); return;
        }
        await window.bmTrustedCall("adminSetCommission", { sellerId: sellerId, commissionRate: rate });
        alert("Commission rate सेव हो गई। नए orders में यह rate snapshot होगी; पुराने orders में जहाँ rate सेट नहीं थी, वहाँ यह लागू होगी।");
        await load();
      }
      if (settle) {
        const transactionRef = prompt("वास्तविक Bank / UPI transfer का reference दर्ज करें। पैसा भेजने के बाद ही भरें:");
        if (!transactionRef || !transactionRef.trim()) return;
        if (!confirm("क्या इस Seller को राशि वास्तव में बैंक/UPI से भेज दी गई है? OK दबाने पर settlement Paid दर्ज होगा।")) return;
        await window.bmTrustedCall("adminMarkSettlementPaid", {
          orderId: settle.dataset.bmMarkSettlement,
          sellerId: settle.dataset.bmSettlementSeller,
          transactionRef: transactionRef.trim()
        });
        alert("Settlement Paid दर्ज हो गया।"); await load();
      }
    } catch (error) { alert("Finance update नहीं हुआ: " + error.message); }
  });

  if (window.firebase?.auth) {
    window.firebase.auth().onAuthStateChanged(user => {
      const isAdmin = !!user && (user.uid === "75DjndtGTyTvmX2zwMoHxVoHyn42" ||
        String(user.email || "").trim().toLowerCase() === "nileshtailor202@gmail.com");
      if (isAdmin) { addPanel(); load(); }
    });
  }
})();
