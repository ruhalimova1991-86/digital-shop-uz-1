
'use strict';

const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

// ===================================
// 1. DATABASE
// ===================================

const dbPath = process.env.DB_PATH ||
  path.join(__dirname, 'database.sqlite');

const resolvedDbPath = path.resolve(dbPath);

fs.mkdirSync(path.dirname(resolvedDbPath), {
  recursive: true
});

const db = new Database(resolvedDbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = NORMAL');

function now() {
  return Math.floor(Date.now() / 1000);
}

// ===================================
// 2. YORDAMCHI FUNKSIYALAR
// ===================================

function tableExists(name) {
  return !!db.prepare(`
    SELECT 1
    FROM sqlite_master
    WHERE type = 'table' AND name = ?
  `).get(name);
}

function ensureColumn(table, column, definition) {
  if (
    !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(table) ||
    !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(column)
  ) {
    throw new Error('Noto‘g‘ri SQL jadval yoki ustun nomi');
  }

  if (!tableExists(table)) return;

  const columns = db.prepare(
    `PRAGMA table_info("${table}")`
  ).all();

  if (!columns.some(item => item.name === column)) {
    db.exec(`
      ALTER TABLE "${table}"
      ADD COLUMN "${column}" ${definition}
    `);
  }
}

// ===================================
// 3. ASOSIY JADVALLAR
// ===================================

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  user_id INTEGER PRIMARY KEY,
  username TEXT DEFAULT '',
  first_name TEXT DEFAULT '',
  last_name TEXT DEFAULT '',
  tier TEXT DEFAULT 'free',
  tier_until INTEGER DEFAULT 0,
  tier_expires_at INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT 0,
  last_seen INTEGER DEFAULT 0,
  blocked INTEGER DEFAULT 0,
  referred_by INTEGER
);

CREATE TABLE IF NOT EXISTS orders (
  order_no INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  customer_name TEXT DEFAULT '',
  username TEXT DEFAULT '',
  type TEXT DEFAULT '',
  details TEXT DEFAULT '',
  budget INTEGER DEFAULT 0,
  contact TEXT DEFAULT '',
  payment_status TEXT DEFAULT 'unpaid',
  order_status TEXT DEFAULT 'new',
  status TEXT DEFAULT 'new',
  delivery_note TEXT DEFAULT '',
  created_at INTEGER DEFAULT 0,
  updated_at INTEGER DEFAULT 0,
  source_fragment TEXT DEFAULT '',
  payment_file_id TEXT DEFAULT '',
  quoted_price INTEGER DEFAULT 0,
  quote_status TEXT DEFAULT 'not_sent',
  active_quote_id INTEGER DEFAULT 0,
  ai_estimated_price INTEGER DEFAULT 0,
  ai_complexity TEXT DEFAULT '',
  ai_reasoning TEXT DEFAULT '',
  price INTEGER DEFAULT 0,
  price_status TEXT DEFAULT 'not_sent',
  admin_note TEXT DEFAULT '',
  service_key TEXT DEFAULT '',
  service_name TEXT DEFAULT '',
  base_price INTEGER DEFAULT 0,
  agreed_price INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  user_id INTEGER PRIMARY KEY,
  state TEXT NOT NULL,
  payload TEXT DEFAULT '{}',
  updated_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  provider TEXT DEFAULT 'unknown',
  model TEXT DEFAULT 'unknown',
  tier TEXT DEFAULT 'free',
  created_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  tier TEXT NOT NULL,
  amount INTEGER NOT NULL DEFAULT 0,
  purpose TEXT DEFAULT 'subscription',
  status TEXT DEFAULT 'pending',
  receipt_file_id TEXT DEFAULT '',
  file_id TEXT DEFAULT '',
  created_at INTEGER DEFAULT 0,
  approved_at INTEGER DEFAULT 0,
  reviewed_at INTEGER DEFAULT 0,
  order_no INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  referrer_id INTEGER NOT NULL,
  referred_id INTEGER NOT NULL UNIQUE,
  created_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS order_price_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  price INTEGER DEFAULT 0,
  status TEXT DEFAULT '',
  admin_id INTEGER DEFAULT 0,
  ai_estimate INTEGER DEFAULT 0,
  reason TEXT DEFAULT '',
  created_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS service_prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  service_key TEXT NOT NULL UNIQUE,
  service_name TEXT NOT NULL,
  description TEXT DEFAULT '',
  price INTEGER NOT NULL DEFAULT 0,
  currency TEXT DEFAULT 'UZS',
  active INTEGER DEFAULT 1,
  updated_at INTEGER DEFAULT 0,
  created_at INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS order_negotiations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  sender_id INTEGER NOT NULL,
  sender_role TEXT NOT NULL,
  message TEXT DEFAULT '',
  offered_price INTEGER DEFAULT 0,
  status TEXT DEFAULT 'pending',
  created_at INTEGER DEFAULT 0
);

