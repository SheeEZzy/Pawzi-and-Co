/*_________________________________________________________________________
  |   JS for a "Pet care and Pet Supplies" E-commerce BSIT-1A Project     |
  |        App Name: Pawzi & Co.      Group Name: Arasaka Corp.           |
  |           Members: Lavina, Linux. de la Cerna, Joseph.                |
  |               Bono, Chino. Bulanon, John Steve.                       |
  |_______________________________________________________________________|
*/

/* ============================================================
   1. HELPERS, STORAGE AND THE SERVER API
   ============================================================ */
const KEY_CART = "pawzi_cart_v1";
const KEY_PINNED = "pawzi_pinned_v1";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^(09\d{9}|\+639\d{9})$/;
const PASSWORD_MESSAGE = "Use at least 6 characters with letters, numbers and symbols.";

/* A password needs letters, numbers and symbols, and no spaces. */
function isStrongPassword(value) {
  if (typeof value !== "string" || value.length < 6 || value.length > 100) return false;
  if (/\s/.test(value)) return false;
  return /[A-Za-z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9\s]/.test(value);
}

/* Two options for every product. A bundle holds 2 units and saves 10%. */
const VARIANTS = [
  { name: "Single", units: 1 },
  { name: "Bundle of 2 (save 10%)", units: 2 },
];

const PROMO_CODE = "4MYBUDDY";
const PROMO_RATE = 0.2;

/* Delivery fees are in centavos. freeOver is the subtotal for free delivery. */
const DELIVERY = {
  standard: { name: "Standard delivery (2-4 days)", fee: 7900, freeOver: 150000 },
  express: { name: "Express delivery (1-2 days)", fee: 14900, freeOver: null },
  pickup: { name: "Store pickup", fee: 0, freeOver: null },
};

const peso = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });

function formatMoney(centavos) {
  return peso.format(centavos / 100);
}

function toCentavos(text) {
  const number = parseFloat(text.replace(/[^0-9.]/g, ""));
  return Math.round((Number.isFinite(number) ? number : 0) * 100);
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function loadJSON(key, fallback) {
  try {
    const text = localStorage.getItem(key);
    return text ? JSON.parse(text) : fallback;
  } catch (error) {
    return fallback;
  }
}

function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    /* Storage can be full or off. The page still works in memory. */
  }
}

/* One helper for every server call. It returns the JSON answer or shows a clear error. */
async function api(path, options = {}) {
  const settings = { method: options.method || "GET", headers: {}, credentials: "same-origin" };
  if (options.body !== undefined) {
    settings.headers["Content-Type"] = "application/json";
    settings.body = JSON.stringify(options.body);
  }

  let response;
  try {
    response = await fetch(path, settings);
  } catch (error) {
    const netError = new Error("Cannot reach the store server. Start it with node server.js and try again.");
    netError.network = true;
    throw netError;
  }

  let data = {};
  try {
    data = await response.json();
  } catch (error) {
    data = {};
  }

  if (!response.ok) {
    const apiError = new Error(data.error || "The request failed. Try again.");
    apiError.status = response.status;
    apiError.retryAfter = data.retryAfter;
    throw apiError;
  }
  return data;
}

function stockLabel(stock) {
  if (stock === 0) return "Out of Stock";
  if (stock <= 5) return "Low Stock";
  return "In Stock";
}

function stockClass(stock) {
  if (stock === 0) return "out";
  if (stock <= 5) return "low";
  return "in";
}

function variantByName(name) {
  return VARIANTS.find(variant => variant.name === name) || VARIANTS[0];
}

function variantPrice(product, variant) {
  const factor = variant.units > 1 ? 0.9 : 1;     /* bundle saves 10% */
  return Math.round(product.price * variant.units * factor);
}

/* ============================================================
   2. CATALOG — read every product card one time
   ============================================================ */
const catalog = [];
const productBySku = new Map();

document.querySelectorAll(".animal-type").forEach(view => {
  const animal = view.dataset.view;

  view.querySelectorAll(".filter").forEach(section => {
    const category = section.dataset.view;
    const categoryName = section.querySelector("h3").textContent.trim();

    section.querySelectorAll(".product-card").forEach((card, index) => {
      const image = card.querySelector(".product-image");
      const title = card.querySelector("h3").textContent.trim();
      const priceText = card.querySelector("p").textContent;
      const stars = card.querySelector(".stars");
      const sku = "PM-" + animal.toUpperCase() + "-" + category.toUpperCase() + "-" + String(index + 1).padStart(2, "0");
      const product = {
        sku: sku,
        animal: animal,
        category: category,
        categoryName: categoryName,
        title: title,
        image: image.getAttribute("src"),
        price: toCentavos(priceText),          /* price in centavos */
        stock: null,                           /* price and stock are filled from the server */
        description: title + " is a " + categoryName.toLowerCase() + " product for " + animal +
          "s. Pawzi & Co. checks every item before packing and delivery.",
        card: card,
        starsText: stars ? stars.textContent.trim() : "",
        starsLabel: stars ? stars.getAttribute("aria-label") || "" : "",
        order: catalog.length,
      };

      card.dataset.sku = sku;
      image.alt = title + " product photo";
      catalog.push(product);
      productBySku.set(sku, product);
    });
  });
});

/* ============================================================
   PAGE PARTS
   ============================================================ */
const cartCount = document.querySelector(".cart-count");
const cartButton = document.querySelector("#cart-button");
const emptyMessage = document.querySelector(".empty-message");

const animalButtons = document.querySelectorAll(".animal-btn");
const animalViews = document.querySelectorAll(".animal-type");
const filterButtons = document.querySelectorAll(".filter-pill");
const searchInput = document.querySelector("#search-input");
const sortSelect = document.querySelector("#sort-select");

/* Product box (right sidebar) */
const productBox = document.querySelector(".product-box");
const selectedImage = document.querySelector(".selected-image");
const selectedName = document.querySelector(".selected-name");
const selectedPrice = document.querySelector(".selected-price");
const selectedStars = document.querySelector(".selected-stars");
const boxStock = document.querySelector("#box-stock");
const boxQtyWrap = document.querySelector("#box-qty");
const boxQtyValue = document.querySelector("#box-qty-value");
const boxNote = document.querySelector("#box-note");
const pinButton = document.querySelector(".pin-btn");
const viewDetailsBtn = document.querySelector("#view-details");
const addButton = document.querySelector("#add-to-cart");
const pinnedButton = document.querySelector("#pinned-button");
const filterButton = document.querySelector("#filter-button");
const rightSidebar = document.querySelector("#right-sidebar");
const pinnedDialog = document.querySelector("#pinned-dialog");
const pinnedList = document.querySelector("#pinned-list");
const pinnedEmpty = document.querySelector("#pinned-empty");
const apiStatus = document.querySelector("#api-status");

