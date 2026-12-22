/* ============================================================
   server.js — Pawzi & Co. store server
   Node.js built-ins only. Data stays in local .json files:
     data/products.json  catalog, prices in centavos, stock
     data/accounts.json  account info with salted password hashes
     data/orders.json    orders with item snapshots
   Run: node server.js    then open http://127.0.0.1:4321
   ============================================================ */
const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const ACCOUNTS_FILE = path.join(DATA_DIR, "accounts.json");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
/* Render sets RENDER and PORT. Locally the server uses 127.0.0.1:4321. */
const ON_RENDER = Boolean(process.env.RENDER);
const PORT = Number(process.env.PORT) || 4321;
const HOST = ON_RENDER ? "0.0.0.0" : "127.0.0.1";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^(09\d{9}|\+639\d{9})$/;
const PASSWORD_MESSAGE = "Use at least 6 characters with letters, numbers and symbols.";

/* A password needs letters, numbers and symbols, and no spaces. */
function isStrongPassword(value) {
  if (typeof value !== "string" || value.length < 6 || value.length > 100) return false;
  if (/\s/.test(value)) return false;
  return /[A-Za-z]/.test(value) && /[0-9]/.test(value) && /[^A-Za-z0-9\s]/.test(value);
}
const DEMO_STOCK = 25;             /* starting units when a product has no baseStock */
const MAX_BODY = 400 * 1024;      /* bytes */
const SESSION_HOURS = 24;

/* Same rules as the page. The server is the authority for prices and stock. */
const VARIANTS = {
  "Single": 1,
  "Bundle of 2 (save 10%)": 2,
};
const PROMO_CODE = "4MYBUDDY";
const PROMO_RATE = 0.2;
const DELIVERY = {
  standard: { name: "Standard delivery (2-4 days)", fee: 7900, freeOver: 150000 },
  express: { name: "Express delivery (1-2 days)", fee: 14900, freeOver: null },
  pickup: { name: "Store pickup", fee: 0, freeOver: null },
};
const PAYMENTS = ["Cash on Delivery", "GCash (simulated)", "Card (simulated)"];

/* ---------- JSON file helpers ---------- */
function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return fallback;
  }
}

/* Write a temp file first, then rename it. A crash cannot leave a half file. */
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + ".tmp";
  fs.writeFileSync(temp, JSON.stringify(value, null, 2));
  fs.renameSync(temp, file);
}

function loadProducts() {
  const list = readJson(PRODUCTS_FILE, []);
  if (!Array.isArray(list)) return [];
  return list.filter(item => item && typeof item.sku === "string").map(item => {
    item.price = Number.isFinite(item.price) && item.price >= 0 ? Math.round(item.price) : 0;
    item.stock = Number.isFinite(item.stock) && item.stock >= 0 ? Math.floor(item.stock) : 0;
    return item;
  });
}

function saveProducts(products) { writeJson(PRODUCTS_FILE, products); }

function loadAccounts() {
  const data = readJson(ACCOUNTS_FILE, { users: [] });
  const users = Array.isArray(data) ? data : data.users;
  return Array.isArray(users) ? users : [];
}

function saveAccounts(users) { writeJson(ACCOUNTS_FILE, { users: users }); }

function loadOrders() {
  const orders = readJson(ORDERS_FILE, []);
  return Array.isArray(orders) ? orders : [];
}

function saveOrders(orders) { writeJson(ORDERS_FILE, orders); }

function publicUser(user) {
  return {
    name: user.name,
    email: user.email,
    phone: user.phone || "",
    address: user.address || "",
    pfp: user.pfp || "",
  };
}

/* ---------- Passwords: salted scrypt hash, never the plain password ---------- */
function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function checkPassword(password, user) {
  const attempt = Buffer.from(hashPassword(password, String(user.salt || "")), "hex");
  const saved = Buffer.from(String(user.passwordHash || ""), "hex");
  return attempt.length === saved.length && crypto.timingSafeEqual(attempt, saved);
}