-- Karta ma'lumotlari uchun yangi jadval
CREATE TABLE IF NOT EXISTS bot_settings (
  setting_key TEXT PRIMARY KEY,
  setting_value TEXT NOT NULL,
  updated_at INTEGER DEFAULT 0
);
`);

// ===================================
// 4. MIGRATSIYALAR
// ===================================

const migrations = {
  users: {
    username: "TEXT DEFAULT ''",
    first_name: "TEXT DEFAULT ''",
    last_name: "TEXT DEFAULT ''",
    tier: "TEXT DEFAULT 'free'",
    tier_until: 'INTEGER DEFAULT 0',
    tier_expires_at: 'INTEGER DEFAULT 0',
    created_at: 'INTEGER DEFAULT 0',
    last_seen: 'INTEGER DEFAULT 0',
    blocked: 'INTEGER DEFAULT 0',
    referred_by: 'INTEGER'
  },

  orders: {
    customer_name: "TEXT DEFAULT ''",
    username: "TEXT DEFAULT ''",
    type: "TEXT DEFAULT ''",
    details: "TEXT DEFAULT ''",
    budget: 'INTEGER DEFAULT 0',
    contact: "TEXT DEFAULT ''",
    payment_status: "TEXT DEFAULT 'unpaid'",
    order_status: "TEXT DEFAULT 'new'",
    status: "TEXT DEFAULT 'new'",
    delivery_note: "TEXT DEFAULT ''",
    created_at: 'INTEGER DEFAULT 0',
    updated_at: 'INTEGER DEFAULT 0',
    source_fragment: "TEXT DEFAULT ''",
    payment_file_id: "TEXT DEFAULT ''",
    quoted_price: 'INTEGER DEFAULT 0',
    quote_status: "TEXT DEFAULT 'not_sent'",
    active_quote_id: 'INTEGER DEFAULT 0',
    ai_estimated_price: 'INTEGER DEFAULT 0',
    ai_complexity: "TEXT DEFAULT ''",
    ai_reasoning: "TEXT DEFAULT ''",
    price: 'INTEGER DEFAULT 0',
    price_status: "TEXT DEFAULT 'not_sent'",
    admin_note: "TEXT DEFAULT ''",
    service_key: "TEXT DEFAULT ''",
    service_name: "TEXT DEFAULT ''",
    base_price: 'INTEGER DEFAULT 0',
    agreed_price: 'INTEGER DEFAULT 0'
  },

  sessions: {
    state: "TEXT DEFAULT ''",
    payload: "TEXT DEFAULT '{}'",
    updated_at: 'INTEGER DEFAULT 0'
  },

  ai_usage: {
    provider: "TEXT DEFAULT 'unknown'",
    model: "TEXT DEFAULT 'unknown'",
    tier: "TEXT DEFAULT 'free'",
    created_at: 'INTEGER DEFAULT 0'
  },

  payments: {
    purpose: "TEXT DEFAULT 'subscription'",
    status: "TEXT DEFAULT 'pending'",
    receipt_file_id: "TEXT DEFAULT ''",
    file_id: "TEXT DEFAULT ''",
    created_at: 'INTEGER DEFAULT 0',
    approved_at: 'INTEGER DEFAULT 0',
    reviewed_at: 'INTEGER DEFAULT 0',
    order_no: 'INTEGER DEFAULT 0'
  },

  referrals: {
    referrer_id: 'INTEGER DEFAULT 0',
    referred_id: 'INTEGER DEFAULT 0',
    created_at: 'INTEGER DEFAULT 0'
  },

  order_price_history: {
    order_no: 'INTEGER DEFAULT 0',
    user_id: 'INTEGER DEFAULT 0',
    price: 'INTEGER DEFAULT 0',
    status: "TEXT DEFAULT ''",
    admin_id: 'INTEGER DEFAULT 0',
    ai_estimate: 'INTEGER DEFAULT 0',
    reason: "TEXT DEFAULT ''",
    created_at: 'INTEGER DEFAULT 0'
  },

  service_prices: {
    service_key: "TEXT DEFAULT ''",
    service_name: "TEXT DEFAULT ''",
    description: "TEXT DEFAULT ''",
    price: 'INTEGER DEFAULT 0',
    currency: "TEXT DEFAULT 'UZS'",
    active: 'INTEGER DEFAULT 1',
    updated_at: 'INTEGER DEFAULT 0',
    created_at: 'INTEGER DEFAULT 0'
  },

  order_negotiations: {
    order_no: 'INTEGER DEFAULT 0',
    user_id: 'INTEGER DEFAULT 0',
    sender_id: 'INTEGER DEFAULT 0',
    sender_role: "TEXT DEFAULT 'customer'",
    message: "TEXT DEFAULT ''",
    offered_price: 'INTEGER DEFAULT 0',
    status: "TEXT DEFAULT 'pending'",
    created_at: 'INTEGER DEFAULT 0'
  }
};

const migrate = db.transaction(() => {
  for (const [table, columns] of Object.entries(migrations)) {
    for (const [column, definition] of Object.entries(columns)) {
      ensureColumn(table, column, definition);
    }
  }
});

migrate();

// ===================================
// 5. INDEXLAR
// ===================================

db.exec(`
CREATE INDEX IF NOT EXISTS idx_orders_user
ON orders(user_id);