/* Product detail view */
const detailDialog = document.querySelector("#detail-dialog");
const detailImage = document.querySelector("#detail-image");
const detailMeta = document.querySelector("#detail-meta");
const detailName = document.querySelector("#detail-name");
const detailPrice = document.querySelector("#detail-price");
const detailStock = document.querySelector("#detail-stock");
const detailVariant = document.querySelector("#detail-variant");
const detailQtyDec = document.querySelector("#detail-qty-dec");
const detailQtyValue = document.querySelector("#detail-qty-value");
const detailQtyInc = document.querySelector("#detail-qty-inc");
const detailDescription = document.querySelector("#detail-description");
const detailNote = document.querySelector("#detail-note");
const detailAdd = document.querySelector("#detail-add");

/* Cart */
const cartDialog = document.querySelector("#cart-dialog");
const cartItems = document.querySelector("#cart-items");
const cartEmpty = document.querySelector("#cart-empty");
const cartNote = document.querySelector("#cart-note");
const promoInput = document.querySelector("#promo-code");
const promoNote = document.querySelector("#promo-note");
const applyPromoBtn = document.querySelector("#apply-promo");
const sumItems = document.querySelector("#sum-items");
const sumSubtotal = document.querySelector("#sum-subtotal");
const sumDiscount = document.querySelector("#sum-discount");
const sumShipping = document.querySelector("#sum-shipping");
const sumTotal = document.querySelector("#sum-total");
const clearCartBtn = document.querySelector("#clear-cart");
const goCheckoutBtn = document.querySelector("#go-checkout");

/* Checkout */
const checkoutDialog = document.querySelector("#checkout-dialog");
const checkoutForm = document.querySelector("#checkout-form");
const shipName = document.querySelector("#ship-name");
const shipEmail = document.querySelector("#ship-email");
const shipPhone = document.querySelector("#ship-phone");
const shipAddress = document.querySelector("#ship-address");
const checkoutItems = document.querySelector("#checkout-items");
const checkoutTotalsEl = document.querySelector("#checkout-totals");
const checkoutNote = document.querySelector("#checkout-note");
const placeOrderBtn = document.querySelector("#place-order");

/* Order confirmation */
const confirmDialog = document.querySelector("#confirm-dialog");
const confirmBody = document.querySelector("#confirm-body");

/* Account */
const profileButton = document.querySelector("#profile-button");
const profileLabel = document.querySelector("#profile-label");
const accountDialog = document.querySelector("#account-dialog");
const accountTitle = document.querySelector("#account-title");
const authNote = document.querySelector("#auth-note");
const profileAvatar = document.querySelector("#profile-avatar");
const profileAvatarBtn = document.querySelector("#profile-avatar-btn");
const profileAvatarLarge = document.querySelector("#profile-avatar-large");
const avatarDialog = document.querySelector("#avatar-dialog");
const avatarGrid = avatarDialog.querySelector(".avatar-grid");
const avatarUploadBtn = document.querySelector("#avatar-upload-btn");
const avatarUploadInput = document.querySelector("#avatar-upload-input");
const avatarNote = document.querySelector("#avatar-note");
const authArea = document.querySelector("#auth-area");
const profileArea = document.querySelector("#profile-area");
const signinForm = document.querySelector("#signin-form");
const signinEmail = document.querySelector("#signin-email");
const signinPassword = document.querySelector("#signin-password");
const signupForm = document.querySelector("#signup-form");
const signupName = document.querySelector("#signup-name");
const signupEmail = document.querySelector("#signup-email");
const signupPhone = document.querySelector("#signup-phone");
const signupAddress = document.querySelector("#signup-address");
const signupPassword = document.querySelector("#signup-password");
const signupConfirm = document.querySelector("#signup-confirm");
const profileName = document.querySelector("#profile-name");
const profileEmail = document.querySelector("#profile-email");
const profileShipping = document.querySelector("#profile-shipping");
const ordersEmpty = document.querySelector("#orders-empty");
const ordersList = document.querySelector("#orders-list");
const signoutBtn = document.querySelector("#signout-btn");
const showSignupBtn = document.querySelector("#show-signup");
const showSigninBtn = document.querySelector("#show-signin");
const avatarPreview = document.querySelector("#avatar-preview");
const avatarDefaultsBtn = document.querySelector("#avatar-defaults-btn");
const avatarDefaults = document.querySelector("#avatar-defaults");

/* ============================================================
   3. STOCK BADGES AND PRODUCT CARD CLICKS
   ============================================================ */
catalog.forEach(product => {
  const badge = document.createElement("span");
  badge.className = "stock-badge";
  product.badge = badge;

  const stars = product.card.querySelector(".stars");
  product.card.insertBefore(badge, stars);

  /* a card can be picked with the mouse or the keyboard */
  product.card.tabIndex = 0;
  product.card.setAttribute("role", "button");
  product.card.setAttribute("aria-label", "Choose " + product.title);
  product.card.addEventListener("click", () => chooseCard(product.card));
  product.card.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      chooseCard(product.card);
    }
  });
});

function updateStockUI() {
  catalog.forEach(product => {
    product.badge.textContent = stockLabel(product.stock);
    product.badge.className = "stock-badge " + stockClass(product.stock);
    product.card.classList.toggle("is-out", product.stock === 0);
  });
  updateBox();
  updateDetail();
}

/* ============================================================
   4. PRODUCT BOX (RIGHT SIDEBAR) AND QUANTITY
   ============================================================ */
let selectedProduct = null;
let selectedCard = null;
let boxQty = 1;
/* SKUs of pinned products, kept after a page reload */
const pinned = new Set(loadJSON(KEY_PINNED, []).filter(sku => productBySku.has(sku)));

function savePinned() {
  saveJSON(KEY_PINNED, [...pinned]);
}

function renderPinned() {
  const items = [...pinned].map(sku => productBySku.get(sku)).filter(Boolean);
  catalog.forEach(product => product.card.classList.toggle("is-pinned", pinned.has(product.sku)));
  pinnedEmpty.hidden = items.length > 0;
  pinnedList.innerHTML = items.map(product =>
    '<div class="pinned-row">' +
      '<button class="pinned-open" type="button" data-open="' + escapeHtml(product.sku) + '">' +
        '<img src="' + escapeHtml(product.image) + '" alt="' + escapeHtml(product.title) + '">' +
        '<span><strong>' + escapeHtml(product.title) + '</strong>' +
        '<small>' + formatMoney(product.price) + ' · ' +
          escapeHtml(typeof product.stock === "number" ? stockLabel(product.stock) : "") + '</small></span>' +
      '</button>' +
      '<button class="link-btn" type="button" data-unpin="' + escapeHtml(product.sku) + '">Remove</button>' +
    '</div>'
  ).join("");
}

/* Open a pinned product. Show its animal view and filters first if it is hidden. */
function selectProduct(product) {
  if (!product) return;
  if (product.card.offsetParent === null) {
    state.animal = product.animal;
    state.category = "all";
    state.query = "";
    searchInput.value = "";
    animalButtons.forEach(button => button.classList.toggle("is-active", button.dataset.view === state.animal));
    filterButtons.forEach(button => button.classList.toggle("is-active", button.dataset.view === "all"));
    applyView();
  }
  chooseCard(product.card);
  product.card.scrollIntoView({ block: "center", behavior: "smooth" });
}