/* ---------- Login tries: 3 wrong passwords lock an email for 1 minute ---------- */
const MAX_LOGIN_TRIES = 3;
const LOGIN_LOCK_MS = 60 * 1000;
const loginAttempts = new Map();

function loginRecord(email) {
  const now = Date.now();
  let record = loginAttempts.get(email);
  if (!record) {
    record = { fails: 0, lockedUntil: 0 };
    loginAttempts.set(email, record);
  }
  if (record.lockedUntil && record.lockedUntil <= now) {
    record.fails = 0;
    record.lockedUntil = 0;
  }
  return record;
}

/* ---------- Sessions: a random token in an HttpOnly cookie ---------- */
const sessions = new Map();

function createSession(email) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, { email: email, expires: Date.now() + SESSION_HOURS * 3600 * 1000 });
  return token;
}

function sessionToken(req) {
  const cookies = String(req.headers.cookie || "").split(";");
  for (const part of cookies) {
    const pieces = part.trim().split("=");
    if (pieces[0] === "pawzi_session") return pieces.slice(1).join("=");
  }
  return "";
}

function currentUser(req) {
  const token = sessionToken(req);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expires < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return loadAccounts().find(user => user.email === session.email) || null;
}

function cookieHeader(token) {
  return "pawzi_session=" + token + "; HttpOnly; SameSite=Lax; Path=/; Max-Age=" + SESSION_HOURS * 3600;
}

/* ---------- HTTP helpers ---------- */
function sendJson(res, status, value, extraHeaders) {
  const headers = Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  }, extraHeaders || {});
  res.writeHead(status, headers);
  res.end(JSON.stringify(value));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("The request is too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (error) {
        reject(Object.assign(new Error("The request is not valid JSON."), { status: 400 }));
      }
    });
    req.on("error", () => reject(Object.assign(new Error("The request failed."), { status: 400 })));
  });
}

/* ---------- Business rules ---------- */
function variantPrice(product, variantName) {
  const units = VARIANTS[variantName];
  const factor = units > 1 ? 0.9 : 1;      /* bundle saves 10% */
  return Math.round(product.price * units * factor);
}

function deliveryFee(method, subtotal) {
  const delivery = DELIVERY[method];
  if (!delivery || delivery.fee === 0) return 0;
  if (delivery.freeOver && subtotal >= delivery.freeOver) return 0;
  return delivery.fee;
}

function makeOrderId(now, orders) {
  const date = String(now.getFullYear()) +
    String(now.getMonth() + 1).padStart(2, "0") +
    String(now.getDate()).padStart(2, "0");
  let id = "";
  do {
    id = "PM-" + date + "-" + crypto.randomBytes(3).toString("hex").toUpperCase();
  } while (orders.some(order => order.id === id));
  return id;
}