CREATE INDEX IF NOT EXISTS idx_orders_status
ON orders(status);

CREATE INDEX IF NOT EXISTS idx_payments_user
ON payments(user_id);

CREATE INDEX IF NOT EXISTS idx_payments_status
ON payments(status);

CREATE INDEX IF NOT EXISTS idx_ai_usage_user
ON ai_usage(user_id, created_at);

CREATE INDEX IF NOT EXISTS idx_price_history_order
ON order_price_history(order_no);

CREATE INDEX IF NOT EXISTS idx_negotiations_order
ON order_negotiations(order_no, created_at);

CREATE INDEX IF NOT EXISTS idx_referrals_referrer
ON referrals(referrer_id);

CREATE INDEX IF NOT EXISTS idx_orders_created
ON orders(created_at);

CREATE INDEX IF NOT EXISTS idx_payments_order
ON payments(order_no);

CREATE INDEX IF NOT EXISTS idx_payments_purpose_status
ON payments(purpose, status);

CREATE INDEX IF NOT EXISTS idx_bot_settings_updated
ON bot_settings(updated_at);
`);

// ===================================
// 6. ESKI MA'LUMOTLARNI SINXRONLASH
// ===================================

const syncLegacyData = db.transaction(() => {

  db.exec(`
    UPDATE orders
    SET status = CASE
      WHEN status IS NULL OR status = ''
        THEN COALESCE(NULLIF(order_status, ''), 'new')
      WHEN status = 'new'
        AND order_status IS NOT NULL
        AND order_status != ''
        AND order_status != 'new'
        THEN order_status
      ELSE status
    END;

    UPDATE orders
    SET order_status = COALESCE(NULLIF(order_status, ''), status, 'new');
  `);

  db.exec(`
    UPDATE users
    SET tier_expires_at = CASE
      WHEN COALESCE(tier_expires_at, 0) = 0
      THEN COALESCE(tier_until, 0)
      ELSE tier_expires_at
    END;

    UPDATE users
    SET tier_until = CASE
      WHEN COALESCE(tier_until, 0) = 0
      THEN COALESCE(tier_expires_at, 0)
      ELSE tier_until
    END;
  `);

  db.exec(`
    UPDATE orders
    SET agreed_price = CASE
      WHEN COALESCE(agreed_price, 0) = 0
        THEN CASE
          WHEN COALESCE(price, 0) > 0 THEN price
          ELSE COALESCE(quoted_price, 0)
        END
      ELSE agreed_price
    END;
  `);

});

syncLegacyData();

// ===================================
// 7. SQL SO'ROVLAR
// ===================================

const stmts = {

  getUser: db.prepare(`
    SELECT * FROM users WHERE user_id = ?
  `),

  upsertUser: db.prepare(`
    INSERT INTO users (
      user_id, username, first_name, created_at, last_seen
    )
    VALUES (
      @id, @username, @first_name, @created_at, @created_at
    )
    ON CONFLICT(user_id) DO UPDATE SET
      username = excluded.username,
      first_name = excluded.first_name,
      last_seen = excluded.last_seen
  `),

  setTier: db.prepare(`
    UPDATE users
    SET tier = ?, tier_until = ?, tier_expires_at = ?
    WHERE user_id = ?
  `),

  getAllUsers: db.prepare(`
    SELECT * FROM users ORDER BY created_at DESC
  `),

  createOrder: db.prepare(`
    INSERT INTO orders (
      user_id, customer_name, username, type, details,
      budget, contact, created_at, updated_at
    )
    VALUES (
      @user_id, @customer_name, @username, @type, @details,
      @budget, @contact, @created_at, @updated_at
    )
  `),

  createOrderWithService: db.prepare(`
    INSERT INTO orders (
      user_id, customer_name, username, type, details,
      budget, contact, created_at, updated_at,
      service_key, service_name, base_price
    )
    VALUES (
      @user_id, @customer_name, @username, @type, @details,
      @budget, @contact, @created_at, @updated_at,
      @service_key, @service_name, @base_price
    )
  `),

  getOrder: db.prepare(`
    SELECT *,
      order_no AS id,
      CASE
        WHEN COALESCE(agreed_price, 0) > 0 THEN agreed_price
        WHEN COALESCE(price, 0) > 0 THEN price
        ELSE COALESCE(quoted_price, 0)
      END AS effective_price
    FROM orders WHERE order_no = ?
  `),

  getUserOrders: db.prepare(`
    SELECT *,
      order_no AS id,
      CASE
        WHEN COALESCE(agreed_price, 0) > 0 THEN agreed_price
        WHEN COALESCE(price, 0) > 0 THEN price
        ELSE COALESCE(quoted_price, 0)
      END AS effective_price
    FROM orders
    WHERE user_id = ?
    ORDER BY order_no DESC
  `),

  getAllOrders: db.prepare(`
    SELECT *,
      order_no AS id,
      CASE
        WHEN COALESCE(agreed_price, 0) > 0 THEN agreed_price
        WHEN COALESCE(price, 0) > 0 THEN price
        ELSE COALESCE(quoted_price, 0)
      END AS effective_price
    FROM orders ORDER BY order_no DESC
  `),

  setOrderPrice: db.prepare(`
    UPDATE orders
    SET price = ?, quoted_price = ?,
        price_status = 'sent', quote_status = 'sent',
        updated_at = ?
    WHERE order_no = ?
  `),

  setAgreedPrice: db.prepare(`
    UPDATE orders
    SET price = ?, quoted_price = ?, agreed_price = ?,
        price_status = 'agreed', quote_status = 'agreed',
        updated_at = ?
    WHERE order_no = ?
  `),

  setOrderStatus: db.prepare(`
    UPDATE orders
    SET status = ?, order_status = ?, updated_at = ?
    WHERE order_no = ?
  `),

  setOrderPaymentStatus: db.prepare(`
    UPDATE orders
    SET payment_status = ?, updated_at = ?
    WHERE order_no = ?
  `),

  updateOrderNote: db.prepare(`
    UPDATE orders
    SET admin_note = ?, updated_at = ?
    WHERE order_no = ?
  `),

  setSession: db.prepare(`
    INSERT INTO sessions (user_id, state, payload, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      state = excluded.state,
      payload = excluded.payload,
      updated_at = excluded.updated_at
  `),

  getSession: db.prepare(`
    SELECT * FROM sessions WHERE user_id = ?
  `),

  deleteSession: db.prepare(`
    DELETE FROM sessions WHERE user_id = ?
  `),

  getAIUsage: db.prepare(`
    SELECT COUNT(*) AS count FROM ai_usage
    WHERE user_id = ? AND created_at >= ? AND created_at < ?
  `),

  getAIUsageSince: db.prepare(`
    SELECT COUNT(*) AS count FROM ai_usage
    WHERE user_id = ? AND created_at >= ?
  `),

  incrementAIUsage: db.prepare(`
    INSERT INTO ai_usage (user_id, provider, model, tier, created_at)
    VALUES (?, ?, ?, ?, ?)
  `),

  // PLUS / PRO obuna to'lovi
  createPayment: db.prepare(`
    INSERT INTO payments (user_id, tier, amount, purpose, status, created_at)
    VALUES (?, ?, ?, 'subscription', 'pending', ?)
  `),

  // Buyurtma uchun alohida to'lov
  createOrderPayment: db.prepare(`
    INSERT INTO payments (user_id, tier, amount, purpose, status, created_at, order_no)
    VALUES (?, ?, ?, 'order', 'pending', ?, ?)
  `),

  getPayment: db.prepare(`
    SELECT * FROM payments WHERE id = ?
  `),

  getUserPayments: db.prepare(`
    SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC
  `),

  getPendingPayments: db.prepare(`
    SELECT * FROM payments
    WHERE status = 'pending'
    ORDER BY id DESC
  `),

  // Faqat buyurtma to'lovlari
  getPendingOrderPayments: db.prepare(`
    SELECT * FROM payments
    WHERE purpose = 'order'
      AND status = 'pending'
    ORDER BY id DESC
  `),

  // Faqat PLUS / PRO obuna to'lovlari
  getPendingSubscriptionPayments: db.prepare(`
    SELECT * FROM payments
    WHERE purpose = 'subscription'
      AND status = 'pending'
    ORDER BY id DESC
  `),

  setPaymentReceipt: db.prepare(`
    UPDATE payments
    SET receipt_file_id = ?,
        file_id = ?
    WHERE id = ?
  `),

  setPaymentAmount: db.prepare(`
    UPDATE payments SET amount = ? WHERE id = ?
  `),

  approvePayment: db.prepare(`
    UPDATE payments
    SET status = 'approved',
        approved_at = ?,
        reviewed_at = ?
    WHERE id = ?
      AND status = 'pending'
  `),

  rejectPayment: db.prepare(`
    UPDATE payments
    SET status = 'rejected',
        reviewed_at = ?
    WHERE id = ?
      AND status = 'pending'
  `),

  createReferral: db.prepare(`
    INSERT OR IGNORE INTO referrals (referrer_id, referred_id, created_at)
    VALUES (?, ?, ?)
  `),

  getReferral: db.prepare(`
    SELECT * FROM referrals WHERE referred_id = ?
  `),

  getReferralCount: db.prepare(`
    SELECT COUNT(*) AS count FROM referrals WHERE referrer_id = ?
  `),

  addPriceHistory: db.prepare(`
    INSERT INTO order_price_history (
      order_no, user_id, price, status, admin_id,
      ai_estimate, reason, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),

  getPriceHistory: db.prepare(`
    SELECT * FROM order_price_history
    WHERE order_no = ? ORDER BY id DESC
  `),

  addServicePrice: db.prepare(`
    INSERT INTO service_prices (
      service_key, service_name, description, price,
      currency, active, created_at, updated_at
    )
    VALUES (
      @service_key, @service_name, @description, @price,
      @currency, @active, @created_at, @updated_at
    )
    ON CONFLICT(service_key) DO UPDATE SET
      service_name = excluded.service_name,
      description = excluded.description,
      price = excluded.price,
      currency = excluded.currency,
      active = excluded.active,
      updated_at = excluded.updated_at
  `),

  getServicePrice: db.prepare(`
    SELECT * FROM service_prices WHERE service_key = ?
  `),

  getAllServicePrices: db.prepare(`
    SELECT * FROM service_prices ORDER BY id DESC
  `),

  getActiveServicePrices: db.prepare(`
    SELECT * FROM service_prices WHERE active = 1 ORDER BY id DESC
  `),

  updateServicePrice: db.prepare(`
    UPDATE service_prices SET price = ?, updated_at = ?
    WHERE service_key = ?
  `),

  deleteServicePrice: db.prepare(`
    UPDATE service_prices SET active = 0, updated_at = ?
    WHERE service_key = ?
  `),

  createNegotiation: db.prepare(`
    INSERT INTO order_negotiations (
      order_no, user_id, sender_id, sender_role,
      message, offered_price, status, created_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),

  getNegotiations: db.prepare(`
    SELECT * FROM order_negotiations
    WHERE order_no = ? ORDER BY id ASC
  `),

  getUserNegotiations: db.prepare(`
    SELECT * FROM order_negotiations
    WHERE user_id = ? ORDER BY id DESC
  `),

  updateNegotiationStatus: db.prepare(`
    UPDATE order_negotiations SET status = ? WHERE id = ?
  `),

  getLatestNegotiation: db.prepare(`
    SELECT * FROM order_negotiations
    WHERE order_no = ? ORDER BY id DESC LIMIT 1
  `),

  getStats: db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM orders) AS orders,
      (SELECT COUNT(*) FROM payments) AS payments,
      (SELECT COUNT(*) FROM orders WHERE status = 'new') AS new_orders,
      (SELECT COUNT(*) FROM payments WHERE status = 'pending') AS pending_payments,
      (SELECT COUNT(*) FROM order_negotiations) AS negotiations
  `),

  // Karta sozlamalarini olish
  getBotSetting: db.prepare(`
    SELECT setting_value
    FROM bot_settings
    WHERE setting_key = ?
  `),

  // Karta sozlamalarini yozish
  setBotSetting: db.prepare(`
    INSERT INTO bot_settings (
      setting_key, setting_value, updated_at
    )
    VALUES (?, ?, ?)
    ON CONFLICT(setting_key)
    DO UPDATE SET
      setting_value = excluded.setting_value,
      updated_at = excluded.updated_at
  `)
};

