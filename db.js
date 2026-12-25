const crypto = require('crypto');

let db;

if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) {
  const { connect } = require('@tursodatabase/serverless');
  db = connect({
    url: process.env.TURSO_DATABASE_URL,
    authToken: process.env.TURSO_AUTH_TOKEN
  });
  console.log('[db] connected to Turso cloud database');
} else {
  const { DatabaseSync } = require('node:sqlite');
  db = new DatabaseSync('shop.db');
  console.log('[db] using local shop.db');
}

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    email TEXT UNIQUE,
    phone TEXT,
    password_hash TEXT,
    role TEXT DEFAULT 'customer',
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT,
    category TEXT,
    price_ugx INTEGER,
    old_price_ugx INTEGER,
    image_url TEXT,
    options_json TEXT DEFAULT '[]',
    is_new INTEGER DEFAULT 0,
    is_top_seller INTEGER DEFAULT 0,
    is_flash_sale INTEGER DEFAULT 0,
    stock INTEGER DEFAULT 10,
    description TEXT,
    created_at TEXT
  );

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    customer_name TEXT,
    phone TEXT,
    address TEXT,
    payment_method TEXT,
    items_json TEXT,
    total_ugx INTEGER,
    status TEXT DEFAULT 'pending',
    created_at TEXT
  );
`);

// Create admin account if missing
const adminEmail = 'zedpowerinternet@gmail.com';
const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(adminEmail);
if (!existing) {
  const hash = crypto.scryptSync('admin123', 'salt', 64).toString('hex');
  db.prepare(`
    INSERT INTO users (name, email, phone, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run('Admin', adminEmail, '+256769634226', hash, 'admin', new Date().toISOString());
  console.log('[seed] admin account created (default password: admin123)');
}

// Seed sample catalog if empty
const count = db.prepare('SELECT COUNT(*) as c FROM products').get().c;
if (count === 0) {
  const seedProducts = [
    ['Casio Edifice Solar Chronograph', 'Watches', 150000, 180000, 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=500', '[]', 0, 1, 0, 12, 'Solar-powered chronograph watch with black dial and leather strap.'],
    ['Casio G-Shock DW-5600MNC', 'Watches', 130000, 165000, 'https://images.unsplash.com/photo-1547996160-81dfa63595aa?w=500', '[]', 0, 1, 1, 8, 'Classic digital G-Shock with fabric strap.'],
    ['Nike Bailleli White Black Sneakers', 'Shoes', 170000, 0, 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=500', '["39","40","41","42","43","44"]', 0, 0, 0, 15, 'Chunky casual sneakers.'],
    ['New Balance 1000 Retro Grey Silver', 'Shoes', 170000, 0, 'https://images.unsplash.com/photo-1608231387042-66d1773070a5?w=500', '["40","41","42","43","44"]', 1, 0, 0, 10, 'Running sneakers grey silver.'],
    ['Coyote Tan Tactical Combat Boots', 'Shoes', 200000, 0, 'https://images.unsplash.com/photo-1544966503-7cc5ac882d5f?w=500', '["40","41","42","43","44"]', 0, 0, 0, 9, '8-inch high-top tactical combat boots.'],
    ['High-Top Desert Tactical Jungle Boots', 'Shoes', 185000, 0, 'https://images.unsplash.com/photo-1520639888713-7851133b1ed0?w=500', '["40","41","42","43","44"]', 0, 0, 0, 9, 'Tan sand jungle boots.'],
    ['Samsung 43" Smart LED TV', 'Electronics', 850000, 950000, 'https://images.unsplash.com/photo-1593359677879-a4bb92f829d1?w=500', '[]', 0, 1, 1, 6, 'Full HD Smart TV with built-in Wi-Fi.'],
    ['Hisense 10kg Washing Machine', 'Appliances', 1100000, 1250000, 'https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?w=500', '[]', 0, 0, 0, 4, 'Front-load washing machine.'],
    ['Solar Panel 200W + Inverter Kit', 'Solar', 620000, 700000, 'https://images.unsplash.com/photo-1509391366360-2e959784a276?w=500', '[]', 1, 1, 0, 7, 'Portable solar panel with inverter.']
  ];

  const insert = db.prepare(`
    INSERT INTO products (
      name, category, price_ugx, old_price_ugx, image_url,
      options_json, is_new, is_top_seller, is_flash_sale, stock, description, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const p of seedProducts) insert.run(...p, new Date().toISOString());
  console.log('[seed] sample UGX catalog inserted:', seedProducts.length);
}

module.exports = db;