/* ---------- API routes ---------- */
async function handleApi(req, res, pathname) {
  const method = req.method;

  if (pathname === "/api/products" && method === "GET") {
    return sendJson(res, 200, { products: loadProducts() });
  }

  if (pathname === "/api/auth/register" && method === "POST") {
    const body = await readBody(req);
    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const phone = String(body.phone || "").trim().replace(/[\s-]/g, "");
    const address = String(body.address || "").trim();
    const password = String(body.password || "");
    const confirmPassword = String(body.confirmPassword || "");

    if (name.length < 2 || name.length > 80) return sendJson(res, 400, { error: "Enter your full name." });
    if (!EMAIL_PATTERN.test(email) || email.length > 120) return sendJson(res, 400, { error: "Enter a valid email address." });
    if (phone && !PHONE_PATTERN.test(phone)) return sendJson(res, 400, { error: "Enter a valid phone number (09XXXXXXXXX or +639XXXXXXXXX)." });
    if (address.length > 300) return sendJson(res, 400, { error: "The address is too long." });
    if (!isStrongPassword(password)) return sendJson(res, 400, { error: PASSWORD_MESSAGE });
    if (confirmPassword !== password) return sendJson(res, 400, { error: "Passwords do not match." });

    const users = loadAccounts();
    if (users.some(user => user.email === email)) {
      return sendJson(res, 409, { error: "This email already has an account. Sign in instead." });
    }

    const salt = crypto.randomBytes(16).toString("hex");
    const user = {
      id: crypto.randomUUID(),
      name: name,
      email: email,
      phone: phone,
      address: address,
      pfp: "",
      role: "customer",
      salt: salt,
      passwordHash: hashPassword(password, salt),
      createdAt: new Date().toISOString(),
    };
    users.push(user);
    saveAccounts(users);

    const token = createSession(email);
    return sendJson(res, 201, { user: publicUser(user) }, { "Set-Cookie": cookieHeader(token) });
  }

  if (pathname === "/api/auth/login" && method === "POST") {
    const body = await readBody(req);
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const now = Date.now();
    const record = loginRecord(email);

    if (record.lockedUntil > now) {
      const wait = Math.ceil((record.lockedUntil - now) / 1000);
      return sendJson(res, 429, {
        error: "Too many incorrect tries. Try again in " + wait + " seconds.",
        retryAfter: wait,
      });
    }

    const user = loadAccounts().find(item => item.email === email);

    if (!user || !checkPassword(password, user)) {
      record.fails += 1;
      if (record.fails >= MAX_LOGIN_TRIES) {
        record.fails = 0;
        record.lockedUntil = now + LOGIN_LOCK_MS;
        return sendJson(res, 429, {
          error: "Too many incorrect tries. Try again in 60 seconds.",
          retryAfter: 60,
        });
      }
      const left = MAX_LOGIN_TRIES - record.fails;
      return sendJson(res, 401, {
        error: "Email or password is not correct. " + left + " " + (left === 1 ? "try" : "tries") + " left.",
      });
    }

    loginAttempts.delete(email);
    const token = createSession(user.email);
    return sendJson(res, 200, { user: publicUser(user) }, { "Set-Cookie": cookieHeader(token) });
  }

  if (pathname === "/api/auth/logout" && method === "POST") {
    const token = sessionToken(req);
    if (token) sessions.delete(token);
    return sendJson(res, 200, { ok: true }, { "Set-Cookie": "pawzi_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0" });
  }

  if (pathname === "/api/auth/me" && method === "GET") {
    /* A guest gets user: null. Orders and profile changes still need a session. */
    const user = currentUser(req);
    return sendJson(res, 200, { user: user ? publicUser(user) : null });
  }

  if (pathname === "/api/auth/me" && method === "PATCH") {
    const user = currentUser(req);
    if (!user) return sendJson(res, 401, { error: "Please sign in first." });

    const body = await readBody(req);
    const pfp = String(body.pfp || "");
    const isDefault = /^default-pfp-[1-5]\.(webp|svg)$/.test(pfp);
    const isUpload = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(pfp) && pfp.length <= 300000;
    if (!isDefault && !isUpload) return sendJson(res, 400, { error: "This is not a valid picture." });

    const users = loadAccounts();
    const saved = users.find(item => item.email === user.email);
    if (!saved) return sendJson(res, 401, { error: "Please sign in first." });
    saved.pfp = pfp;
    saveAccounts(users);
    return sendJson(res, 200, { user: publicUser(saved) });
  }

  if (pathname === "/api/orders" && method === "GET") {
    const user = currentUser(req);
    if (!user) return sendJson(res, 401, { error: "Please sign in first." });
    const orders = loadOrders()
      .filter(order => order.accountEmail === user.email)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
    return sendJson(res, 200, { orders: orders });
  }

  if (pathname === "/api/orders" && method === "POST") {
    const body = await readBody(req);
    const customer = body.customer || {};
    const name = String(customer.name || "").trim();
    const email = String(customer.email || "").trim().toLowerCase();
    const phone = String(customer.phone || "").trim().replace(/[\s-]/g, "");
    const address = String(customer.address || "").trim();

    if (name.length < 2 || name.length > 80) return sendJson(res, 400, { error: "Enter your full name." });
    if (!EMAIL_PATTERN.test(email)) return sendJson(res, 400, { error: "Enter a valid email address." });
    if (!PHONE_PATTERN.test(phone)) return sendJson(res, 400, { error: "Enter a valid phone number (09XXXXXXXXX or +639XXXXXXXXX)." });
    if (address.length < 8 || address.length > 300) return sendJson(res, 400, { error: "Enter your complete shipping address." });
    if (!DELIVERY[body.delivery]) return sendJson(res, 400, { error: "Choose a valid delivery method." });
    const payment = String(body.payment || "");
    if (!PAYMENTS.includes(payment)) return sendJson(res, 400, { error: "Choose a valid payment method." });

    const promo = String(body.promo || "").toUpperCase() === PROMO_CODE ? PROMO_CODE : "";
    const rawItems = Array.isArray(body.items) ? body.items : [];
    if (!rawItems.length || rawItems.length > 100) {
      return sendJson(res, 400, { error: "Your cart is empty. Add a product first." });
    }

    const products = loadProducts();
    const bySku = new Map(products.map(product => [product.sku, product]));
    const items = [];
    const needed = new Map();      /* sku -> total units in this order */

    for (const raw of rawItems) {
      const sku = String(raw && raw.sku || "");
      const variantName = String(raw && raw.variant || "");
      const qty = Number(raw && raw.qty);
      const product = bySku.get(sku);

      if (!product) return sendJson(res, 400, { error: "One item in your cart is no longer sold. Remove it and try again." });
      if (!VARIANTS[variantName]) return sendJson(res, 400, { error: "Choose a valid option for " + product.title + "." });
      if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
        return sendJson(res, 400, { error: "Quantities must be whole numbers of 1 or more." });
      }

      const units = VARIANTS[variantName];
      const unitPrice = variantPrice(product, variantName);
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        return sendJson(res, 400, { error: "This product has a price problem. Try again later." });
      }

      needed.set(sku, (needed.get(sku) || 0) + qty * units);
      items.push({
        sku: sku,
        title: product.title,
        variant: variantName,
        units: units,
        qty: qty,
        unitPrice: unitPrice,
        lineTotal: unitPrice * qty,
        image: product.image,
      });
    }

    for (const [sku, unitsNeeded] of needed) {
      const product = bySku.get(sku);
      if (unitsNeeded > product.stock) {
        const message = product.stock === 0
          ? product.title + " is out of stock."
          : "Not enough stock for " + product.title + ". Only " + product.stock + " left in stock.";
        return sendJson(res, 409, { error: message, products: products });
      }
    }

    let subtotal = 0;
    items.forEach(item => { subtotal += item.lineTotal; });
    const discount = promo === PROMO_CODE ? Math.round(subtotal * PROMO_RATE) : 0;
    const shipping = deliveryFee(body.delivery, subtotal);
    const total = subtotal - discount + shipping;

    /* Take the stock and save before anything else. No await in this block,
       so two orders cannot see the same stock. */
    for (const [sku, unitsNeeded] of needed) {
      const product = bySku.get(sku);
      product.stock = product.stock - unitsNeeded;
    }
    saveProducts(products);

    const now = new Date();
    const user = currentUser(req);
    const orders = loadOrders();
    const order = {
      id: makeOrderId(now, orders),
      date: now.toISOString(),
      status: "Pending",
      accountEmail: user ? user.email : null,
      customer: { name: name, email: email, phone: phone, address: address },
      delivery: DELIVERY[body.delivery].name,
      payment: payment,
      promo: promo,
      items: items,
      subtotal: subtotal,
      discount: discount,
      shipping: shipping,
      total: total,
    };
    orders.push(order);
    saveOrders(orders);

    /* Save the shipping details on the signed-in account */
    if (user) {
      const users = loadAccounts();
      const saved = users.find(item => item.email === user.email);
      if (saved) {
        saved.phone = phone;
        saved.address = address;
        saveAccounts(users);
      }
    }

    return sendJson(res, 201, { order: order, products: products });
  }

  const cancelMatch = pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/);
  if (cancelMatch && method === "POST") {
    const user = currentUser(req);
    if (!user) return sendJson(res, 401, { error: "Please sign in first." });

    let orderId = "";
    try { orderId = decodeURIComponent(cancelMatch[1]); } catch (error) { orderId = cancelMatch[1]; }

    const orders = loadOrders();
    const order = orders.find(item => item.id === orderId);
    if (!order || order.accountEmail !== user.email) return sendJson(res, 404, { error: "Order not found." });
    if (order.status !== "Pending") return sendJson(res, 409, { error: "Only pending orders can be cancelled." });

    order.status = "Cancelled";
    const products = loadProducts();
    const bySku = new Map(products.map(product => [product.sku, product]));
    (order.items || []).forEach(item => {
      const product = bySku.get(item.sku);
      if (product) product.stock += (item.units || 1) * item.qty;
    });
    saveProducts(products);
    saveOrders(orders);

    return sendJson(res, 200, { order: order, products: products });
  }

  return sendJson(res, 404, { error: "Not found." });
}