pinnedButton.addEventListener("click", () => {
  renderPinned();
  pinnedDialog.showModal();
});

pinnedList.addEventListener("click", event => {
  const removeBtn = event.target.closest("button[data-unpin]");
  if (removeBtn) {
    pinned.delete(removeBtn.dataset.unpin);
    savePinned();
    renderPinned();
    updatePinButton();
    return;
  }

  const openBtn = event.target.closest("button[data-open]");
  if (!openBtn) return;
  const product = productBySku.get(openBtn.dataset.open);
  if (pinnedDialog.open) pinnedDialog.close();
  selectProduct(product);
});

function updatePinButton() {
  const isPinned = selectedProduct ? pinned.has(selectedProduct.sku) : false;
  pinButton.setAttribute("aria-pressed", String(isPinned));
  pinButton.classList.toggle("is-pinned", isPinned);
}

/* The right sidebar opens and closes on tablet and phone sizes */
function setRightSidebar(open) {
  rightSidebar.classList.toggle("is-open", open);
  filterButton.setAttribute("aria-expanded", String(open));
  filterButton.setAttribute("aria-label", open ? "Hide filters and product box" : "Show filters and product box");
}

filterButton.addEventListener("click", () => {
  setRightSidebar(!rightSidebar.classList.contains("is-open"));
});

function updateBox() {
  const product = selectedProduct;
  const single = VARIANTS[0];

  pinButton.disabled = !product;
  viewDetailsBtn.disabled = !product;
  boxQtyWrap.querySelectorAll("button").forEach(button => { button.disabled = !product; });

  if (!product) {
    boxStock.textContent = "";
    boxStock.className = "stock-badge";
    boxNote.textContent = "";
    boxQtyValue.textContent = "1";
    addButton.disabled = true;
    productBox.classList.remove("is-updated");
    /* The placeholder image shows only while no product is selected */
    selectedImage.src = "placeholder.svg";
    selectedImage.alt = "Product photo";
    return;
  }

  const max = Math.max(0, product.stock - unitsInCart(product.sku, single.name));
  if (max > 0 && boxQty > max) boxQty = max;
  if (boxQty < 1) boxQty = 1;

  boxQtyValue.textContent = String(boxQty);
  boxStock.textContent = stockLabel(product.stock) + (product.stock > 0 ? " · " + product.stock + " left" : "");
  boxStock.className = "stock-badge " + stockClass(product.stock);

  const qtyButtons = boxQtyWrap.querySelectorAll("button");
  qtyButtons[0].disabled = max < 1 || boxQty <= 1;
  qtyButtons[1].disabled = max < 1 || boxQty >= max;
  addButton.disabled = max < 1;

  if (product.stock === 0) boxNote.textContent = "This product is out of stock.";
  else if (max < 1) boxNote.textContent = "All available stock is in your cart.";
  else boxNote.textContent = "";
}

function chooseCard(card) {
  const product = productBySku.get(card.dataset.sku);
  if (!product) return;

  if (selectedCard) selectedCard.classList.remove("is-selected");
  selectedCard = card;
  card.classList.add("is-selected");

  selectedProduct = product;
  boxQty = 1;

  selectedName.textContent = product.title;
  selectedPrice.textContent = formatMoney(product.price);
  selectedImage.src = product.image;
  selectedImage.alt = product.title;
  selectedStars.textContent = product.starsText || "☆☆☆☆☆";
  if (product.starsLabel) selectedStars.setAttribute("aria-label", product.starsLabel);
  if (window.matchMedia("(max-width: 900px)").matches) setRightSidebar(true);

  updatePinButton();
  updateBox();
  replayPop(productBox, "is-updated");
}

/* Run a small CSS animation again */
function replayPop(element, className) {
  if (!element) return;
  element.classList.remove(className);
  void element.offsetWidth;
  element.classList.add(className);
}

boxQtyWrap.addEventListener("click", event => {
  const button = event.target.closest("button[data-step]");
  if (!button || !selectedProduct) return;

  const max = Math.max(0, selectedProduct.stock - unitsInCart(selectedProduct.sku, VARIANTS[0].name));
  boxQty = Math.min(Math.max(1, boxQty + Number(button.dataset.step)), Math.max(1, max));
  updateBox();
});

pinButton.addEventListener("click", () => {
  if (!selectedProduct) return;

  if (pinned.has(selectedProduct.sku)) pinned.delete(selectedProduct.sku);
  else pinned.add(selectedProduct.sku);
  savePinned();
  renderPinned();
  updatePinButton();
});

addButton.addEventListener("click", () => {
  if (!selectedProduct) return;

  const error = addToCart(selectedProduct.sku, VARIANTS[0].name, boxQty);
  if (error) { boxNote.textContent = error; return; }

  boxQty = 1;
  updateBox();
  flashButton(addButton, "Added ✓");
});

viewDetailsBtn.addEventListener("click", () => {
  if (selectedProduct) openDetail(selectedProduct);
});

/* Small button message, then back to the old text */
function flashButton(button, text) {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.textContent = text;
  clearTimeout(button.flashTimer);
  button.flashTimer = setTimeout(() => { button.textContent = button.dataset.label; }, 800);
}

/* ============================================================
   5. PRODUCT DETAIL VIEW
   ============================================================ */
let detailProduct = null;
let detailQty = 1;

function openDetail(product) {
  detailProduct = product;
  detailQty = 1;
  detailImage.src = product.image;
  detailImage.alt = product.title;
  detailMeta.textContent = product.animal + "s · " + product.categoryName + " · SKU " + product.sku;
  detailName.textContent = product.title;
  detailDescription.textContent = product.description;
  detailVariant.innerHTML = VARIANTS
    .map(variant => '<option value="' + escapeHtml(variant.name) + '">' + escapeHtml(variant.name) + "</option>")
    .join("");
  detailVariant.value = VARIANTS[0].name;
  detailNote.textContent = "";
  updateDetail();
  if (!detailDialog.open) detailDialog.showModal();
}

function updateDetail() {
  if (!detailProduct) return;

  const variant = variantByName(detailVariant.value);
  const max = Math.max(0, Math.floor((detailProduct.stock - unitsInCart(detailProduct.sku, variant.name)) / variant.units));
  if (max >= 1) detailQty = Math.min(Math.max(1, detailQty), max);
  else detailQty = 1;

  detailPrice.textContent = formatMoney(variantPrice(detailProduct, variant));
  detailStock.textContent = stockLabel(detailProduct.stock) + (detailProduct.stock > 0 ? " · " + detailProduct.stock + " left" : "");
  detailStock.className = "stock-badge " + stockClass(detailProduct.stock);
  detailQtyValue.textContent = String(detailQty);
  detailQtyDec.disabled = max < 1 || detailQty <= 1;
  detailQtyInc.disabled = max < 1 || detailQty >= max;
  detailAdd.disabled = max < 1;

  if (detailProduct.stock === 0) detailNote.textContent = "This product is out of stock.";
  else if (max < 1) detailNote.textContent = "All available stock is in your cart.";
  else detailNote.textContent = "";
}

