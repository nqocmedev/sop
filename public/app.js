
/* =========================================================
   TVNQ Shop Pro (Demo)
   - Keeps the same UI (Inter font + background) from the provided template
   - Adds: user accounts, wallet balance, top-up (sandbox/mock), checkout that deducts wallet balance
   - Backend: /api/* (see server/)
   Notes:
   - This demo avoids any "unofficial" bank scraping. Real bank/wallet integrations MUST use official merchant APIs
     and secure webhook/IPN verification on the server.
========================================================= */
(() => {
  "use strict";

  // ---------------- Storage ----------------
  const K_CART = "tvnq_cart_v2";
  const K_THEME = "tvn_theme_v1"; // keep compatible with template
  const K_TOKEN = "tvnq_token_v1";

  // ---------------- Helpers ----------------
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const safeJSON = (s, fb) => { try { return JSON.parse(s); } catch { return fb; } };
  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const formatVND = (n) => {
    try { return Number(n).toLocaleString("vi-VN") + " ₫"; } catch { return `${n} ₫`; }
  };

  async function api(path, { method="GET", body, auth=true } = {}) {
    const headers = { "Content-Type": "application/json" };
    const token = localStorage.getItem(K_TOKEN);
    if (auth && token) headers["Authorization"] = "Bearer " + token;

    const res = await fetch(path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text }; }

    if (!res.ok) {
      const msg = data?.error || data?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  const toast = (() => {
    const el = $("#toast");
    let t = null;
    return (msg, ms = 1800) => {
      if (!el) return alert(msg);
      el.textContent = msg;
      el.classList.add("show");
      clearTimeout(t);
      t = setTimeout(() => el.classList.remove("show"), ms);
    };
  })();

  // ---------------- Modal utilities ----------------
  function openModalById(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.add("is-open");
    m.setAttribute("aria-hidden", "false");
    document.body.classList.add("modal-open");
  }
  function closeModalById(id) {
    const m = document.getElementById(id);
    if (!m) return;
    m.classList.remove("is-open");
    m.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modal-open");
  }
  function bindModalCloseHandlers() {
    document.addEventListener("click", (e) => {
      const t = e.target;
      if (!(t instanceof HTMLElement)) return;
      const closeId = t.getAttribute("data-close");
      if (closeId) closeModalById(closeId);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      // close the topmost open modal (basic)
      const open = $$(".modal.is-open");
      if (open.length) closeModalById(open[open.length - 1].id);
    });
  }

  // ---------------- Theme (kept) ----------------
  function initTheme() {
    const saved = localStorage.getItem(K_THEME);
    if (saved === "dark" || saved === "light") document.documentElement.setAttribute("data-theme", saved);
    const themeToggle = $("#themeToggle");
    const mobileTheme = $("#mobileTheme");
    const setBtnText = () => {
      const isDark = document.documentElement.getAttribute("data-theme") === "dark";
      if (mobileTheme) mobileTheme.textContent = isDark ? "Light mode" : "Dark mode";
    };
    const toggle = () => {
      const cur = document.documentElement.getAttribute("data-theme") || "light";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem(K_THEME, next);
      setBtnText();
    };
    themeToggle?.addEventListener("click", toggle);
    mobileTheme?.addEventListener("click", toggle);
    setBtnText();
  }

  // ---------------- State ----------------
  let products = [];
  let cart = loadCart();
  let me = null; // {id,email,name,balance,role}

  const state = { search: "", sort: "default", selected: null, lastPaymentId: null };

  // ---------------- Elements ----------------
  const productGrid = $("#productGrid");
  const emptyState = $("#emptyState");
  const statProducts = $("#statProducts");

  const searchInput = $("#searchInput");
  const sortSelect = $("#sortSelect");
  const clearFilters = $("#clearFilters");

  // Cart Drawer (template already has)
  const cartDrawer = $("#cartDrawer");
  const cartToggle = $("#cartToggle");
  const cartClose = $("#cartClose");
  const cartOverlay = $("#cartOverlay");
  const cartList = $("#cartList");
  const cartTotal = $("#cartTotal");
  const cartCount = $("#cartCount");
  const cartClear = $("#cartClear");
  const cartCheckout = $("#cartCheckout");

  const balancePill = $("#balancePill");

  // Product modal (template already has)
  const productModal = $("#productModal");
  const productClose = $("#productClose");
  const pmImage = $("#pmImage");
  const pmTitle = $("#pmTitle");
  const pmTag = $("#pmTag");
  const pmPrice = $("#pmPrice");
  const pmDesc = $("#pmDesc");
  const pmAddCart = $("#pmAddCart");
  const pmBuyNow = $("#pmBuyNow");

  // Account modal (added)
  const accountOpen = $("#accountOpen");
  const accountModal = $("#accountModal");

  const tabBtns = $$(".tab", accountModal || document);
  const tabPanels = $$(".tabpanel", accountModal || document);

  const loginUserForm = $("#loginUserForm");
  const loginEmail = $("#loginEmail");
  const loginPassword = $("#loginPassword");

  const registerUserForm = $("#registerUserForm");
  const regName = $("#regName");
  const regEmail = $("#regEmail");
  const regPassword = $("#regPassword");

  const walletBalance = $("#walletBalance");
  const logoutUserBtn = $("#logoutUserBtn");
  const topupForm = $("#topupForm");
  const topupAmount = $("#topupAmount");
  const topupProvider = $("#topupProvider");
  const payBox = $("#payBox");
  const payDesc = $("#payDesc");
  const simulatePaidBtn = $("#simulatePaidBtn");
  const cancelPayBtn = $("#cancelPayBtn");
  const txList = $("#txList");

  // Mobile menu (template already has)
  const burger = $("#burger");
  const mobileMenu = $("#mobileMenu");
  const mobileCart = $("#mobileCart");

  // ---------------- Init ----------------
  initTheme();
  bindModalCloseHandlers();
  bindTabs();
  bindEvents();

  bootstrap().catch(err => toast(err.message || "Lỗi khởi tạo"));

  async function bootstrap() {
    await loadMeSoft();
    await loadProducts();
    renderAll();
    refreshWalletUI();
  }

  // ---------------- Auth / Me ----------------
  async function loadMeSoft() {
    try {
      me = await api("/api/me");
    } catch {
      me = null;
    }
    updateBalancePill();
  }

  async function login(email, password) {
    const data = await api("/api/auth/login", { method: "POST", body: { email, password }, auth: false });
    localStorage.setItem(K_TOKEN, data.token);
    me = data.user;
    toast("Đăng nhập thành công");
    updateBalancePill();
    refreshWalletUI();
  }

  async function register(name, email, password) {
    const data = await api("/api/auth/register", { method: "POST", body: { name, email, password }, auth: false });
    localStorage.setItem(K_TOKEN, data.token);
    me = data.user;
    toast("Tạo tài khoản thành công");
    updateBalancePill();
    refreshWalletUI();
  }

  function logout() {
    localStorage.removeItem(K_TOKEN);
    me = null;
    toast("Đã đăng xuất");
    updateBalancePill();
    refreshWalletUI();
  }

  function updateBalancePill() {
    if (!balancePill) return;
    balancePill.textContent = me ? formatVND(me.balance) : "0 ₫";
    balancePill.style.opacity = me ? "1" : ".75";
  }

  // ---------------- Products ----------------
  async function loadProducts() {
    const data = await api("/api/products", { auth: false });
    products = Array.isArray(data) ? data : (data?.products || []);
    if (statProducts) statProducts.textContent = String(products.length);
  }

  function filteredProducts() {
    const q = state.search.trim().toLowerCase();
    let list = products.slice();

    if (q) {
      list = list.filter(p =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.desc || "").toLowerCase().includes(q)
      );
    }

    switch (state.sort) {
      case "newest": list.sort((a,b) => (b.createdAt||0) - (a.createdAt||0)); break;
      case "price-asc": list.sort((a,b) => Number(a.price) - Number(b.price)); break;
      case "price-desc": list.sort((a,b) => Number(b.price) - Number(a.price)); break;
      case "name-asc": list.sort((a,b) => (a.name||"").localeCompare((b.name||""), "vi")); break;
      default: break;
    }
    return list;
  }

  function renderProducts() {
    if (!productGrid) return;

    const list = filteredProducts();
    productGrid.innerHTML = "";

    if (!list.length) {
      emptyState?.removeAttribute("hidden");
      return;
    }
    emptyState?.setAttribute("hidden", "hidden");

    const frag = document.createDocumentFragment();

    list.forEach(p => {
      const card = document.createElement("article");
      card.className = "card";
      card.dataset.id = p.id;

      card.innerHTML = `
        <div class="card__media">
          ${p.isNew ? `<div class="card__badge">NEW</div>` : ``}
          <img src="${escapeAttr(p.image)}" alt="${escapeAttr(p.name)}" loading="lazy" />
        </div>
        <div class="card__body">
          <div class="card__title">${escapeHTML(p.name)}</div>
          <div class="card__desc">${escapeHTML(p.desc)}</div>
          <div class="card__row">
            <div class="price">${formatVND(p.price)}</div>
            <span class="badge">${p.isNew ? "Hot" : "Sale"}</span>
          </div>
          <div class="card__btns">
            <button class="btn btn--soft btn--mini" data-act="detail">
              <span class="icon" data-icon="info"></span>
              Chi tiết
            </button>
            <button class="btn btn--primary btn--mini" data-act="add">
              <span class="icon" data-icon="cart"></span>
              Thêm giỏ
            </button>
          </div>
        </div>
      `;
      frag.appendChild(card);
    });

    productGrid.appendChild(frag);
  }

  function openProductModal(id) {
    const p = products.find(x => x.id === id);
    if (!p || !productModal) return;

    state.selected = id;
    pmTitle.textContent = p.name;
    pmTag.textContent = p.isNew ? "Sản phẩm mới" : "Sản phẩm";
    pmPrice.textContent = formatVND(p.price);
    pmDesc.textContent = p.desc;
    pmImage.innerHTML = `<img src="${escapeAttr(p.image)}" alt="${escapeAttr(p.name)}" />`;

    openModalById("productModal");
  }

  // ---------------- Cart ----------------
  function loadCart() {
    const saved = safeJSON(localStorage.getItem(K_CART), []);
    return Array.isArray(saved) ? saved : [];
  }
  function saveCart() { localStorage.setItem(K_CART, JSON.stringify(cart)); }

  function addToCart(productId, qty = 1) {
    const p = products.find(x => x.id === productId);
    if (!p) return;
    const existing = cart.find(i => i.productId === productId);
    if (existing) existing.qty = clamp(existing.qty + qty, 1, 999);
    else cart.push({ productId, qty: clamp(qty, 1, 999) });
    saveCart();
    renderCart();
    toast("Đã thêm vào giỏ hàng");
  }

  function removeFromCart(productId) {
    cart = cart.filter(i => i.productId !== productId);
    saveCart();
    renderCart();
  }

  function setQty(productId, qty) {
    const item = cart.find(i => i.productId === productId);
    if (!item) return;
    item.qty = clamp(qty, 1, 999);
    saveCart();
    renderCart();
  }

  function calcCart() {
    let total = 0, count = 0;
    for (const item of cart) {
      const p = products.find(x => x.id === item.productId);
      if (!p) continue;
      total += Number(p.price) * Number(item.qty);
      count += Number(item.qty);
    }
    return { total, count };
  }

  function renderCart() {
    const { total, count } = calcCart();
    if (cartCount) cartCount.textContent = String(count);
    if (cartTotal) cartTotal.textContent = formatVND(total);

    if (!cartList) return;
    cartList.innerHTML = "";

    if (!cart.length) {
      cartList.innerHTML = `
        <div class="empty" style="margin-top:0;">
          <div class="empty__icon"><span class="icon" data-icon="cart"></span></div>
          <div class="empty__title">Giỏ hàng trống</div>
          <div class="empty__desc">Hãy thêm vài sản phẩm để xem tổng tiền.</div>
        </div>
      `;
      return;
    }

    const frag = document.createDocumentFragment();
    cart.forEach(item => {
      const p = products.find(x => x.id === item.productId);
      if (!p) return;
      const row = document.createElement("div");
      row.className = "cart-item";
      row.dataset.id = item.productId;

      row.innerHTML = `
        <div class="cart-item__img">
          <img src="${escapeAttr(p.image)}" alt="${escapeAttr(p.name)}" loading="lazy" />
        </div>
        <div>
          <div class="cart-item__name">${escapeHTML(p.name)}</div>
          <div class="cart-item__desc">${escapeHTML(p.desc)}</div>
          <div class="cart-item__row">
            <div class="price">${formatVND(p.price)}</div>
            <div class="qty">
              <button type="button" data-act="dec" aria-label="Giảm">−</button>
              <span>${item.qty}</span>
              <button type="button" data-act="inc" aria-label="Tăng">+</button>
            </div>
          </div>
          <div class="cart-item__row">
            <div class="cart-item__desc">Tạm tính: <b>${formatVND(Number(p.price) * Number(item.qty))}</b></div>
            <button class="btn btn--ghost btn--mini cart-item__remove" type="button" data-act="remove">
              <span class="icon" data-icon="trash"></span>
              Xoá
            </button>
          </div>
        </div>
      `;
      frag.appendChild(row);
    });
    cartList.appendChild(frag);
  }

  function openCart() {
    cartDrawer?.classList.add("is-open");
    cartDrawer?.setAttribute("aria-hidden", "false");
  }
  function closeCart() {
    cartDrawer?.classList.remove("is-open");
    cartDrawer?.setAttribute("aria-hidden", "true");
  }

  // ---------------- Checkout (wallet) ----------------
  async function checkout() {
    const { total } = calcCart();
    if (!cart.length) return toast("Giỏ hàng đang trống");
    if (!me) return toast("Vui lòng đăng nhập để đặt hàng");
    if (me.balance < total) return toast("Số dư không đủ. Vui lòng nạp thêm.");
    const payload = { items: cart.map(i => ({ productId: i.productId, qty: i.qty })) };

    const data = await api("/api/orders/checkout", { method: "POST", body: payload });
    me = data.user;
    cart = [];
    saveCart();
    renderCart();
    updateBalancePill();
    refreshWalletUI();
    toast(`Đặt hàng thành công (#${data.order.id})`);
    closeCart();
  }

  // ---------------- Wallet / Top-up (demo) ----------------
  async function refreshWalletUI() {
    // when not logged in
    if (!walletBalance) return;
    walletBalance.textContent = me ? formatVND(me.balance) : "0 ₫";
    if (logoutUserBtn) logoutUserBtn.style.display = me ? "" : "none";

    // Load tx list
    try {
      if (!me) {
        if (txList) txList.innerHTML = `<div class="hint">Đăng nhập để xem lịch sử.</div>`;
        return;
      }
      const data = await api("/api/wallet/transactions");
      renderTx(data.transactions || []);
    } catch (e) {
      if (txList) txList.innerHTML = `<div class="hint">Không tải được lịch sử giao dịch.</div>`;
    }
  }

  function renderTx(list) {
    if (!txList) return;
    if (!list.length) {
      txList.innerHTML = `<div class="hint">Chưa có giao dịch.</div>`;
      return;
    }
    txList.innerHTML = "";
    const frag = document.createDocumentFragment();
    list.slice(0, 20).forEach(tx => {
      const el = document.createElement("div");
      el.className = "tx";
      const sign = tx.type === "TOPUP" ? "+" : tx.type === "PAYMENT" ? "−" : "";
      el.innerHTML = `
        <div class="tx__left">
          <div class="tx__title">${escapeHTML(tx.type)} • ${escapeHTML(tx.provider || "wallet")}</div>
          <div class="tx__meta">${new Date(tx.createdAt).toLocaleString("vi-VN")} • ${escapeHTML(tx.status)}</div>
        </div>
        <div class="tx__amt">${sign}${formatVND(tx.amount)}</div>
      `;
      frag.appendChild(el);
    });
    txList.appendChild(frag);
  }

  async function createTopup(provider, amount) {
    if (!me) return toast("Vui lòng đăng nhập để nạp tiền");
    const data = await api("/api/payments/topup/create", { method: "POST", body: { provider, amount } });
    state.lastPaymentId = data.paymentId;
    if (payBox) payBox.hidden = false;
    if (payDesc) payDesc.textContent = data.message || `Payment ID: ${data.paymentId}`;
    toast("Đã tạo giao dịch nạp (demo)");
  }

  async function confirmTopup() {
    if (!state.lastPaymentId) return;
    const data = await api("/api/payments/topup/confirm", { method: "POST", body: { paymentId: state.lastPaymentId } });
    me = data.user;
    updateBalancePill();
    refreshWalletUI();
    if (payBox) payBox.hidden = true;
    toast("Nạp tiền thành công (demo)");
  }

  // ---------------- Tabs ----------------
  function bindTabs() {
    if (!tabBtns.length) return;
    tabBtns.forEach(btn => {
      btn.addEventListener("click", () => {
        tabBtns.forEach(b => b.classList.remove("is-active"));
        btn.classList.add("is-active");
        const tab = btn.getAttribute("data-tab");
        tabPanels.forEach(p => {
          p.classList.toggle("is-active", p.getAttribute("data-panel") === tab);
        });
      });
    });
  }

  // ---------------- Events ----------------
  function bindEvents() {
    // account
    accountOpen?.addEventListener("click", () => {
      openModalById("accountModal");
      refreshWalletUI();
    });
    logoutUserBtn?.addEventListener("click", logout);

    loginUserForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await login(loginEmail.value.trim(), loginPassword.value);
        // switch to wallet tab
        activateTab("wallet");
      } catch (err) {
        toast(err.message || "Đăng nhập thất bại");
      }
    });

    registerUserForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        await register(regName.value.trim(), regEmail.value.trim(), regPassword.value);
        activateTab("wallet");
      } catch (err) {
        toast(err.message || "Đăng ký thất bại");
      }
    });

    topupForm?.addEventListener("submit", async (e) => {
      e.preventDefault();
      const amount = Number(topupAmount.value);
      if (!Number.isFinite(amount) || amount < 1000) return toast("Số tiền không hợp lệ");
      try {
        await createTopup(topupProvider.value, amount);
      } catch (err) {
        toast(err.message || "Không tạo được giao dịch");
      }
    });

    simulatePaidBtn?.addEventListener("click", async () => {
      try { await confirmTopup(); } catch (err) { toast(err.message || "Xác nhận thất bại"); }
    });
    cancelPayBtn?.addEventListener("click", () => { if (payBox) payBox.hidden = true; });

    // products controls
    searchInput?.addEventListener("input", () => { state.search = searchInput.value; renderProducts(); });
    sortSelect?.addEventListener("change", () => { state.sort = sortSelect.value; renderProducts(); });
    clearFilters?.addEventListener("click", () => {
      state.search = ""; state.sort = "default";
      if (searchInput) searchInput.value = "";
      if (sortSelect) sortSelect.value = "default";
      renderProducts();
    });

    // product grid actions
    productGrid?.addEventListener("click", (e) => {
      const btn = (e.target instanceof HTMLElement) ? e.target.closest("[data-act]") : null;
      const card = (e.target instanceof HTMLElement) ? e.target.closest(".card") : null;
      if (!btn || !card) return;
      const id = card.getAttribute("data-id");
      if (!id) return;

      const act = btn.getAttribute("data-act");
      if (act === "detail") openProductModal(id);
      if (act === "add") addToCart(id, 1);
    });

    // product modal actions
    productClose?.addEventListener("click", () => closeModalById("productModal"));
    pmAddCart?.addEventListener("click", () => {
      if (!state.selected) return;
      addToCart(state.selected, 1);
    });
    pmBuyNow?.addEventListener("click", () => {
      if (!state.selected) return;
      addToCart(state.selected, 1);
      openCart();
      closeModalById("productModal");
    });

    // cart
    cartToggle?.addEventListener("click", openCart);
    cartClose?.addEventListener("click", closeCart);
    cartOverlay?.addEventListener("click", closeCart);
    mobileCart?.addEventListener("click", () => { openCart(); closeMobileMenu(); });

    cartList?.addEventListener("click", (e) => {
      const row = (e.target instanceof HTMLElement) ? e.target.closest(".cart-item") : null;
      const btn = (e.target instanceof HTMLElement) ? e.target.closest("[data-act]") : null;
      if (!row || !btn) return;
      const id = row.getAttribute("data-id");
      if (!id) return;
      const act = btn.getAttribute("data-act");
      const item = cart.find(i => i.productId === id);
      if (!item) return;

      if (act === "inc") setQty(id, item.qty + 1);
      if (act === "dec") setQty(id, item.qty - 1);
      if (act === "remove") removeFromCart(id);
    });

    cartClear?.addEventListener("click", () => {
      cart = [];
      saveCart();
      renderCart();
      toast("Đã xoá giỏ hàng");
    });

    cartCheckout?.addEventListener("click", async () => {
      try { await checkout(); } catch (err) { toast(err.message || "Checkout thất bại"); }
    });

    // mobile menu
    burger?.addEventListener("click", () => {
      const isOpen = mobileMenu?.classList.toggle("is-open");
      mobileMenu?.setAttribute("aria-hidden", isOpen ? "false" : "true");
    });
  }

  function activateTab(name) {
    tabBtns.forEach(b => b.classList.toggle("is-active", b.getAttribute("data-tab") === name));
    tabPanels.forEach(p => p.classList.toggle("is-active", p.getAttribute("data-panel") === name));
  }
  function closeMobileMenu() {
    mobileMenu?.classList.remove("is-open");
    mobileMenu?.setAttribute("aria-hidden", "true");
  }

  // ---------------- Render All ----------------
  function renderAll() {
    renderProducts();
    renderCart();
  }

  // ---------------- Basic escaping ----------------
  function escapeHTML(str) {
    return String(str ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }
  function escapeAttr(str) { return escapeHTML(str).replaceAll("`", "&#096;"); }

})();
