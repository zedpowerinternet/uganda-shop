const express = require('express');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;
const WHATSAPP_NUMBER = '256769634226';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function hashPassword(pw) {
  return crypto.scryptSync(pw, 'salt', 64).toString('hex');
}

function requireAdmin(req, res, next) {
  const email = req.headers['x-admin-email'];
  const pw = req.headers['x-admin-password'];
  if (!email || !pw) return res.status(401).json({ error: 'Admin credentials required' });
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND role = ?').get(email, 'admin');
  if (!user || user.password_hash !== hashPassword(pw)) {
    return res.status(403).json({ error: 'Invalid admin credentials' });
  }
  next();
}

// --- Health ---
app.get('/api/health', (req, res) => {
  const products = db.prepare('SELECT COUNT(*) as c FROM products').get().c;
  const users = db.prepare('SELECT COUNT(*) as c FROM users').get().c;
  const orders = db.prepare('SELECT COUNT(*) as c FROM orders').get().c;
  res.json({ status: 'ok', products, users, orders, whatsapp: WHATSAPP_NUMBER });
});

// --- Auth ---
app.post('/api/register', (req, res) => {
  const { name, email, phone, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Name, email and password required' });
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (exists) return res.status(409).json({ error: 'Email already registered' });

  const info = db.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, 'customer', ?)
  `).run(name, email, phone || '', hashPassword(password), new Date().toISOString());

  res.json({ ok: true, user: { id: info.lastInsertRowid, name, email, phone } });
});

app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || user.password_hash !== hashPassword(password)) {
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  res.json({ ok: true, user: { id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role } });
});

// --- Products ---
app.get('/api/products', (req, res) => {
  const { category, search, tag } = req.query;
  let rows = db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  if (category) rows = rows.filter(p => p.category === category);
  if (search) {
    const q = search.toLowerCase();
    rows = rows.filter(p => p.name.toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q));
  }
  if (tag === 'new') rows = rows.filter(p => p.is_new);
  if (tag === 'top') rows = rows.filter(p => p.is_top_seller);
  if (tag === 'flash') rows = rows.filter(p => p.is_flash_sale);

  res.json(rows.map(p => ({ ...p, options: JSON.parse(p.options_json || '[]') })));
});

app.get('/api/products/:id', (req, res) => {
  const p = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  res.json({ ...p, options: JSON.parse(p.options_json || '[]') });
});

// --- Orders ---
app.post('/api/orders', (req, res) => {
  const { user_id, customer_name, phone, address, payment_method, items } = req.body;
  if (!items || !items.length) return res.status(400).json({ error: 'Cart is empty' });
  if (!customer_name || !phone) return res.status(400).json({ error: 'Name and phone required' });

  const total = items.reduce((sum, it) => sum + Number(it.price_ugx) * Number(it.qty), 0);
  const info = db.prepare(`
    INSERT INTO orders (user_id, customer_name, phone, address, payment_method, items_json, total_ugx, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
  `).run(user_id || null, customer_name, phone, address || '', payment_method, JSON.stringify(items), total, new Date().toISOString());

  const orderId = info.lastInsertRowid;
  const summary = items.map(it => `${it.qty}x ${it.name}${it.option ? ' ('+it.option+')' : ''} - UGX ${(it.price_ugx * it.qty).toLocaleString()}`).join('%0A');
  const waText = `Hello, I want to order (Order #${orderId}):%0A${summary}%0ATotal: UGX ${total.toLocaleString()}%0AName: ${encodeURIComponent(customer_name)}%0APhone: ${encodeURIComponent(phone)}%0AAddress: ${encodeURIComponent(address || '')}`;
  const whatsappUrl = `https://wa.me/${WHATSAPP_NUMBER}?text=${waText}`;

  res.json({ ok: true, order_id: orderId, total_ugx: total, whatsapp_url: whatsappUrl, momo_number: '+256769634226' });
});

app.get('/api/orders/my', (req, res) => {
  const userId = req.query.user_id;
  if (!userId) return res.status(400).json({ error: 'user_id required' });
  const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC').all(userId);
  res.json(rows.map(o => ({ ...o, items: JSON.parse(o.items_json || '[]') })));
});

// --- Admin ---
app.get('/api/admin/orders', requireAdmin, (req, res) => {
  const rows = db.prepare('SELECT * FROM orders ORDER BY id DESC').all();
  res.json(rows.map(o => ({ ...o, items: JSON.parse(o.items_json || '[]') })));
});

app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
  const { status } = req.body;
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const { name, category, price_ugx, old_price_ugx, image_url, options, is_new, is_top_seller, is_flash_sale, stock, description } = req.body;
  const info = db.prepare(`
    INSERT INTO products (name, category, price_ugx, old_price_ugx, image_url, options_json, is_new, is_top_seller, is_flash_sale, stock, description, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    name, category, Number(price_ugx), Number(old_price_ugx || 0), image_url || '',
    JSON.stringify(options || []), is_new ? 1 : 0, is_top_seller ? 1 : 0, is_flash_sale ? 1 : 0,
    Number(stock || 10), description || '', new Date().toISOString()
  );
  res.json({ ok: true, id: info.lastInsertRowid });
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const { name, category, price_ugx, old_price_ugx, image_url, options, is_new, is_top_seller, is_flash_sale, stock, description } = req.body;
  db.prepare(`
    UPDATE products SET name=?, category=?, price_ugx=?, old_price_ugx=?, image_url=?, options_json=?,
      is_new=?, is_top_seller=?, is_flash_sale=?, stock=?, description=? WHERE id=?
  `).run(
    name, category, Number(price_ugx), Number(old_price_ugx || 0), image_url || '',
    JSON.stringify(options || []), is_new ? 1 : 0, is_top_seller ? 1 : 0, is_flash_sale ? 1 : 0,
    Number(stock || 10), description || '', req.params.id
  );
  res.json({ ok: true });
});

app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

app.listen(PORT, () => console.log(`Shop server running at http://localhost:${PORT}`));
