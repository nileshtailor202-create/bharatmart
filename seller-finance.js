/* BharatMart Seller earnings and settlement view. */
(function () {
  "use strict";
  const money = value => "₹" + Number(value || 0).toLocaleString("en-IN", {maximumFractionDigits:2});
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  const $ = id => document.getElementById(id);
  let loaded = false;

  function install() {
    const finance = $("finance");
    if (!finance || $("bmSellerSettlementPanel")) return;
    const existing = Array.from(finance.querySelectorAll(".panel")).find(panel =>
      (panel.textContent || "").includes("बैंक से सत्यापित settlement ledger"));
    const panel = existing || document.createElement("div");
    panel.id = "bmSellerSettlementPanel"; panel.className = "panel"; panel.style.marginTop = "14px";
    panel.innerHTML =
      '<div class="pagehead"><div><h3>Payments & Settlements</h3><p class="muted">Delivered और payment-complete orders की commission तथा payout स्थिति।</p></div><button type="button" class="btn secondary" id="bmSellerFinanceRefresh">Refresh</button></div>' +
      '<div class="stats" style="margin:12px 0"><div class="stat"><small>Eligible Net</small><strong id="bmSellerEligible">—</strong></div><div class="stat"><small>Pending Payout</small><strong id="bmSellerPending">—</strong></div><div class="stat"><small>Paid</small><strong id="bmSellerPaid">—</strong></div><div class="stat"><small>Commission Rate</small><strong id="bmSellerRate">—</strong></div></div>' +
      '<div class="notice" id="bmSellerFinanceNote">Settlement ledger लोड करें। Payout Admin द्वारा actual bank/UPI transfer के बाद दर्ज किया जाता है।</div>' +
      '<div class="table-wrap"><table><thead><tr><th>Order</th><th>Gross</th><th>Commission</th><th>Net</th><th>Status / Reference</th></tr></thead><tbody id="bmSellerSettlementRows"><tr><td colspan="5">लोड हो रहा है…</td></tr></tbody></table></div>';
    if (!existing) finance.appendChild(panel);
    $("bmSellerFinanceRefresh")?.addEventListener("click", load);
  }

  function render(result) {
    const totals = result.totals || {};
    $("bmSellerEligible").textContent = money(totals.eligible);
    $("bmSellerPending").textContent = money(totals.pending);
    $("bmSellerPaid").textContent = money(totals.paid);
    $("bmSellerRate").textContent = result.commissionRate == null ? "Not set" : Number(result.commissionRate) + "%";
    const note = $("bmSellerFinanceNote");
    if (note) note.textContent = totals.rateRequired
      ? totals.rateRequired + " delivered order(s) के लिए Admin को commission rate सेट करनी है।"
      : "यह Seller ledger है। Actual bank transfer Admin करेगा और reference यहाँ दिखेगा।";
    const rows = result.settlements || [];
    $("bmSellerSettlementRows").innerHTML = rows.map(row =>
      '<tr><td><b>#' + esc(row.orderId.slice(0, 12)) + '</b><br><small>' + esc(row.createdAt || "") + '</small></td>' +
      '<td>' + money(row.grossAmount) + '</td>' +
      '<td>' + (row.commissionAmount == null ? "Rate required" : money(row.commissionAmount) + ' (' + esc(row.commissionRate) + '%)') + '</td>' +
      '<td><b>' + (row.netAmount == null ? "—" : money(row.netAmount)) + '</b></td>' +
      '<td>' + (row.status === "paid" ? '<span class="pill good">Paid</span><br><small>' + esc(row.transactionRef || "") + '</small>' :
        row.status === "rate_required" ? '<span class="pill warn">Commission rate required</span>' :
        '<span class="pill warn">Pending with Admin</span>') + '</td></tr>'
    ).join("") || '<tr><td colspan="5" class="empty">अभी कोई delivered और payment-complete settlement नहीं है।</td></tr>';
    loaded = true;
  }

  async function load() {
    install();
    const root = $("bmSellerSettlementRows");
    if (root) root.innerHTML = '<tr><td colspan="5">Settlement लोड हो रहा है…</td></tr>';
    try {
      const result = await window.bmTrustedCall("sellerFinance", {});
      render(result?.data || {});
    } catch (error) {
      if (root) root.innerHTML = '<tr><td colspan="5" class="empty">Settlement नहीं खुला: ' + esc(error.message) + '</td></tr>';
    }
  }

  document.addEventListener("click", event => {
    if (event.target.closest('[data-tab="finance"]')) setTimeout(load, 0);
  });
  if (window.firebase?.auth) {
    window.firebase.auth().onAuthStateChanged(user => {
      if (user) { install(); if (!loaded) load(); }
    });
  }
})();