// ===================================
// 8. KARTA MA'LUMOTLARI
// ===================================

const saveCardTransaction = db.transaction(
  (cardNumber, cardHolder) => {
    stmts.setBotSetting.run(
      'card_number',
      cardNumber,
      now()
    );

    stmts.setBotSetting.run(
      'card_holder',
      cardHolder,
      now()
    );
  }
);

function setCard(cardNumber, cardHolder) {
  if (
    typeof cardNumber !== 'string' ||
    typeof cardHolder !== 'string'
  ) {
    throw new Error('Karta ma’lumotlari matn ko‘rinishida bo‘lishi kerak.');
  }

  const cleanNumber = cardNumber.trim();
  const cleanHolder = cardHolder.trim();

  if (!cleanNumber || !cleanHolder) {
    throw new Error('Karta raqami va karta egasini kiriting.');
  }

  if (cleanNumber.length > 40) {
    throw new Error('Karta raqami juda uzun.');
  }

  if (cleanHolder.length > 100) {
    throw new Error('Karta egasining ismi juda uzun.');
  }

  saveCardTransaction(cleanNumber, cleanHolder);

  return true;
}

function getCard() {
  const number = stmts.getBotSetting.get('card_number');
  const holder = stmts.getBotSetting.get('card_holder');

  if (!number || !holder) {
    return null;
  }

  return {
    cardNumber: number.setting_value,
    cardHolder: holder.setting_value
  };
}