/* ---------- Static files ---------- */
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

function notFound(res) {
  res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Not found");
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (error) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad request");
    return;
  }

  if (rel === "/") rel = "/Index.html";
  /* Data files, the server code and hidden folders are never sent to the browser */
  if (/^\/(data|server\.js|README\.md|tools|Guidelines)(\/|$)/i.test(rel) || rel.includes("/.")) {
    return notFound(res);
  }

  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT + path.sep)) return notFound(res);

  const type = MIME[path.extname(file).toLowerCase()];
  if (!type) return notFound(res);

  fs.readFile(file, (error, data) => {
    if (error) return notFound(res);
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(data);
  });
}

/* ---------- Server ---------- */
const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, "http://" + HOST + ":" + PORT);
  } catch (error) {
    res.writeHead(400);
    res.end();
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    handleApi(req, res, url.pathname).catch(error => {
      const status = error.status || 500;
      if (res.headersSent) return;
      if (status === 500) console.error(error);
      sendJson(res, status, { error: status === 500 ? "Something went wrong on the server." : error.message });
    });
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method not allowed");
    return;
  }
  serveStatic(req, res, url.pathname);
});

server.on("error", (error) => {
  if (error && error.code === "EADDRINUSE") {
    console.error("Port " + PORT + " is already in use. Close the other Pawzi & Co. server window and try again.");
  } else {
    console.error(error);
  }
  process.exit(1);
});

/* Demo only: every product goes back to its starting stock when the server starts.
   baseStock is the saved starting value. A low stock item that sold out goes back
   to its low stock number. An out of stock item stays at 0. */
function resetDemoStock() {
  const products = loadProducts();
  if (!products.length) return;
  products.forEach(product => {
    const base = Number.isFinite(product.baseStock) && product.baseStock >= 0
      ? Math.floor(product.baseStock)
      : DEMO_STOCK;
    product.stock = base;
  });
  saveProducts(products);
}

resetDemoStock();

server.listen(PORT, HOST, () => {
  console.log("Pawzi & Co. server is running at http://" + HOST + ":" + PORT);
  if (ON_RENDER) console.log("Render mode: listening on 0.0.0.0 with port " + PORT + ".");
  console.log("Demo stock reset: every product is back at its starting stock.");
  console.log("Data files are in " + DATA_DIR);
});