detailVariant.addEventListener("change", () => {
  detailQty = 1;
  updateDetail();
});

detailQtyDec.addEventListener("click", () => {
  detailQty = Math.max(1, detailQty - 1);
  updateDetail();
});

detailQtyInc.addEventListener("click", () => {
  detailQty += 1;
  updateDetail();
});

detailAdd.addEventListener("click", () => {
  if (!detailProduct) return;

  const variant = variantByName(detailVariant.value);
  const error = addToCart(detailProduct.sku, variant.name, detailQty);
  if (error) { detailNote.textContent = error; return; }

  detailQty = 1;
  updateDetail();
  updateBox();
  flashButton(detailAdd, "Added ✓");
});

/* ============================================================
   6. CART, PRICES AND TOTALS
   ============================================================ */
function loadCart() {
  const saved = loadJSON(KEY_CART, null);
  if (!saved || !Array.isArray(saved.lines)) return { lines: [], promo: "" };

  const lines = saved.lines
    .map(line => {
      const product = productBySku.get(line.sku);
      if (!product) return null;
      const variant = variantByName(line.variant);
      const maxQty = Math.floor(product.stock / variant.units);
      const qty = Math.min(Math.max(1, Math.floor(Number(line.qty) || 1)), maxQty);
      if (maxQty < 1) return null;
      return { sku: product.sku, variant: variant.name, units: variant.units, qty: qty };
    })
    .filter(Boolean);

  return { lines: lines, promo: saved.promo === PROMO_CODE ? PROMO_CODE : "" };
}

/* Filled from localStorage after the server sends the product stock */
let cart = { lines: [], promo: "" };

function saveCart() {
  saveJSON(KEY_CART, cart);
}

function findLine(sku, variantName) {
  return cart.lines.find(line => line.sku === sku && line.variant === variantName);
}

function unitsInCart(sku, variantName) {
  const line = findLine(sku, variantName);
  return line ? line.qty * line.units : 0;
}

/* Returns null on success, or a message that tells the user why not. */
function addToCart(sku, variantName, qty) {
  const product = productBySku.get(sku);
  const variant = VARIANTS.find(item => item.name === variantName);
  if (!product || !variant) return "Product or option is not valid.";
  if (product.stock === 0) return "This product is out of stock.";

  const max = Math.floor((product.stock - unitsInCart(product.sku, variant.name)) / variant.units);
  if (max < 1) return "Stock limit reached. Only " + product.stock + " left in stock.";

  qty = Math.floor(qty);
  if (!Number.isFinite(qty) || qty < 1) return "Enter a quantity of 1 or more.";
  if (qty > max) return "Only " + max + " more can be added (stock limit).";

  const line = findLine(product.sku, variant.name);
  if (line) line.qty += qty;
  else cart.lines.push({ sku: product.sku, variant: variant.name, units: variant.units, qty: qty });

  saveCart();
  renderCart();
  return null;
}

function deliveryFee(method, subtotal) {
  const delivery = DELIVERY[method] || DELIVERY.standard;
  if (delivery.fee === 0) return 0;
  if (delivery.freeOver && subtotal >= delivery.freeOver) return 0;
  return delivery.fee;
}

function cartTotals(lines, promo, deliveryMethod) {
  let subtotal = 0;
  let count = 0;

  lines.forEach(line => {
    const product = productBySku.get(line.sku);
    if (!product) return;
    const variant = variantByName(line.variant);
    subtotal += variantPrice(product, variant) * line.qty;
    count += line.qty;
  });

  const discount = promo === PROMO_CODE ? Math.round(subtotal * PROMO_RATE) : 0;
  const shipping = lines.length ? deliveryFee(deliveryMethod || "standard", subtotal) : 0;

  return { count: count, subtotal: subtotal, discount: discount, shipping: shipping, total: subtotal - discount + shipping };
}

function cartLineHtml(line) {
  const product = productBySku.get(line.sku);
  if (!product) return "";

  const variant = variantByName(line.variant);
  const unitPrice = variantPrice(product, variant);
  const key = escapeHtml(line.sku + "|" + line.variant);

  return '<div class="cart-line">' +
      '<img src="' + escapeHtml(product.image) + '" alt="' + escapeHtml(product.title) + '">' +
      '<div class="cart-line-info">' +
        '<p class="cart-line-name">' + escapeHtml(product.title) + "</p>" +
        '<p class="cart-line-meta">' + escapeHtml(line.variant) + " · " + formatMoney(unitPrice) + " each</p>" +
        '<div class="qty-control" role="group" aria-label="Quantity for ' + escapeHtml(product.title) + '">' +
          '<button type="button" data-cart="dec" data-key="' + key + '" aria-label="Decrease quantity">−</button>' +
          '<span class="qty-value">' + line.qty + "</span>" +
          '<button type="button" data-cart="inc" data-key="' + key + '" aria-label="Increase quantity">+</button>' +
        "</div>" +
      "</div>" +
      '<div class="cart-line-end">' +
        "<strong>" + formatMoney(unitPrice * line.qty) + "</strong>" +
        '<button type="button" class="link-btn" data-cart="remove" data-key="' + key + '">Remove</button>' +
      "</div>" +
    "</div>";
}

function itemsSummaryHtml(items) {
  return '<ul class="order-items">' + items.map(item =>
    "<li><span>" + item.qty + " × " + escapeHtml(item.title) +
      " <em>(" + escapeHtml(item.variant) + ")</em>" +
      "<small>" + formatMoney(item.unitPrice || 0) + " each</small></span>" +
      "<span>" + formatMoney(item.lineTotal) + "</span></li>"
  ).join("") + "</ul>";
}

function totalsHtml(totals) {
  return '<dl class="totals">' +
    "<div><dt>Subtotal</dt><dd>" + formatMoney(totals.subtotal) + "</dd></div>" +
    "<div><dt>Discount</dt><dd>" + (totals.discount ? "−" + formatMoney(totals.discount) : formatMoney(0)) + "</dd></div>" +
    "<div><dt>Shipping</dt><dd>" + (totals.shipping ? formatMoney(totals.shipping) : "Free") + "</dd></div>" +
    '<div class="grand"><dt>Total</dt><dd>' + formatMoney(totals.total) + "</dd></div>" +
  "</dl>";
}

function renderCart() {
  const totals = cartTotals(cart.lines, cart.promo, "standard");
  const totalQty = cart.lines.reduce((sum, line) => sum + line.qty, 0);

  cartCount.textContent = String(totalQty);
  cartButton.setAttribute("aria-label", "Open cart, " + totalQty + " item(s)");

  cartItems.innerHTML = cart.lines.map(cartLineHtml).join("");
  cartEmpty.hidden = cart.lines.length > 0;
  clearCartBtn.disabled = cart.lines.length === 0;
  goCheckoutBtn.disabled = cart.lines.length === 0;

  sumItems.textContent = String(totals.count);
  sumSubtotal.textContent = formatMoney(totals.subtotal);
  sumDiscount.textContent = totals.discount ? "−" + formatMoney(totals.discount) : formatMoney(0);
  sumShipping.textContent = cart.lines.length
    ? (totals.shipping ? formatMoney(totals.shipping) : "Free")
    : formatMoney(0);
  sumTotal.textContent = formatMoney(totals.total);
}