// ===================================
// 9. BUYURTMA TO'LOVINI TASDIQLASH
// ===================================

// To'lov va buyurtma holatini bitta transactionda yangilaydi.
// Faqat purpose='order' bo'lgan to'lovlar uchun ishlatiladi.

const approveOrderPaymentTransaction = db.transaction(
  (paymentId) => {
    const payment = stmts.getPayment.get(paymentId);

    if (!payment) {
      throw new Error('To‘lov topilmadi.');
    }

    if (payment.purpose !== 'order') {
      throw new Error('Bu buyurtma to‘lovi emas.');
    }

    if (payment.status !== 'pending') {
      throw new Error('Bu to‘lov avval ko‘rib chiqilgan.');
    }

    const order = stmts.getOrder.get(payment.order_no);

    if (!order) {
      throw new Error('To‘lovga tegishli buyurtma topilmadi.');
    }

    const timestamp = now();

    const result = stmts.approvePayment.run(
      timestamp,
      timestamp,
      paymentId
    );

    if (result.changes !== 1) {
      throw new Error('To‘lov holatini yangilab bo‘lmadi.');
    }

    stmts.setOrderPaymentStatus.run(
      'paid',
      timestamp,
      payment.order_no
    );

    return {
      payment,
      order,
      approved: true
    };
  }
);

