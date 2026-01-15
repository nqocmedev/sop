
import express from "express";
import cors from "cors";
import morgan from "morgan";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import Database from "better-sqlite3";
import { nanoid } from "nanoid";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));
app.use(morgan("dev"));

// ---- DB ----
const dbPath = path.join(__dirname, "data.sqlite");
const db = new Database(dbPath);
db.pragma("journal_mode = WAL");

function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      balance INTEGER NOT NULL DEFAULT 0,
      role TEXT NOT NULL DEFAULT 'USER',
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      desc TEXT NOT NULL,
      image TEXT NOT NULL,
      isNew INTEGER NOT NULL DEFAULT 0,
      createdAt INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      total INTEGER NOT NULL,
      items_json TEXT NOT NULL,
      status TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      provider TEXT NOT NULL,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,
      createdAt INTEGER NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS wallet_tx (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      type TEXT NOT NULL,         -- TOPUP | PAYMENT | ADJUST
      provider TEXT,
      amount INTEGER NOT NULL,
      status TEXT NOT NULL,       -- PENDING | SUCCESS | FAILED
      meta_json TEXT,
      createdAt INTEGER NOT NULL,
      FOREIGN KEY(userId) REFERENCES users(id)
    );
  `);
}

function seedProductsIfEmpty() {
  const count = db.prepare("SELECT COUNT(1) AS c FROM products").get().c;
  if (count > 0) return;

  const now = Date.now();
  const demo = [
    { name: "UI Kit Premium", price: 199000, desc: "Bộ UI kit tối giản, typography đẹp, chuẩn spacing.", image: "https://picsum.photos/seed/uikit/900/600", isNew: 1, createdAt: now - 1000*60*60*2 },
    { name: "Landing Page Template", price: 299000, desc: "Template landing page tối ưu chuyển đổi, responsive.", image: "https://picsum.photos/seed/landing/900/600", isNew: 1, createdAt: now - 1000*60*60*24 },
    { name: "Admin Dashboard UI", price: 349000, desc: "Dashboard UI sạch, layout rõ ràng, dễ mở rộng.", image: "https://picsum.photos/seed/admin/900/600", isNew: 0, createdAt: now - 1000*60*60*48 },
    { name: "Icon Pack (SVG)", price: 149000, desc: "Bộ icon SVG nhẹ, chuẩn theme, dễ thay màu.", image: "https://picsum.photos/seed/icons/900/600", isNew: 0, createdAt: now - 1000*60*60*72 },
    { name: "Animation Snippets", price: 179000, desc: "Snippet animation mượt (fade/slide/modal/drawer).", image: "https://picsum.photos/seed/anim/900/600", isNew: 1, createdAt: now - 1000*60*60*6 },
    { name: "Portfolio Starter", price: 259000, desc: "Bộ khởi tạo portfolio cá nhân: đẹp, tối ưu SEO.", image: "https://picsum.photos/seed/port/900/600", isNew: 0, createdAt: now - 1000*60*60*120 },
  ];

  const ins = db.prepare(`
    INSERT INTO products (id, name, price, desc, image, isNew, createdAt)
    VALUES (@id, @name, @price, @desc, @image, @isNew, @createdAt)
  `);

  const tx = db.transaction(() => {
    for (const p of demo) {
      ins.run({ id: "p_" + nanoid(10), ...p });
    }
  });
  tx();
}

initDb();
seedProductsIfEmpty();

// ---- Auth helpers ----
function signToken(user) {
  return jwt.sign({ sub: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
}

function authRequired(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Unauthorized" });

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = db.prepare("SELECT id, email, name, balance, role, createdAt FROM users WHERE id = ?").get(payload.sub);
    if (!user) return res.status(401).json({ error: "Unauthorized" });
    req.user = user;
    next();
  } catch {
    return res.status(401).json({ error: "Unauthorized" });
  }
}

// ---- API: Auth ----
app.post("/api/auth/register", (req, res) => {
  const { name, email, password } = req.body || {};
  if (!name || !email || !password) return res.status(400).json({ error: "Missing fields" });
  if (String(password).length < 6) return res.status(400).json({ error: "Password too short" });

  const id = "u_" + nanoid(10);
  const hash = bcrypt.hashSync(String(password), 10);
  const createdAt = Date.now();

  try {
    db.prepare("INSERT INTO users (id, email, name, password_hash, balance, role, createdAt) VALUES (?, ?, ?, ?, 0, 'USER', ?)").run(
      id, String(email).toLowerCase(), String(name), hash, createdAt
    );

    const user = db.prepare("SELECT id, email, name, balance, role, createdAt FROM users WHERE id = ?").get(id);
    return res.json({ token: signToken(user), user });
  } catch (e) {
    if (String(e).includes("UNIQUE")) return res.status(409).json({ error: "Email already exists" });
    return res.status(500).json({ error: "Server error" });
  }
});

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Missing fields" });

  const row = db.prepare("SELECT * FROM users WHERE email = ?").get(String(email).toLowerCase());
  if (!row) return res.status(401).json({ error: "Invalid credentials" });

  const ok = bcrypt.compareSync(String(password), row.password_hash);
  if (!ok) return res.status(401).json({ error: "Invalid credentials" });

  const user = { id: row.id, email: row.email, name: row.name, balance: row.balance, role: row.role, createdAt: row.createdAt };
  return res.json({ token: signToken(user), user });
});

app.get("/api/me", authRequired, (req, res) => {
  return res.json(req.user);
});

// ---- API: Products (public) ----
app.get("/api/products", (req, res) => {
  const rows = db.prepare("SELECT id, name, price, desc, image, isNew, createdAt FROM products ORDER BY createdAt DESC").all();
  const out = rows.map(r => ({ ...r, isNew: !!r.isNew }));
  return res.json(out);
});

// ---- API: Wallet transactions ----
app.get("/api/wallet/transactions", authRequired, (req, res) => {
  const rows = db.prepare(`
    SELECT id, type, provider, amount, status, meta_json, createdAt
    FROM wallet_tx
    WHERE userId = ?
    ORDER BY createdAt DESC
    LIMIT 50
  `).all(req.user.id);

  const tx = rows.map(r => ({
    id: r.id,
    type: r.type,
    provider: r.provider,
    amount: r.amount,
    status: r.status,
    meta: r.meta_json ? JSON.parse(r.meta_json) : null,
    createdAt: r.createdAt
  }));

  return res.json({ transactions: tx });
});

// ---- API: Top-up (demo safe flow) ----
// Create a pending payment intent
app.post("/api/payments/topup/create", authRequired, (req, res) => {
  const { provider, amount } = req.body || {};
  const amt = Number(amount);
  if (!provider) return res.status(400).json({ error: "Missing provider" });
  if (!Number.isFinite(amt) || amt < 1000) return res.status(400).json({ error: "Invalid amount" });

  const paymentId = "pay_" + nanoid(12);
  const now = Date.now();

  db.prepare("INSERT INTO payments (id, userId, provider, amount, status, createdAt) VALUES (?, ?, ?, ?, 'PENDING', ?)").run(
    paymentId, req.user.id, String(provider), Math.floor(amt), now
  );

  db.prepare("INSERT INTO wallet_tx (id, userId, type, provider, amount, status, meta_json, createdAt) VALUES (?, ?, 'TOPUP', ?, ?, 'PENDING', ?, ?)").run(
    "tx_" + nanoid(12),
    req.user.id,
    String(provider),
    Math.floor(amt),
    JSON.stringify({ paymentId }),
    now
  );

  // In a real integration: return checkout URL / QR payload.
  return res.json({
    paymentId,
    message: `Đã tạo giao dịch nạp ${Math.floor(amt).toLocaleString("vi-VN")} ₫ qua ${String(provider)} (demo).`
  });
});

// Confirm a payment (demo) - in production, this must be done by webhook/IPN from provider
app.post("/api/payments/topup/confirm", authRequired, (req, res) => {
  const { paymentId } = req.body || {};
  if (!paymentId) return res.status(400).json({ error: "Missing paymentId" });

  const pay = db.prepare("SELECT * FROM payments WHERE id = ? AND userId = ?").get(String(paymentId), req.user.id);
  if (!pay) return res.status(404).json({ error: "Payment not found" });
  if (pay.status !== "PENDING") return res.status(409).json({ error: "Payment already processed" });

  const now = Date.now();

  const tx = db.transaction(() => {
    db.prepare("UPDATE payments SET status = 'SUCCESS' WHERE id = ?").run(pay.id);

    // set wallet_tx PENDING->SUCCESS for that payment
    db.prepare(`
      UPDATE wallet_tx
      SET status = 'SUCCESS'
      WHERE userId = ? AND type = 'TOPUP' AND status = 'PENDING'
        AND json_extract(meta_json, '$.paymentId') = ?
    `).run(req.user.id, pay.id);

    db.prepare("UPDATE users SET balance = balance + ? WHERE id = ?").run(pay.amount, req.user.id);

    // optional: add a SUCCESS record for audit (kept simple)
  });

  tx();

  const user = db.prepare("SELECT id, email, name, balance, role, createdAt FROM users WHERE id = ?").get(req.user.id);
  return res.json({ user });
});

// ---- API: Checkout ----
app.post("/api/orders/checkout", authRequired, (req, res) => {
  const items = Array.isArray(req.body?.items) ? req.body.items : [];
  if (!items.length) return res.status(400).json({ error: "Cart is empty" });

  // Validate items and compute total
  let total = 0;
  const normalized = [];
  for (const it of items) {
    const pid = String(it.productId || "");
    const qty = Math.floor(Number(it.qty || 0));
    if (!pid || !Number.isFinite(qty) || qty < 1 || qty > 999) return res.status(400).json({ error: "Invalid cart items" });

    const p = db.prepare("SELECT id, name, price FROM products WHERE id = ?").get(pid);
    if (!p) return res.status(400).json({ error: "Invalid product" });

    total += Number(p.price) * qty;
    normalized.push({ productId: p.id, name: p.name, price: p.price, qty });
  }

  const userNow = db.prepare("SELECT balance FROM users WHERE id = ?").get(req.user.id);
  if (!userNow || userNow.balance < total) return res.status(409).json({ error: "Insufficient balance" });

  const orderId = "ord_" + nanoid(12);
  const now = Date.now();

  const tx = db.transaction(() => {
    // Deduct balance
    db.prepare("UPDATE users SET balance = balance - ? WHERE id = ?").run(total, req.user.id);

    // Insert order
    db.prepare("INSERT INTO orders (id, userId, total, items_json, status, createdAt) VALUES (?, ?, ?, ?, 'PAID', ?)").run(
      orderId, req.user.id, total, JSON.stringify(normalized), now
    );

    // Wallet transaction
    db.prepare("INSERT INTO wallet_tx (id, userId, type, provider, amount, status, meta_json, createdAt) VALUES (?, ?, 'PAYMENT', 'wallet', ?, 'SUCCESS', ?, ?)").run(
      "tx_" + nanoid(12),
      req.user.id,
      total,
      JSON.stringify({ orderId }),
      now
    );
  });
  tx();

  const user = db.prepare("SELECT id, email, name, balance, role, createdAt FROM users WHERE id = ?").get(req.user.id);
  const order = db.prepare("SELECT id, total, status, createdAt FROM orders WHERE id = ?").get(orderId);
  return res.json({ order, user });
});

// ---- Static files ----
const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir));

// SPA fallback
app.get("*", (req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.listen(PORT, () => {
  console.log(`TVNQ Shop Pro running on http://localhost:${PORT}`);
});