cartButton.addEventListener("click", () => {
  cartNote.textContent = "";
  renderCart();
  cartDialog.showModal();
});

cartItems.addEventListener("click", event => {
  const button = event.target.closest("button[data-cart]");
  if (!button) return;

  const parts = button.dataset.key.split("|");
  const line = findLine(parts[0], parts[1]);
  const product = productBySku.get(parts[0]);
  if (!line || !product) return;

  const action = button.dataset.cart;

  if (action === "remove") {
    if (!window.confirm("Remove this item from your cart?")) return;
    cart.lines = cart.lines.filter(item => item !== line);
  } else {
    const change = action === "inc" ? 1 : -1;
    const nextQty = line.qty + change;
    if (nextQty < 1) return;

    if (change > 0 && line.qty * line.units + line.units > product.stock) {
      cartNote.textContent = "Stock limit reached. Only " + product.stock + " left in stock.";
      return;
    }
    line.qty = nextQty;
  }

  cartNote.textContent = "";
  saveCart();
  renderCart();
  updateBox();
  updateDetail();
});

applyPromoBtn.addEventListener("click", () => {
  const code = promoInput.value.trim().toUpperCase();
  if (!code) {
    cart.promo = "";
    promoNote.textContent = "Enter a promo code.";
  } else if (code === PROMO_CODE) {
    cart.promo = PROMO_CODE;
    promoNote.textContent = "20% off applied.";
  } else {
    cart.promo = "";
    promoNote.textContent = "That promo code is not valid.";
  }
  saveCart();
  renderCart();
});

goCheckoutBtn.addEventListener("click", () => {
  if (cart.lines.length) openCheckout();
});

clearCartBtn.addEventListener("click", () => {
  if (!cart.lines.length) return;
  if (!window.confirm("Remove all items from your cart?")) return;

  cart = { lines: [], promo: "" };
  promoInput.value = "";
  promoNote.textContent = "";
  cartNote.textContent = "";
  saveCart();
  renderCart();
  updateBox();
  updateDetail();
});

/* ============================================================
   7. CHECKOUT AND ORDERS
   ============================================================ */
function setFieldError(form, input, message) {
  const error = form.querySelector('[data-error-for="' + input.id + '"]');
  if (error) error.textContent = message || "";
  if (message) input.setAttribute("aria-invalid", "true");
  else input.removeAttribute("aria-invalid");
}

function validateField(form, input, check, message) {
  const ok = check(input.value.trim());
  setFieldError(form, input, ok ? "" : message);
  return ok;
}

function clearFormErrors(form) {
  form.querySelectorAll(".field-error").forEach(error => { error.textContent = ""; });
  form.querySelectorAll("[aria-invalid]").forEach(input => input.removeAttribute("aria-invalid"));
}

function openCheckout() {
  const user = currentUser;
  if (user) {
    if (!shipName.value) shipName.value = user.name || "";
    if (!shipEmail.value) shipEmail.value = user.email || "";
    if (!shipPhone.value) shipPhone.value = user.phone || "";
    if (!shipAddress.value) shipAddress.value = user.address || "";
  }

  clearFormErrors(checkoutForm);
  checkoutNote.textContent = "";
  renderCheckout();
  if (cartDialog.open) cartDialog.close();
  checkoutDialog.showModal();
}

function checkoutTotals() {
  const selected = checkoutForm.querySelector('input[name="delivery"]:checked');
  const method = selected ? selected.value : "standard";
  return { method: method, totals: cartTotals(cart.lines, cart.promo, method) };
}

function renderCheckout() {
  const totals = checkoutTotals().totals;

  const items = cart.lines.map(line => {
    const product = productBySku.get(line.sku);
    const variant = variantByName(line.variant);
    const unitPrice = variantPrice(product, variant);
    return { qty: line.qty, title: product.title, variant: line.variant, unitPrice: unitPrice, lineTotal: unitPrice * line.qty };
  });

  checkoutItems.innerHTML = itemsSummaryHtml(items);
  checkoutTotalsEl.innerHTML = totalsHtml(totals);
}

checkoutForm.addEventListener("change", event => {
  if (event.target.name === "delivery") renderCheckout();
});

function validateCheckout() {
  const checks = [
    validateField(checkoutForm, shipName, value => value.length >= 2, "Enter your full name."),
    validateField(checkoutForm, shipEmail, value => EMAIL_PATTERN.test(value), "Enter a valid email address."),
    validateField(checkoutForm, shipPhone, value => PHONE_PATTERN.test(value.replace(/[\s-]/g, "")),
      "Enter a valid phone number (09XXXXXXXXX or +639XXXXXXXXX)."),
    validateField(checkoutForm, shipAddress, value => value.length >= 8, "Enter your complete shipping address."),
  ];

  if (checks.includes(false)) {
    const firstBad = [shipName, shipEmail, shipPhone, shipAddress]
      .find(input => input.getAttribute("aria-invalid") === "true");
    if (firstBad) firstBad.focus();
    return false;
  }
  return true;
}

let placingOrder = false;

/* Send the order to the server. The server sets the price, stock and total. */
checkoutForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (placingOrder) return;

  checkoutNote.textContent = "";

  if (!cart.lines.length) {
    checkoutNote.textContent = "Your cart is empty. Add a product first.";
    return;
  }

  if (!validateCheckout()) {
    checkoutNote.textContent = "Check the fields marked in red.";
    return;
  }

  const paymentInput = checkoutForm.querySelector('input[name="payment"]:checked');
  const payload = {
    customer: {
      name: shipName.value.trim(),
      email: shipEmail.value.trim().toLowerCase(),
      phone: shipPhone.value.trim(),
      address: shipAddress.value.trim(),
    },
    delivery: checkoutTotals().method,
    payment: paymentInput ? paymentInput.value : "Cash on Delivery",
    promo: cart.promo,
    items: cart.lines.map(line => ({ sku: line.sku, variant: line.variant, qty: line.qty })),
  };

  /* Lock the button so a double click cannot send two orders */
  placingOrder = true;
  placeOrderBtn.disabled = true;
  placeOrderBtn.textContent = "Placing order...";

  try {
    const data = await api("/api/orders", { method: "POST", body: payload });
    applyProducts(data.products);

    cart = { lines: [], promo: "" };
    saveCart();
    promoInput.value = "";
    promoNote.textContent = "";
    cartNote.textContent = "";
    renderCart();
    updateBox();
    updateDetail();

    if (checkoutDialog.open) checkoutDialog.close();
    showConfirmation(data.order);
    if (currentUser) loadOrders();
  } catch (error) {
    checkoutNote.textContent = error.message;
    /* Stock may have changed. Load the real stock again. */
    if (!error.network) loadProductsFromServer();
  } finally {
    placingOrder = false;
    placeOrderBtn.disabled = false;
    placeOrderBtn.textContent = "Place order";
  }
});