function approveOrderPayment(paymentId) {
  return approveOrderPaymentTransaction(paymentId);
}

// ===================================
// 10. BUYURTMA TO'LOVINI RAD ETISH
// ===================================

const rejectOrderPaymentTransaction = db.transaction(
  (paymentId) => {
    const payment = stmts.getPayment.get(paymentId);

    if (!payment) {
      throw new Error('To‘lov topilmadi.');
    }

    if (payment.purpose !== 'order') {
      throw new Error('Bu buyurtma to‘lovi emas.');
    }

    if (payment.status !== 'pending') {
      throw new Error('Bu to‘lov avval ko‘rib chiqilgan.');
    }

    const timestamp = now();

    const result = stmts.rejectPayment.run(
      timestamp,
      paymentId
    );

    if (result.changes !== 1) {
      throw new Error('To‘lovni rad etib bo‘lmadi.');
    }

    return {
      payment,
      rejected: true
    };
  }
);

function rejectOrderPayment(paymentId) {
  return rejectOrderPaymentTransaction(paymentId);
}

// ===================================
// 11. AI FOYDALANISH
// ===================================

function getDailyAIUsage(userId, startOfDay = null) {
  let start = startOfDay;

  if (start === null) {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    start = Math.floor(date.getTime() / 1000);
  }

  return stmts.getAIUsageSince.get(userId, start);
}