function showConfirmation(order) {
  confirmBody.innerHTML =
    '<p class="confirm-lead">Thank you! Your order is confirmed.</p>' +
    "<p><strong>Order ID:</strong> " + escapeHtml(order.id) + "<br>" +
    "<strong>Status:</strong> " + escapeHtml(order.status) + "<br>" +
    "<strong>Payment:</strong> " + escapeHtml(order.payment) + "<br>" +
    "<strong>Delivery:</strong> " + escapeHtml(order.delivery) + "</p>" +
    "<p><strong>Deliver to:</strong> " + escapeHtml(order.customer.name) + ", " +
    escapeHtml(order.customer.phone) + "<br>" + escapeHtml(order.customer.address) + "</p>" +
    itemsSummaryHtml(order.items) +
    totalsHtml(order);

  confirmDialog.showModal();
}

/* ============================================================
   8. ACCOUNTS, PROFILE PICTURES AND ORDER HISTORY (server)
   ============================================================ */
/* The signed-in user and their orders. Both come from the server. */
let currentUser = null;
let userOrders = [];
let ordersLoading = false;
let authView = "signin";
let authGate = false;
let loginLockUntil = 0;
let loginLockTimer = null;

/* Eye buttons: show or hide the password typed in the field */
const passwordToggles = document.querySelectorAll(".password-toggle");

function hidePasswords() {
  passwordToggles.forEach(button => {
    const input = document.getElementById(button.dataset.togglePassword);
    if (!input) return;
    input.type = "password";
    button.setAttribute("aria-pressed", "false");
    button.setAttribute("aria-label", "Show password");
  });
}

passwordToggles.forEach(button => {
  const input = document.getElementById(button.dataset.togglePassword);
  if (!input) return;
  button.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute("aria-label", show ? "Hide password" : "Show password");
  });
});

function setAuthView(view) {
  authView = view === "signup" ? "signup" : "signin";
  signinForm.hidden = authView !== "signin";
  signupForm.hidden = authView !== "signup";
  if (!currentUser) {
    accountTitle.textContent = authView === "signup" ? "Create account" : "Sign in";
  }
  authNote.textContent = "";
  clearFormErrors(signinForm);
  clearFormErrors(signupForm);
  hidePasswords();
}

/* Signed-out visitors can look at the Dog home page. All features need an account. */
function openSignIn() {
  setAuthView("signin");
  if (!accountDialog.open) accountDialog.showModal();
}

function setAuthGate(signedOut) {
  authGate = signedOut;
  document.body.classList.toggle("auth-locked", signedOut);
}

function updateAccountUI() {
  const user = currentUser;
  authArea.hidden = Boolean(user);
  profileArea.hidden = !user;
  accountTitle.textContent = user ? "Profile" : (authView === "signup" ? "Create account" : "Sign in");
  updateProfilePictures(user);

  if (!user) {
    profileLabel.textContent = "Sign In/Register";
    ordersList.innerHTML = "";
    ordersEmpty.hidden = true;
    return;
  }

  profileLabel.textContent = user.name.split(" ")[0] || "User";
  profileName.textContent = user.name;
  profileEmail.textContent = user.email;

  const lines = [];
  if (user.phone) lines.push("Phone: " + user.phone);
  if (user.address) lines.push("Address: " + user.address);
  profileShipping.textContent = lines.length ? lines.join("\n") : "No shipping details saved yet.";

  renderOrders();
}

function renderOrders() {
  ordersEmpty.hidden = userOrders.length > 0;
  ordersEmpty.textContent = "No orders yet.";
  ordersList.innerHTML = userOrders.map(orderCardHtml).join("");
}

async function loadOrders() {
  if (!currentUser || ordersLoading) return;
  ordersLoading = true;
  ordersList.innerHTML = "";
  ordersEmpty.hidden = false;
  ordersEmpty.textContent = "Loading orders...";

  try {
    const data = await api("/api/orders");
    if (!currentUser) return;        /* signed out while loading */
    userOrders = data.orders || [];
    renderOrders();
  } catch (error) {
    if (error.status === 401) {
      currentUser = null;
      updateAccountUI();
    } else {
      ordersEmpty.hidden = false;
      ordersEmpty.textContent = error.message;
    }
  } finally {
    ordersLoading = false;
  }
}

async function loadSession() {
  try {
    const data = await api("/api/auth/me");
    currentUser = data.user || null;
  } catch (error) {
    currentUser = null;
  }
  updateAccountUI();
}

/* Disable a submit button while the server works, so a double click cannot send twice */
async function submitWithButton(button, busyText, action) {
  if (!button.dataset.label) button.dataset.label = button.textContent;
  button.disabled = true;
  button.textContent = busyText;
  try {
    await action();
  } finally {
    if (Date.now() >= loginLockUntil) button.disabled = false;
    button.textContent = button.dataset.label;
  }
}

/* Lock the sign-in form for a while after too many wrong tries */
function startLoginLock(seconds) {
  const button = signinForm.querySelector('button[type="submit"]');
  const total = Math.max(1, Math.ceil(Number(seconds) || 60));
  loginLockUntil = Date.now() + total * 1000;
  if (loginLockTimer) clearInterval(loginLockTimer);

  let left = total;
  const paint = () => {
    authNote.textContent = "Too many incorrect tries. Try again in " + left + " second" + (left === 1 ? "" : "s") + ".";
  };

  button.disabled = true;
  paint();
  loginLockTimer = setInterval(() => {
    left -= 1;
    if (left <= 0) {
      clearInterval(loginLockTimer);
      loginLockTimer = null;
      loginLockUntil = 0;
      button.disabled = false;
      authNote.textContent = "You can try again now.";
      return;
    }
    paint();
  }, 1000);
}

signinForm.addEventListener("submit", async event => {
  event.preventDefault();

  const emailOk = validateField(signinForm, signinEmail, value => EMAIL_PATTERN.test(value), "Enter a valid email address.");
  const passwordOk = validateField(signinForm, signinPassword, value => value.length >= 1, "Enter your password.");
  if (!emailOk || !passwordOk) return;
  if (Date.now() < loginLockUntil) {
    authNote.textContent = "Too many incorrect tries. Wait for the timer to end.";
    return;
  }
  authNote.textContent = "";

  const button = signinForm.querySelector('button[type="submit"]');
  await submitWithButton(button, "Signing in...", async () => {
    try {
      const data = await api("/api/auth/login", {
        method: "POST",
        body: { email: signinEmail.value.trim().toLowerCase(), password: signinPassword.value },
      });
      loginLockUntil = 0;
      currentUser = data.user;
      userOrders = [];
      signinForm.reset();
      hidePasswords();
      setAuthGate(false);
      if (accountDialog.open) accountDialog.close();
      updateAccountUI();
      loadOrders();
    } catch (error) {
      if (error.status === 429) startLoginLock(error.retryAfter || 60);
      else if (error.status === 401) setFieldError(signinForm, signinPassword, error.message);
      else authNote.textContent = error.message;
    }
  });
});

signupForm.addEventListener("submit", async event => {
  event.preventDefault();

  const name = signupName.value.trim();
  const email = signupEmail.value.trim().toLowerCase();
  const phone = signupPhone.value.trim().replace(/[\s-]/g, "");
  const address = signupAddress.value.trim();
  const password = signupPassword.value;
  const confirmPassword = signupConfirm.value;

  const checks = [
    validateField(signupForm, signupName, () => name.length >= 2, "Enter your full name."),
    validateField(signupForm, signupEmail, () => EMAIL_PATTERN.test(email), "Enter a valid email address."),
    validateField(signupForm, signupPhone, () => !phone || PHONE_PATTERN.test(phone),
      "Enter a valid phone number (09XXXXXXXXX or +639XXXXXXXXX)."),
    validateField(signupForm, signupPassword, () => isStrongPassword(password), PASSWORD_MESSAGE),
    validateField(signupForm, signupConfirm, () => confirmPassword === password, "Passwords do not match."),
  ];
  if (checks.includes(false)) return;
  authNote.textContent = "";

  const button = signupForm.querySelector('button[type="submit"]');
  await submitWithButton(button, "Creating account...", async () => {
    try {
      const data = await api("/api/auth/register", {
        method: "POST",
        body: { name: name, email: email, phone: phone, address: address, password: password, confirmPassword: confirmPassword },
      });
      currentUser = data.user;
      userOrders = [];
      signupForm.reset();
      hidePasswords();
      setAuthGate(false);
      if (accountDialog.open) accountDialog.close();
      updateAccountUI();
      loadOrders();
    } catch (error) {
      if (error.status === 409) setFieldError(signupForm, signupEmail, error.message);
      else authNote.textContent = error.message;
    }
  });
});

signoutBtn.addEventListener("click", async () => {
  try {
    await api("/api/auth/logout", { method: "POST" });
  } catch (error) {
    /* The page still signs out here */
  }
  currentUser = null;
  userOrders = [];
  updateAccountUI();
  setAuthGate(true);
  if (accountDialog.open) accountDialog.close();
  showHomePage();
});

showSignupBtn.addEventListener("click", () => setAuthView("signup"));
showSigninBtn.addEventListener("click", () => setAuthView("signin"));

/* Guests can close the sign-in window and keep looking at the Dog home page. */
profileButton.addEventListener("click", () => {
  authNote.textContent = "";
  updateAccountUI();
  if (!currentUser) {
    openSignIn();
    return;
  }
  if (!accountDialog.open) accountDialog.showModal();
  userOrders = [];
  loadOrders();
});

/* ---------- Profile picture ---------- */
const DEFAULT_PFP = "default-pfp-1.webp";
const PLACEHOLDER_PFP = "Pfp-placeholder.svg";

function userAvatar(user) {
  return user && user.pfp ? user.pfp : DEFAULT_PFP;
}

function updateProfilePictures(user) {
  const src = user ? userAvatar(user) : PLACEHOLDER_PFP;
  profileAvatar.src = src;
  profileButton.setAttribute("aria-label", user ? "Open profile" : "Sign in or register");
  if (user) profileAvatarLarge.src = src;
  avatarPreview.src = src;

  avatarGrid.querySelectorAll("[data-avatar]").forEach(button => {
    button.classList.toggle("is-active", Boolean(user) && button.dataset.avatar === userAvatar(user));
  });
}

async function setUserAvatar(src, message) {
  if (!currentUser) return;
  avatarNote.textContent = "Saving...";
  try {
    const data = await api("/api/auth/me", { method: "PATCH", body: { pfp: src } });
    currentUser = data.user;
    updateAccountUI();
    avatarNote.textContent = message;
    replayPop(profileAvatarLarge, "is-pop");
  } catch (error) {
    avatarNote.textContent = error.message;
  }
}

profileAvatarBtn.addEventListener("click", () => {
  avatarNote.textContent = "";
  avatarDefaults.hidden = true;
  avatarDefaultsBtn.setAttribute("aria-expanded", "false");
  updateProfilePictures(currentUser);
  avatarDialog.showModal();
});

avatarDefaultsBtn.addEventListener("click", () => {
  const show = avatarDefaults.hidden;
  avatarDefaults.hidden = !show;
  avatarDefaultsBtn.setAttribute("aria-expanded", String(show));
});

avatarGrid.addEventListener("click", event => {
  const button = event.target.closest("button[data-avatar]");
  if (!button) return;
  if (button.dataset.avatar === userAvatar(currentUser)) {
    avatarNote.textContent = "This is already your profile picture.";
    return;
  }
  setUserAvatar(button.dataset.avatar, "Profile picture saved.");
});

avatarUploadBtn.addEventListener("click", () => avatarUploadInput.click());

/* Read the chosen photo, crop it to a square and save a small copy */
avatarUploadInput.addEventListener("change", () => {
  const file = avatarUploadInput.files && avatarUploadInput.files[0];
  avatarUploadInput.value = "";
  if (!file) return;

  if (!file.type.startsWith("image/")) {
    avatarNote.textContent = "Choose an image file.";
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const image = new Image();
    image.onload = () => {
      const size = 192;
      const canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      const side = Math.min(image.width, image.height);
      const sx = (image.width - side) / 2;
      const sy = (image.height - side) / 2;
      canvas.getContext("2d").drawImage(image, sx, sy, side, side, 0, 0, size, size);
      setUserAvatar(canvas.toDataURL("image/jpeg", 0.85), "Your profile picture is saved.");
    };
    image.onerror = () => { avatarNote.textContent = "This image cannot be read. Try another file."; };
    image.src = reader.result;
  };
  reader.onerror = () => { avatarNote.textContent = "This file cannot be read. Try again."; };
  reader.readAsDataURL(file);
});

function formatDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
}

function orderCardHtml(order) {
  const cancelBtn = order.status === "Pending"
    ? '<button class="link-btn order-cancel" type="button" data-cancel-order="' + escapeHtml(order.id) + '">Cancel order</button>'
    : "";
  return '<article class="order-card">' +
      "<header><strong>" + escapeHtml(order.id) + "</strong>" +
      '<span class="order-status">' + escapeHtml(order.status) + "</span></header>" +
      '<p class="order-meta">' + escapeHtml(formatDate(order.date)) + " · " +
        escapeHtml(order.delivery) + " · " + escapeHtml(order.payment) + "</p>" +
      itemsSummaryHtml(order.items || []) +
      totalsHtml(order) +
      cancelBtn +
    "</article>";
}