// ===================================
// 12. DATABASE TEKSHIRISH
// ===================================

const requiredTables = [
  'users',
  'orders',
  'sessions',
  'ai_usage',
  'payments',
  'referrals',
  'order_price_history',
  'service_prices',
  'order_negotiations',
  'bot_settings'
];

for (const table of requiredTables) {
  if (!tableExists(table)) {
    throw new Error(`Database jadvali topilmadi: ${table}`);
  }
}

const userColumns = db.prepare(
  'PRAGMA table_info(users)'
).all().map(column => column.name);

for (const column of ['tier_until', 'tier_expires_at']) {
  if (!userColumns.includes(column)) {
    throw new Error(`users jadvalida ${column} ustuni yo‘q!`);
  }
}

// ===================================
// 13. DATABASE STATISTICS
// ===================================

function getDatabaseInfo() {
  return {
    path: resolvedDbPath,

    users: db.prepare(
      'SELECT COUNT(*) AS count FROM users'
    ).get().count,

    orders: db.prepare(
      'SELECT COUNT(*) AS count FROM orders'
    ).get().count,

    payments: db.prepare(
      'SELECT COUNT(*) AS count FROM payments'
    ).get().count,

    aiUsage: db.prepare(
      'SELECT COUNT(*) AS count FROM ai_usage'
    ).get().count
  };
}

// ===================================
// 14. EXPORT
// ===================================

module.exports = {
  db,
  stmts,
  getDailyAIUsage,
  getDatabaseInfo,
  now,

  // Karta
  setCard,
  getCard,

  // Buyurtma to'lovlari
  approveOrderPayment,
  rejectOrderPayment
};

// ===================================
// 15. STARTUP
// ===================================

console.log('================================');
console.log('✅ DATABASE READY');
console.log('📁 DATABASE PATH:', resolvedDbPath);
console.log('✅ USERS');
console.log('✅ ORDERS');
console.log('✅ FREE / PLUS / PRO');
console.log('✅ AI USAGE');
console.log('✅ SUBSCRIPTION PAYMENTS');
console.log('✅ ORDER PAYMENTS');
console.log('✅ CARD SETTINGS');
console.log('✅ REFERRALS');
console.log('✅ SERVICE PRICES');
console.log('✅ ORDER NEGOTIATIONS');
console.log('✅ DATABASE MIGRATIONS');
console.log('================================');