/* Cancel a pending order. The server puts the stock back. */
ordersList.addEventListener("click", async event => {
  const button = event.target.closest("button[data-cancel-order]");
  if (!button) return;
  if (!window.confirm("Cancel this order? The items go back to stock.")) return;

  button.disabled = true;
  try {
    await api("/api/orders/" + encodeURIComponent(button.dataset.cancelOrder) + "/cancel", { method: "POST" });
    await loadProductsFromServer();
    const data = await api("/api/orders");
    userOrders = data.orders || [];
    renderOrders();
  } catch (error) {
    ordersEmpty.hidden = false;
    ordersEmpty.textContent = error.message;
    button.disabled = false;
  }
});

/* ============================================================
   9. ANIMAL VIEWS, SEARCH, FILTERS AND SORTING
   ============================================================ */
const activeAnimal = document.querySelector(".animal-btn.is-active");
const state = {
  animal: activeAnimal ? activeAnimal.dataset.view : "dog",
  category: "all",
  query: "",
  sort: "default",
};

function sortCardsIn(section) {
  const cards = [...section.querySelectorAll(".product-card")];

  cards.sort((a, b) => {
    const pa = productBySku.get(a.dataset.sku);
    const pb = productBySku.get(b.dataset.sku);
    if (!pa || !pb) return 0;
    if (state.sort === "price-asc") return pa.price - pb.price || pa.order - pb.order;
    if (state.sort === "price-desc") return pb.price - pa.price || pa.order - pb.order;
    if (state.sort === "name-asc") return pa.title.localeCompare(pb.title);
    if (state.sort === "name-desc") return pb.title.localeCompare(pa.title);
    return pa.order - pb.order;
  });

  cards.forEach(card => section.appendChild(card));
}

function applyView() {
  animalViews.forEach(view => {
    view.classList.toggle("is-active", view.dataset.view === state.animal);
  });

  const activeView = document.querySelector(".animal-type.is-active");
  if (!activeView) return;

  /* The "no products" message shows at the bottom of the hero banner */
  const hero = activeView.querySelector(".hero-banner");
  if (hero) hero.after(emptyMessage);

  const query = state.query.trim().toLowerCase();
  let visibleCount = 0;

  activeView.querySelectorAll(".filter").forEach(section => {
    sortCardsIn(section);

    const categoryOk = state.category === "all" || section.dataset.view === state.category;
    let sectionCount = 0;

    section.querySelectorAll(".product-card").forEach(card => {
      const product = productBySku.get(card.dataset.sku);
      if (!product) return;
      const text = (product.title + " " + product.categoryName + " " + product.animal).toLowerCase();
      const matches = !query || text.includes(query);
      card.classList.toggle("is-hidden", !matches);
      if (matches) sectionCount += 1;
    });

    const show = categoryOk && sectionCount > 0;
    section.classList.toggle("is-hidden", !show);
    if (show) visibleCount += sectionCount;
  });

  emptyMessage.textContent = query ? "No products match your search." : "No products in this category yet.";
  emptyMessage.style.display = visibleCount ? "none" : "block";
}

/* Guests and signed-out users see the Dog page as the home page. */
function showHomePage() {
  state.animal = "dog";
  state.category = "all";
  state.query = "";
  state.sort = "default";
  searchInput.value = "";
  sortSelect.value = "default";
  animalButtons.forEach(button => button.classList.toggle("is-active", button.dataset.view === "dog"));
  filterButtons.forEach(button => button.classList.toggle("is-active", button.dataset.view === "all"));
  applyView();
}

/* Guests see the Dog home page, but every store control opens the sign-in window. */
const GUEST_BLOCK_SELECTOR = ".store-frame button, .store-frame input, .store-frame select, " +
  ".store-frame textarea, .store-frame a, .store-frame label, .store-frame .product-card, " +
  ".store-frame [role='button']";

function blocksGuest(target) {
  if (currentUser || !(target instanceof Element)) return false;
  if (!target.closest(".store-frame")) return false;
  return Boolean(target.closest(GUEST_BLOCK_SELECTOR));
}

function stopGuestEvent(event) {
  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();
}

document.addEventListener("click", event => {
  if (!blocksGuest(event.target)) return;
  stopGuestEvent(event);
  openSignIn();
}, true);

document.addEventListener("keydown", event => {
  const target = event.target;
  if (!blocksGuest(target)) return;
  if (!(target.matches("input, select, textarea") || event.key === "Enter" || event.key === " ")) return;
  stopGuestEvent(event);
  openSignIn();
}, true);

["input", "change", "submit"].forEach(type => {
  document.addEventListener(type, event => {
    if (!blocksGuest(event.target)) return;
    stopGuestEvent(event);
    openSignIn();
  }, true);
});

document.addEventListener("focusin", event => {
  const target = event.target;
  if (currentUser || !(target instanceof Element)) return;
  if (!target.closest(".store-frame") || !target.matches("input, select, textarea")) return;
  target.blur();
  openSignIn();
});

animalButtons.forEach(button => {
  button.addEventListener("click", () => {
    animalButtons.forEach(item => item.classList.toggle("is-active", item === button));
    state.animal = button.dataset.view;
    applyView();
  });
});

filterButtons.forEach(button => {
  button.addEventListener("click", () => {
    filterButtons.forEach(item => item.classList.toggle("is-active", item === button));
    state.category = button.dataset.view;
    applyView();
  });
});

searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  applyView();
});

sortSelect.addEventListener("change", () => {
  state.sort = sortSelect.value;
  applyView();
});

/* Clear a field error as soon as the user types again */
document.querySelectorAll("form .field-input").forEach(input => {
  input.addEventListener("input", () => {
    const form = input.closest("form");
    if (form) setFieldError(form, input, "");
  });
});

/* Every close button closes its own dialog */
document.querySelectorAll("dialog [data-close]").forEach(button => {
  button.addEventListener("click", () => {
    const dialog = button.closest("dialog");
    if (dialog) dialog.close();
  });
});

/* ============================================================
   START
   ============================================================ */
/* Apply prices and stock from the server to the catalog on the page */
function applyProducts(list) {
  if (!Array.isArray(list)) return;

  list.forEach(item => {
    const product = productBySku.get(item.sku);
    if (!product) return;
    product.title = item.title || product.title;
    product.description = item.description || product.description;
    product.price = Number.isFinite(item.price) ? Math.max(0, item.price) : product.price;
    product.stock = Number.isFinite(item.stock) ? Math.max(0, Math.floor(item.stock)) : 0;
    const priceEl = product.card.querySelector("p");
    if (priceEl) priceEl.textContent = formatMoney(product.price);
  });

  updateStockUI();
  renderPinned();
}

async function loadProductsFromServer() {
  try {
    const data = await api("/api/products");
    apiStatus.hidden = true;
    applyProducts(data.products);
  } catch (error) {
    /* Without the server there is no trusted price or stock data */
    apiStatus.textContent = error.message;
    apiStatus.hidden = false;
    catalog.forEach(product => { product.stock = 0; });
    updateStockUI();
    renderPinned();
  }
}

async function start() {
  updateAccountUI();
  applyView();
  await loadProductsFromServer();
  cart = loadCart();
  promoInput.value = cart.promo;
  renderCart();
  await loadSession();
  setAuthGate(!currentUser);
}

start();
