
'use strict';

require('dotenv').config();

const { TelegramBot } = require('node-telegram-bot-api');
const {
  db,
  stmts,
  getDailyAIUsage,
  setCard,
  getCard,
  approveOrderPayment,
  rejectOrderPayment
} = require('./database');

const { askAI, listAIProviders } = require('./ai-router');
const express = require('express');


const fs = require('fs/promises');
const os = require('os');
const path = require('path');
// ===================================
// 1. SOZLAMALAR
// ===================================

const TOKEN = String(process.env.BOT_TOKEN || '').trim();
const ADMIN_ID = Number(process.env.ADMIN_CHAT_ID || 0);

if (!TOKEN) {
  console.error('❌ BOT_TOKEN topilmadi!');
  process.exit(1);
}

if (!Number.isSafeInteger(ADMIN_ID) || ADMIN_ID <= 0) {
  console.error('❌ ADMIN_CHAT_ID noto‘g‘ri!');
  process.exit(1);
}

const bot = new TelegramBot(TOKEN, {
  polling: {
    autoStart: true,
    params: {
      timeout: 30
    }
  }
});

// ===================================
// 2. TARIFLAR
// ===================================

const PLANS = {
  free: {
    name: 'FREE',
    limit: 8,
    days: 0,
    price: 0
  },

  plus: {
    name: 'PLUS',
    limit: 100,
    days: 30,
    price: 40000
  },

  pro: {
    name: 'PRO',
    limit: 300,
    days: 30,
    price: 80000
  }
};

// ===================================
// 3. MENYULAR
// ===================================

const MAIN_MENU = {
  reply_markup: {
    keyboard: [
      ['🛠 Buyurtma berish', '📦 Buyurtmalarim'],
      ['🤖 AI bilan suhbat', '💎 Tariflar'],
      ['ℹ️ Yordam']
    ],
    resize_keyboard: true
  }
};

const ORDER_TYPES = [
  ['🌐 Sayt yasash', '🎨 Dizayn / Shablon'],
  ['🤖 Telegram bot', '💻 Dasturlash'],
  ['📱 Boshqa xizmat']
];

// ===================================
// 4. YORDAMCHI FUNKSIYALAR
// ===================================

function now() {
  return Math.floor(Date.now() / 1000);
}

function isAdmin(id) {
  return Number(id) === ADMIN_ID;
}

function escapeHTML(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[char]);
}

function formatMoney(amount) {
  return `${Number(amount || 0)
    .toLocaleString('en-US')
    .replace(/,/g, ' ')} so‘m`;
}

function parseMoney(value) {
  const cleaned = String(value || '')
    .trim()
    .replace(/[\s.,]/g, '');

  if (!/^\d+$/.test(cleaned)) return null;

  const amount = Number(cleaned);

  return Number.isSafeInteger(amount) && amount > 0
    ? amount
    : null;
}

function userName(from) {
  return [
    from.first_name,
    from.last_name
  ].filter(Boolean).join(' ') ||
    from.username ||
    String(from.id);
}

function saveUser(from) {
  stmts.upsertUser.run({
    id: from.id,
    username: from.username || '',
    first_name: userName(from),
    created_at: now()
  });
}

function getUser(id) {
  return stmts.getUser.get(id);
}

function getPaymentCard() {
  try {
    return getCard();
  } catch (error) {
    console.error('Karta ma’lumotlarini olish xatosi:', error);
    return null;
  }
}

// ===================================
// 5. SESSION
// ===================================

function setSession(id, state, payload = {}) {
  stmts.setSession.run(
    id,
    state,
    JSON.stringify(payload),
    now()
  );
}

function getSession(id) {
  const row = stmts.getSession.get(id);

  if (!row) return null;

  let payload = {};

  try {
    payload = JSON.parse(row.payload || '{}');
  } catch {
    payload = {};
  }

  return {
    state: row.state,
    payload
  };
}

function clearSession(id) {
  stmts.deleteSession.run(id);
}

// ===================================
// 6. TARIF TEKSHIRISH
// ===================================

function activeTier(user) {
  if (!user) return 'free';

  const tier = String(user.tier || 'free').toLowerCase();

  if (tier === 'free') return 'free';

  const expiresAt = Number(
    user.tier_expires_at || user.tier_until || 0
  );

  if (!PLANS[tier] || expiresAt <= now()) {
    stmts.setTier.run(
      'free',
      0,
      0,
      user.user_id
    );

    return 'free';
  }

  return tier;
}

function getUsage(userId) {
  return Number(
    getDailyAIUsage(userId)?.count || 0
  );
}

function orderPrice(order) {
  return Number(
    order?.effective_price ||
    order?.agreed_price ||
    order?.price ||
    order?.quoted_price ||
    0
  );
}

// ===================================
// 7. BUYURTMA MATNI
// ===================================

function orderText(order) {
  return [
    `<b>📦 Buyurtma #${order.id}</b>`,
    `👤 ${escapeHTML(order.customer_name)}`,
    `🛠 ${escapeHTML(order.type)}`,
    `📝 ${escapeHTML(order.details)}`,
    `💰 Budjet: ${formatMoney(order.budget)}`,
    `☎️ Aloqa: ${escapeHTML(order.contact)}`,
    `📌 Holat: ${escapeHTML(order.status || order.order_status || 'new')}`
  ].join('\n');
}

// ===================================
// 8. XABAR YUBORISH
// ===================================

async function safeSend(chatId, text, options = {}) {
  try {
    return await bot.sendMessage(
      chatId,
      String(text),
      {
        parse_mode: 'HTML',
        ...options
      }
    );
  } catch (error) {
    console.error(
      `Xabar yuborish xatosi (${chatId}):`,
      error.message
    );

    return null;
  }
}

async function notifyAdmin(text, options = {}) {
  return safeSend(ADMIN_ID, text, options);
}

async function mainMenu(chatId, text = 'Kerakli bo‘limni tanlang:') {
  return safeSend(chatId, text, MAIN_MENU);
}

async function sendLongMessage(chatId, text, options = {}) {
  const maxLength = 3900;
  const content = String(text);

  for (let i = 0; i < content.length; i += maxLength) {
    await safeSend(
      chatId,
      content.slice(i, i + maxLength),
      options
    );
  }
}

// ===================================
// 9. TARIFLARNI KO‘RSATISH
// ===================================

async function showPlans(chatId) {
  const text = [
    '<b>💎 DIGITAL SHOP UZ — TARIFLAR</b>',
    '',
    `🆓 FREE — ${PLANS.free.limit} ta AI so‘rovi / kun`,
    '',
    `⭐ PLUS — ${PLANS.plus.limit} ta AI so‘rovi / kun`,
    '⏳ 30 kun',
    `💰 ${formatMoney(PLANS.plus.price)}`,
    '',
    `🚀 PRO — ${PLANS.pro.limit} ta AI so‘rovi / kun`,
    '⏳ 30 kun',
    `💰 ${formatMoney(PLANS.pro.price)}`,
    '',
    'Tarifni tanlang:'
  ].join('\n');

  return safeSend(chatId, text, {
    reply_markup: {
      inline_keyboard: [
        [
          {
            text: '⭐ PLUS sotib olish',
            callback_data: 'buy_plus'
          }
        ],
        [
          {
            text: '🚀 PRO sotib olish',
            callback_data: 'buy_pro'
          }
        ]
      ]
    }
  });
}

// ===================================
// 10. BUYURTMA BOSHLASH
// ===================================

async function startOrder(chatId) {
  setSession(chatId, 'order_type');

  return safeSend(
    chatId,
    '🛠 Qanday xizmat kerak?',
    {
      reply_markup: {
        keyboard: ORDER_TYPES,
        resize_keyboard: true,
        one_time_keyboard: true
      }
    }
  );
}

// ===================================
// 11. BUYURTMA YARATISH
// ===================================

async function createOrderFromSession(msg, session) {
  const payload = session.payload;

  const result = stmts.createOrder.run({
    user_id: msg.from.id,
    customer_name: userName(msg.from),
    username: msg.from.username || '',
    type: payload.type || 'Boshqa xizmat',
    details: payload.details || '',
    budget: Number(payload.budget || 0),
    contact: msg.text.trim(),
    created_at: now(),
    updated_at: now()
  });

  const order = stmts.getOrder.get(
    result.lastInsertRowid
  );

  clearSession(msg.from.id);

  await safeSend(
    msg.chat.id,
    `✅ Buyurtmangiz qabul qilindi!\n\n${orderText(order)}`,
    MAIN_MENU
  );

  await notifyAdmin(
    `🆕 <b>YANGI BUYURTMA!</b>\n\n` +
    `${orderText(order)}\n\n` +
    `Narx belgilash:\n` +
    `<code>/setprice ${order.id} 40000</code>`
  );
}

// ===================================
// 12. TARIF UCHUN TO‘LOV
// ===================================

async function sendPaymentRequest(userId, tier, amount) {
  const plan = PLANS[tier];

  if (!plan || tier === 'free') {
    return notifyAdmin('Noto‘g‘ri tarif!');
  }

  if (!getUser(userId)) {
    return notifyAdmin(
      `Foydalanuvchi topilmadi: ${userId}`
    );
  }

  const card = getPaymentCard();

  if (!card) {
    return safeSend(
      userId,
      '⚠️ To‘lov kartasi hali sozlanmagan. Iltimos, admin bilan bog‘laning.'
    );
  }

  const result = stmts.createPayment.run(
    userId,
    tier,
    amount,
    now()
  );

  const paymentId = Number(result.lastInsertRowid);

  const text = [
    '<b>💳 TO‘LOV KO‘RSATMASI</b>',
    '',
    `🧾 To‘lov ID: <code>${paymentId}</code>`,
    `📦 Tarif: ${plan.name}`,
    `💰 Summa: <b>${formatMoney(amount)}</b>`,
    '',
    `💳 Karta: <code>${escapeHTML(card.cardNumber)}</code>`,
    `👤 Karta egasi: ${escapeHTML(card.cardHolder)}`,
    '',
    'To‘lovni amalga oshirgach, chek rasmini shu chatga yuboring.'
  ].join('\n');

  setSession(userId, 'payment_receipt', {
    paymentId
  });

  await safeSend(userId, text);

  await notifyAdmin(
    `📨 To‘lov ko‘rsatmasi yuborildi.\n\n` +
    `Foydalanuvchi: <code>${userId}</code>\n` +
    `Tarif: ${plan.name}\n` +
    `Summa: ${formatMoney(amount)}\n` +
    `To‘lov ID: ${paymentId}`
  );
}

// ===================================
// 13. BUYURTMA UCHUN TO‘LOV
// ===================================

async function sendOrderPaymentRequest(order) {
  const card = getPaymentCard();

  if (!card) {
    await safeSend(
      order.user_id,
      '⚠️ Hozircha to‘lov kartasi sozlanmagan. Admin bilan bog‘laning.'
    );

    await notifyAdmin(
      `⚠️ Buyurtma #${order.id} uchun karta sozlanmagan.`
    );

    return false;
  }

  const amount = orderPrice(order);

  if (!amount || amount <= 0) {
    await safeSend(
      order.user_id,
      '❌ Buyurtma narxi noto‘g‘ri.'
    );

    return false;
  }

  const result = stmts.createOrderPayment.run(
    order.user_id,
    'order',
    amount,
    now(),
    order.id
  );

  const paymentId = Number(result.lastInsertRowid);

  setSession(order.user_id, 'payment_receipt', {
    paymentId
  });

  await safeSend(
    order.user_id,
    [
      '<b>💳 BUYURTMA TO‘LOVI</b>',
      '',
      `📦 Buyurtma: #${order.id}`,
      `🧾 To‘lov ID: <code>${paymentId}</code>`,
      `💰 Summa: <b>${formatMoney(amount)}</b>`,
      '',
      `💳 Karta: <code>${escapeHTML(card.cardNumber)}</code>`,
      `👤 Karta egasi: ${escapeHTML(card.cardHolder)}`,
      '',
      'To‘lovni amalga oshirgach, chek rasmini shu chatga yuboring.'
    ].join('\n')
  );

  await notifyAdmin(
    `📨 <b>BUYURTMA TO‘LOVI KUTILMOQDA</b>\n\n` +
    `Buyurtma: #${order.id}\n` +
    `To‘lov ID: ${paymentId}\n` +
    `Mijoz: ${escapeHTML(order.customer_name)}\n` +
    `Summa: ${formatMoney(amount)}`
  );

  return true;
}

// ===================================
// 14. AI BILAN ISHLASH
// ===================================

const aiBusyUsers = new Set();

async function handleAI(msg) {
  const userId = msg.from.id;

  if (aiBusyUsers.has(userId)) {
    return safeSend(
      msg.chat.id,
      '⏳ Oldingi AI so‘rovingiz bajarilmoqda. Iltimos, kuting.'
    );
  }

  aiBusyUsers.add(userId);

  try {
    const tier = activeTier(getUser(userId));
    const plan = PLANS[tier];

    const used = getUsage(userId);

    if (used >= plan.limit) {
      return safeSend(
        msg.chat.id,
        `⛔ Bugungi AI limitingiz tugadi!\n\n` +
        `Tarif: ${plan.name}\n` +
        `Limit: ${plan.limit} ta/kun\n\n` +
        'Limitni oshirish uchun PLUS yoki PRO tarifini tanlang.',
        {
          reply_markup: {
            inline_keyboard: [
              [
                {
                  text: '💎 Tariflarni ko‘rish',
                  callback_data: 'show_plans'
                }
              ]
            ]
          }
        }
      );
    }

    await bot.sendChatAction(msg.chat.id, 'typing');

    const result = await askAI(
      msg.text,
      {
        tier,
        withMeta: true,
        throwOnError: true
      }
    );

    const answer = typeof result === 'string'
      ? result
      : (
        result?.answer ||
        result?.text ||
        result?.content ||
        'AI javob qaytarmadi.'
      );

    stmts.incrementAIUsage.run(
      userId,
      result?.provider || 'unknown',
      result?.model || 'unknown',
      tier,
      now()
    );

    const newUsed = getUsage(userId);

    await sendLongMessage(
      msg.chat.id,
      escapeHTML(answer)
    );

    await safeSend(
      msg.chat.id,
      `📊 Bugungi foydalanish: ${newUsed}/${plan.limit}`
    );

  } catch (error) {
    console.error('AI xatosi:', error);

    await safeSend(
      msg.chat.id,
      '❌ AI xizmatida vaqtinchalik xatolik yuz berdi. Keyinroq urinib ko‘ring.'
    );

  } finally {
    aiBusyUsers.delete(userId);
  }
}

// ===================================
// 15. TO‘LOV CHEKINI QABUL QILISH
// ===================================

async function handleReceipt(msg, session) {
  const photo = msg.photo?.[msg.photo.length - 1];

  if (!photo) {
    return safeSend(
      msg.chat.id,
      'Iltimos, chekni rasm shaklida yuboring.'
    );
  }

  const paymentId = Number(session.payload.paymentId);
  const payment = stmts.getPayment.get(paymentId);

  if (
    !payment ||
    Number(payment.user_id) !== Number(msg.from.id) ||
    payment.status !== 'pending'
  ) {
    clearSession(msg.from.id);

    return safeSend(
      msg.chat.id,
      'To‘lov topilmadi yoki allaqachon ko‘rib chiqilgan.'
    );
  }

  stmts.setPaymentReceipt.run(
    photo.file_id,
    photo.file_id,
    paymentId
  );

  clearSession(msg.from.id);

  await safeSend(
    msg.chat.id,
    '✅ Chekingiz adminga yuborildi. Tekshiruvdan so‘ng sizga xabar beriladi.',
    MAIN_MENU
  );

  try {
    const isOrderPayment = payment.purpose === 'order';

    const paymentInfo = isOrderPayment
      ? `📦 Buyurtma: #${payment.order_no}`
      : `💎 Tarif: ${escapeHTML(String(payment.tier).toUpperCase())}`;

    await bot.sendPhoto(
      ADMIN_ID,
      photo.file_id,
      {
        caption:
          `🧾 <b>YANGI TO‘LOV CHEKI</b>\n\n` +
          `To‘lov ID: <code>${paymentId}</code>\n` +
          `Foydalanuvchi: <code>${msg.from.id}</code>\n` +
          `${paymentInfo}\n` +
          `Summa: ${formatMoney(payment.amount)}\n\n` +
          `Tasdiqlash: <code>/payment_ok ${paymentId}</code>\n` +
          `Rad etish: <code>/payment_no ${paymentId}</code>`,
        parse_mode: 'HTML'
      }
    );

  } catch (error) {
    console.error(
      'Chekni adminga yuborish xatosi:',
      error.message
    );

    await safeSend(
      msg.chat.id,
      'Chek bazada saqlandi, lekin adminga yuborishda xatolik yuz berdi.'
    );
  }
}

// ===================================
// 16. NARX KELISHISH
// ===================================

async function handleNegotiation(msg, session) {
  const userId = msg.from.id;
  const orderId = Number(session.payload.orderId);

  const order = stmts.getOrder.get(orderId);

  if (
    !order ||
    Number(order.user_id) !== Number(userId)
  ) {
    clearSession(userId);

    return safeSend(
      userId,
      'Buyurtma topilmadi.'
    );
  }

  const proposed = parseMoney(msg.text);

  if (proposed === null) {
    return safeSend(
      userId,
      'Narxni raqam bilan yozing. Masalan: 40000'
    );
  }

  stmts.addPriceHistory.run(
    orderId,
    userId,
    proposed,
    'customer',
    0,
    orderPrice(order),
    'Mijoz narx taklif qildi',
    now()
  );

  clearSession(userId);

  await safeSend(
    userId,
    '✅ Narx taklifingiz adminga yuborildi.',
    MAIN_MENU
  );

  return notifyAdmin(
    `💬 <b>MIJOZ YANGI NARX TAKLIF QILDI</b>\n\n` +
    `Buyurtma: #${orderId}\n` +
    `Mijoz: ${escapeHTML(order.customer_name)}\n` +
    `Taklif: ${formatMoney(proposed)}\n\n` +
    `Yangi narx: <code>/setprice ${orderId} ${proposed}</code>`
  );
}

// ===================================
// 17. MATNLARNI QABUL QILISH
// ===================================

async function handleTextMessage(msg) {
  if (!msg.text || !msg.from) return;

  const userId = msg.from.id;
  const text = msg.text.trim();

  saveUser(msg.from);

  if (text.startsWith('/')) return;

  const session = getSession(userId);

  if (session) {
    if (session.state === 'order_type') {
      session.payload.type = text;

      setSession(
        userId,
        'order_details',
        session.payload
      );

      return safeSend(
        userId,
        '📝 Buyurtmangizni batafsil tushuntirib yozing:'
      );
    }

    if (session.state === 'order_details') {
      session.payload.details = text;

      setSession(
        userId,
        'order_budget',
        session.payload
      );

      return safeSend(
        userId,
        '💰 Taxminiy budjetingizni yozing. Masalan: 200000'
      );
    }

    if (session.state === 'order_budget') {
      const amount = parseMoney(text);

      if (amount === null) {
        return safeSend(
          userId,
          'Budjetni raqam bilan yozing. Masalan: 200000'
        );
      }

      session.payload.budget = amount;

      setSession(
        userId,
        'order_contact',
        session.payload
      );

      return safeSend(
        userId,
        '☎️ Telefon raqamingiz yoki Telegram username yuboring:'
      );
    }

    if (session.state === 'order_contact') {
      return createOrderFromSession(msg, session);
    }

    if (session.state === 'payment_receipt') {
      return safeSend(
        userId,
        '💳 To‘lov chekini rasm shaklida yuboring.'
      );
    }

    if (session.state === 'price_negotiation') {
      return handleNegotiation(msg, session);
    }
  }

  if (text === '🛠 Buyurtma berish') {
    return startOrder(userId);
  }

  if (text === '📦 Buyurtmalarim') {
    const orders = stmts.getUserOrders.all(userId);

    if (!orders.length) {
      return safeSend(
        userId,
        'Sizda hozircha buyurtmalar yo‘q.'
      );
    }

    return sendLongMessage(
      userId,
      orders.map(orderText).join('\n\n──────────\n\n')
    );
  }

  if (text === '💎 Tariflar') {
    return showPlans(userId);
  }

  if (text === '🤖 AI bilan suhbat') {
    clearSession(userId);

    return safeSend(
      userId,
      '🤖 AI bilan suhbat boshlandi. Savolingizni yozing.'
    );
  }

  if (text === 'ℹ️ Yordam') {
    return safeSend(
      userId,
      '<b>ℹ️ YORDAM</b>\n\n' +
      '🛠 Buyurtma berish — xizmat buyurtma qilish.\n' +
      '📦 Buyurtmalarim — buyurtmalarni ko‘rish.\n' +
      '🤖 AI bilan suhbat — AI bilan suhbatlashish.\n' +
      '💎 Tariflar — tariflarni ko‘rish.'
    );
  }

  return handleAI(msg);
}

// ===================================
// 18. START
// ===================================

bot.onText(/^\/start(?:\s+.*)?$/i, async msg => {
  try {
    saveUser(msg.from);
    clearSession(msg.from.id);

    await mainMenu(
      msg.chat.id,
      `Assalomu alaykum, ${escapeHTML(userName(msg.from))}!\n\n` +
      'Digital Shop UZ botiga xush kelibsiz.'
    );

  } catch (error) {
    console.error('/start xatosi:', error);
  }
});

// ===================================
// 19. HELP
// ===================================

bot.onText(/^\/help$/i, msg => {
  return safeSend(
    msg.chat.id,
    '<b>📚 BUYRUQLAR</b>\n\n' +
    '/start — bosh menyu\n' +
    '/status — tarif va limit\n' +
    '/orders — buyurtmalar\n' +
    '/setprice ID SUMMA — narx belgilash\n' +
    '/setcard RAQAM | ISM — karta sozlash (admin)\n' +
    '/payment_ok ID — to‘lovni tasdiqlash (admin)\n' +
    '/payment_no ID — to‘lovni rad etish (admin)\n' +
    '/stats — statistika (admin)\n' +
    '/providers — AI providerlar (admin)'
  );
});

// ===================================
// 20. STATUS
// ===================================

bot.onText(/^\/status$/i, msg => {
  saveUser(msg.from);

  const tier = activeTier(
    getUser(msg.from.id)
  );

  const plan = PLANS[tier];
  const used = getUsage(msg.from.id);

  return safeSend(
    msg.chat.id,
    `📊 <b>HISOBINGIZ</b>\n\n` +
    `Tarif: ${plan.name}\n` +
    `Bugungi foydalanish: ${used}/${plan.limit}\n` +
    `Qolgan limit: ${Math.max(0, plan.limit - used)}`
  );
});

// ===================================
// 21. ORDERS
// ===================================

bot.onText(/^\/orders$/i, msg => {
  const orders = isAdmin(msg.from.id)
    ? stmts.getAllOrders.all()
    : stmts.getUserOrders.all(msg.from.id);

  if (!orders.length) {
    return safeSend(
      msg.chat.id,
      'Buyurtmalar mavjud emas.'
    );
  }

  return sendLongMessage(
    msg.chat.id,
    orders.map(orderText).join('\n\n──────────\n\n')
  );
});


// ===================================
// 22. ADMIN KARTA SOZLASH
// ===================================

// Telegram ID ni tekshirish
bot.onText(/^\/myid(?:@\w+)?$/i, async msg => {
  const userId = msg.from.id;

  return safeSend(
    msg.chat.id,
    `🆔 Sizning Telegram ID: <code>${userId}</code>\n` +
    `⚙️ Botdagi ADMIN_CHAT_ID: <code>${ADMIN_ID}</code>\n\n` +
    `${isAdmin(userId)
      ? '✅ Siz admin sifatida tanildingiz.'
      : '❌ Siz admin sifatida tanilmadingiz. ADMIN_CHAT_ID ni tekshiring.'}`
  );
});

// Karta sozlash
bot.onText(
  /^\/setcard(?:@\w+)?\s+([\s\S]+)$/i,
  async (msg, match) => {
    try {
      // Admin tekshiruvi
      if (!isAdmin(msg.from.id)) {
        return safeSend(
          msg.chat.id,
          '❌ Sizda bu buyruqni ishlatish huquqi yo‘q.\n\n' +
          `Sizning ID: <code>${msg.from.id}</code>\n` +
          `Admin ID: <code>${ADMIN_ID}</code>`
        );
      }

      const parts = match[1].split('|');

      if (parts.length < 2) {
        return safeSend(
          msg.chat.id,
          '❌ Format noto‘g‘ri!\n\n' +
          'To‘g‘ri format:\n' +
          '<code>/setcard KARTA_RAQAMI | KARTA_EGASI</code>'
        );
      }

      const cardNumber = parts[0]
        .trim()
        .replace(/[\s-]/g, '');

      const cardHolder = parts
        .slice(1)
        .join('|')
        .trim();

      if (!/^\d{8,30}$/.test(cardNumber)) {
        return safeSend(
          msg.chat.id,
          '❌ Karta raqami noto‘g‘ri. Faqat raqam kiriting.'
        );
      }

      if (!cardHolder || cardHolder.length > 100) {
        return safeSend(
          msg.chat.id,
          '❌ Karta egasining ismini tekshiring.'
        );
      }

      // Bazaga saqlash
      setCard(cardNumber, cardHolder);

      // Saqlangan ma'lumotni qayta tekshirish
      const savedCard = getPaymentCard();

      if (
        !savedCard ||
        savedCard.cardNumber !== cardNumber ||
        savedCard.cardHolder !== cardHolder
      ) {
        throw new Error('Karta ma’lumotlari qayta tekshiruvdan o‘tmadi.');
      }

      return safeSend(
        msg.chat.id,
        '✅ <b>KARTA MUVAFFAQIYATLI SAQLANDI!</b>\n\n' +
        `💳 Karta: <code>${escapeHTML(savedCard.cardNumber)}</code>\n` +
        `👤 Karta egasi: ${escapeHTML(savedCard.cardHolder)}\n\n` +
        'Endi mijozlarga to‘lov kartasi avtomatik yuboriladi.'
      );

    } catch (error) {
      console.error('/setcard xatosi:', error);

      return safeSend(
        msg.chat.id,
        '❌ Kartani saqlashda xatolik yuz berdi.\n' +
        `Sabab: ${escapeHTML(error.message)}`
      );
    }
  }
);

// ===================================
// 23. ADMIN NARX BELGILASH
// ===================================

async function adminSetPrice(msg, orderId, amountText) {
  if (!isAdmin(msg.from.id)) return;

  const amount = parseMoney(amountText);
  const order = stmts.getOrder.get(orderId);

  if (!order) {
    return safeSend(msg.chat.id, 'Buyurtma topilmadi.');
  }

  if (amount === null) {
    return safeSend(
      msg.chat.id,
      'Narx noto‘g‘ri. Misol: /setprice 4 40000'
    );
  }

  const oldPrice = orderPrice(order);

  stmts.setOrderPrice.run(
    amount,
    amount,
    now(),
    orderId
  );

  stmts.addPriceHistory.run(
    orderId,
    order.user_id,
    amount,
    'admin',
    ADMIN_ID,
    oldPrice,
    'Admin narx belgiladi',
    now()
  );

  await safeSend(
    order.user_id,
    `💰 <b>BUYURTMANGIZ UCHUN NARX BELGILANDI!</b>\n\n` +
    `Buyurtma: #${orderId}\n` +
    `Narx: <b>${formatMoney(amount)}</b>\n\n` +
    'Narxga rozimisiz?',
    {
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: '✅ Roziman',
              callback_data: `price_accept_${orderId}`
            }
          ],
          [
            {
              text: '💬 Boshqa narx taklif qilish',
              callback_data: `price_negotiate_${orderId}`
            }
          ]
        ]
      }
    }
  );

  return safeSend(
    msg.chat.id,
    `✅ Buyurtma #${orderId} uchun narx mijozga yuborildi.`
  );
}

bot.onText(
  /^\/(?:setprice|price)\s+(\d+)\s+([\d\s.,]+)$/i,
  (msg, match) => {
    adminSetPrice(
      msg,
      Number(match[1]),
      match[2]
    ).catch(error => {
      console.error('Narx belgilash xatosi:', error);
    });
  }
);

// ===================================
// 24. ADMIN TARIF TO‘LOV SO‘ROVI
// ===================================

bot.onText(
  /^\/requestreceipt\s+(\d+)\s+([\d\s.,]+)\s+(plus|pro)$/i,
  async (msg, match) => {
    if (!isAdmin(msg.from.id)) return;

    const userId = Number(match[1]);
    const amount = parseMoney(match[2]);
    const tier = match[3].toLowerCase();

    if (!getUser(userId)) {
      return safeSend(
        msg.chat.id,
        'Foydalanuvchi topilmadi.'
      );
    }

    if (amount === null) {
      return safeSend(
        msg.chat.id,
        'Summa noto‘g‘ri.'
      );
    }

    await sendPaymentRequest(
      userId,
      tier,
      amount
    );

    return safeSend(
      msg.chat.id,
      '✅ To‘lov ko‘rsatmasi yuborildi.'
    );
  }
);

// ===================================
// 25. TO‘LOVNI TASDIQLASH
// ===================================

bot.onText(
  /^\/payment_ok\s+(\d+)(?:\s+([\d\s.,]+))?$/i,
  async (msg, match) => {
    if (!isAdmin(msg.from.id)) return;

    const paymentId = Number(match[1]);

    const overrideAmount = match[2]
      ? parseMoney(match[2])
      : null;

    const payment = stmts.getPayment.get(paymentId);

    if (!payment) {
      return safeSend(msg.chat.id, 'To‘lov topilmadi.');
    }

    if (payment.status !== 'pending') {
      return safeSend(
        msg.chat.id,
        'Bu to‘lov avval ko‘rib chiqilgan.'
      );
    }

    if (match[2] && overrideAmount === null) {
      return safeSend(
        msg.chat.id,
        'Kiritilgan summa noto‘g‘ri.'
      );
    }

    if (!getUser(payment.user_id)) {
      return safeSend(
        msg.chat.id,
        'Foydalanuvchi bazadan topilmadi.'
      );
    }

    // BUYURTMA TO‘LOVI
    if (payment.purpose === 'order') {
      if (overrideAmount !== null) {
        return safeSend(
          msg.chat.id,
          '❌ Buyurtma to‘lovida summani o‘zgartirish mumkin emas. Avval buyurtma narxini tekshiring.'
        );
      }

      try {
        const result = approveOrderPayment(paymentId);

        if (
          result === false ||
          result?.success === false ||
          result?.approved === false
        ) {
          return safeSend(
            msg.chat.id,
            '❌ Buyurtma to‘lovini tasdiqlab bo‘lmadi. To‘lov holatini tekshiring.'
          );
        }

        await safeSend(
          payment.user_id,
          `🎉 <b>BUYURTMA TO‘LOVI TASDIQLANDI!</b>\n\n` +
          `Buyurtma: #${payment.order_no}\n` +
          `Summa: ${formatMoney(payment.amount)}\n\n` +
          'To‘lovingiz qabul qilindi. Buyurtmangiz ustida ish boshlanadi.',
          MAIN_MENU
        );

        return safeSend(
          msg.chat.id,
          `✅ Buyurtma to‘lovi #${paymentId} tasdiqlandi.`
        );

      } catch (error) {
        console.error('Buyurtma to‘lovini tasdiqlash xatosi:', error);

        return safeSend(
          msg.chat.id,
          '❌ Buyurtma to‘lovini tasdiqlashda xatolik yuz berdi.'
        );
      }
    }

    // PLUS / PRO TARIF TO‘LOVI
    if (
      payment.purpose &&
      payment.purpose !== 'subscription'
    ) {
      return safeSend(
        msg.chat.id,
        '❌ Noma’lum to‘lov turi.'
      );
    }

    const tier = PLANS[payment.tier] &&
      payment.tier !== 'free'
      ? payment.tier
      : 'plus';

    const amount = overrideAmount ||
      Number(payment.amount);

    const expiresAt = now() +
      PLANS[tier].days * 86400;

    const approve = db.transaction(() => {
      if (overrideAmount !== null) {
        stmts.setPaymentAmount.run(
          overrideAmount,
          paymentId
        );
      }

      const result = stmts.approvePayment.run(
        now(),
        now(),
        paymentId
      );

      if (!result.changes) return false;

      stmts.setTier.run(
        tier,
        expiresAt,
        expiresAt,
        payment.user_id
      );

      return true;
    });

    if (!approve()) {
      return safeSend(
        msg.chat.id,
        'To‘lov allaqachon ko‘rib chiqilgan.'
      );
    }

    await safeSend(
      payment.user_id,
      `🎉 <b>TO‘LOV TASDIQLANDI!</b>\n\n` +
      `Tarif: ${tier.toUpperCase()}\n` +
      `Summa: ${formatMoney(amount)}\n` +
      'Amal qilish muddati: 30 kun\n\n' +
      'Tarifingiz faollashtirildi!',
      MAIN_MENU
    );

    return safeSend(
      msg.chat.id,
      `✅ To‘lov #${paymentId} tasdiqlandi.`
    );
  }
);

// ===================================
// 26. TO‘LOVNI RAD ETISH
// ===================================

bot.onText(
  /^\/payment_no\s+(\d+)$/i,
  async (msg, match) => {
    if (!isAdmin(msg.from.id)) return;

    const paymentId = Number(match[1]);
    const payment = stmts.getPayment.get(paymentId);

    if (!payment) {
      return safeSend(msg.chat.id, 'To‘lov topilmadi.');
    }

    if (payment.status !== 'pending') {
      return safeSend(
        msg.chat.id,
        'Bu to‘lov avval ko‘rib chiqilgan.'
      );
    }

    // BUYURTMA TO‘LOVINI RAD ETISH
    if (payment.purpose === 'order') {
      try {
        const result = rejectOrderPayment(paymentId);

        if (
          result === false ||
          result?.success === false ||
          result?.rejected === false
        ) {
          return safeSend(
            msg.chat.id,
            'To‘lov holatini o‘zgartirib bo‘lmadi.'
          );
        }

        await safeSend(
          payment.user_id,
          `❌ <b>BUYURTMA TO‘LOVI RAD ETILDI</b>\n\n` +
          `Buyurtma: #${payment.order_no}\n\n` +
          'Chek tekshiruvida muammo aniqlandi. Iltimos, admin bilan bog‘laning.'
        );

        return safeSend(
          msg.chat.id,
          `Buyurtma to‘lovi #${paymentId} rad etildi.`
        );

      } catch (error) {
        console.error('Buyurtma to‘lovini rad etish xatosi:', error);

        return safeSend(
          msg.chat.id,
          'Buyurtma to‘lovini rad etishda xatolik yuz berdi.'
        );
      }
    }

    // PLUS / PRO TO‘LOVINI RAD ETISH
    const result = stmts.rejectPayment.run(
      now(),
      paymentId
    );

    if (!result.changes) {
      return safeSend(
        msg.chat.id,
        'To‘lov holati o‘zgargan.'
      );
    }

    await safeSend(
      payment.user_id,
      '❌ To‘lov chekingiz rad etildi. Batafsil ma’lumot uchun admin bilan bog‘laning.'
    );

    return safeSend(
      msg.chat.id,
      `To‘lov #${paymentId} rad etildi.`
    );
  }
);

// ===================================
// 27. TARIF BERISH
// ===================================

bot.onText(
  /^\/grant\s+(\d+)\s+(free|plus|pro)(?:\s+(\d+))?$/i,
  async (msg, match) => {
    if (!isAdmin(msg.from.id)) return;

    const userId = Number(match[1]);
    const tier = match[2].toLowerCase();

    const days = Number(
      match[3] || (tier === 'free' ? 0 : 30)
    );

    const user = getUser(userId);

    if (!user) {
      return safeSend(
        msg.chat.id,
        'Foydalanuvchi topilmadi.'
      );
    }

    if (
      !Number.isSafeInteger(days) ||
      days < 0 ||
      days > 3650
    ) {
      return safeSend(
        msg.chat.id,
        'Kunlar soni 0 dan 3650 gacha bo‘lishi kerak.'
      );
    }

    const expiresAt = tier === 'free'
      ? 0
      : now() + days * 86400;

    stmts.setTier.run(
      tier,
      expiresAt,
      expiresAt,
      userId
    );

    await safeSend(
      userId,
      `✅ Sizga ${tier.toUpperCase()} tarifi berildi.\n` +
      `Muddati: ${days} kun`
    );

    return safeSend(
      msg.chat.id,
      '✅ Tarif yangilandi.'
    );
  }
);

// ===================================
// 28. BUYURTMANI RAD ETISH
// ===================================

bot.onText(
  /^\/reject\s+(\d+)\s+([\s\S]+)$/i,
  async (msg, match) => {
    if (!isAdmin(msg.from.id)) return;

    const orderId = Number(match[1]);
    const reason = match[2].trim();

    const order = stmts.getOrder.get(orderId);

    if (!order) {
      return safeSend(
        msg.chat.id,
        'Buyurtma topilmadi.'
      );
    }

    stmts.setOrderStatus.run(
      'rejected',
      'rejected',
      now(),
      orderId
    );

    await safeSend(
      order.user_id,
      `❌ Buyurtma #${orderId} rad etildi.\n\n` +
      `Sabab: ${escapeHTML(reason)}`
    );

    return safeSend(
      msg.chat.id,
      'Buyurtma rad etildi.'
    );
  }
);

// ===================================
// 29. BUYURTMANI YETKAZISH
// ===================================

bot.onText(
  /^\/deliver\s+(\d+)\s+([\s\S]+)$/i,
  async (msg, match) => {
    if (!isAdmin(msg.from.id)) return;

    const orderId = Number(match[1]);
    const delivery = match[2].trim();

    const order = stmts.getOrder.get(orderId);

    if (!order) {
      return safeSend(
        msg.chat.id,
        'Buyurtma topilmadi.'
      );
    }

    stmts.setOrderStatus.run(
      'completed',
      'completed',
      now(),
      orderId
    );

    await safeSend(
      order.user_id,
      `🎉 <b>BUYURTMANGIZ TAYYOR!</b>\n\n` +
      `Buyurtma #${orderId}\n\n` +
      `${escapeHTML(delivery)}`
    );

    return safeSend(
      msg.chat.id,
      '✅ Buyurtma mijozga yuborildi.'
    );
  }
);

// ===================================
// 30. STATISTIKA
// ===================================

bot.onText(/^\/stats$/i, msg => {
  if (!isAdmin(msg.from.id)) return;

  const stats = stmts.getStats.get();

  return safeSend(
    msg.chat.id,
    `📊 <b>BOT STATISTIKASI</b>\n\n` +
    `👥 Foydalanuvchilar: ${stats.users}\n` +
    `📦 Buyurtmalar: ${stats.orders}\n` +
    `💳 To‘lovlar: ${stats.payments}\n` +
    `🆕 Yangi buyurtmalar: ${stats.new_orders}\n` +
    `⏳ Kutilayotgan to‘lovlar: ${stats.pending_payments}\n` +
    `💬 Kelishuvlar: ${stats.negotiations}`
  );
});


// ===================================
// 30.1 RENDER SQLITE BACKUP EKSPORTI
// ===================================

bot.onText(/^\/exportdb$/i, async msg => {
  if (!isAdmin(msg.from.id)) return;

  if (msg.chat.type !== 'private') {
    return safeSend(
      msg.chat.id,
      '❌ Eksport faqat adminning shaxsiy chatida ishlaydi.'
    );
  }

  const backupPath = path.join(
    os.tmpdir(),
    `digital-shop-backup-${Date.now()}.sqlite`
  );

  try {
    await safeSend(
      msg.chat.id,
      '⏳ SQLite backup tayyorlanmoqda...'
    );

    await db.backup(backupPath);

    const info = await fs.stat(backupPath);

    if (info.size > 49 * 1024 * 1024) {
      throw new Error('Backup Telegram yuborish limitidan katta.');
    }

    await bot.sendDocument(
      msg.chat.id,
      backupPath,
      {
        caption:
          '✅ Render SQLite BACKUP\n' +
          `Hajmi: ${(info.size / 1024 / 1024).toFixed(2)} MB\n` +
          'Bu asl bazaga tegmaydigan zaxira nusxasi.'
      }
    );

    console.log('✅ SQLITE BACKUP ADMIN GA YUBORILDI');

  } catch (error) {
    console.error('❌ BACKUP EXPORT XATOSI:', error.message);

    await safeSend(
      msg.chat.id,
      '❌ Backup eksportida xatolik. Render loglarini tekshiring.'
    );

  } finally {
    await fs.unlink(backupPath).catch(() => { });
  }
});

// ===================================
// 31. AI PROVIDERLAR
// ===================================

bot.onText(/^\/providers$/i, async msg => {
  if (!isAdmin(msg.from.id)) return;

  try {
    const providers = await listAIProviders();

    const lines = providers.map(item =>
      `${item.configured ? '✅' : '❌'} ` +
      `${item.provider}: ${item.model}`
    ).join('\n');

    return safeSend(
      msg.chat.id,
      `<b>🤖 AI PROVIDERLAR</b>\n\n${escapeHTML(lines)}`
    );

  } catch (error) {
    return safeSend(
      msg.chat.id,
      `Xatolik: ${escapeHTML(error.message)}`
    );
  }
});

// ===================================
// 32. CALLBACK QUERY
// ===================================

bot.on('callback_query', async query => {
  const userId = query.from.id;
  const data = query.data || '';

  try {
    if (data === 'show_plans') {
      await bot.answerCallbackQuery(query.id);
      return showPlans(userId);
    }

    // TARIF SOTIB OLISH
    if (
      data === 'buy_plus' ||
      data === 'buy_pro'
    ) {
      const tier = data.slice(4);

      await bot.answerCallbackQuery(query.id);

      return sendPaymentRequest(
        userId,
        tier,
        PLANS[tier].price
      );
    }

    // NARXNI QABUL QILISH
    const acceptMatch = data.match(
      /^price_accept_(\d+)$/
    );

    if (acceptMatch) {
      const orderId = Number(acceptMatch[1]);
      const order = stmts.getOrder.get(orderId);

      if (
        !order ||
        Number(order.user_id) !== Number(userId)
      ) {
        return bot.answerCallbackQuery(
          query.id,
          { text: 'Buyurtma topilmadi.' }
        );
      }

      if (!orderPrice(order)) {
        return bot.answerCallbackQuery(
          query.id,
          { text: 'Narx hali belgilanmagan.' }
        );
      }

      if (
        order.payment_status === 'paid' ||
        order.payment_status === 'awaiting_payment'
      ) {
        return bot.answerCallbackQuery(
          query.id,
          { text: 'Bu buyurtma uchun to‘lov jarayoni boshlangan.' }
        );
      }

      stmts.setOrderStatus.run(
        'accepted',
        'accepted',
        now(),
        orderId
      );

      stmts.setOrderPaymentStatus.run(
        'awaiting_payment',
        now(),
        orderId
      );

      await bot.answerCallbackQuery(
        query.id,
        { text: 'Narx qabul qilindi.' }
      );

      await safeSend(
        userId,
        `✅ Buyurtma #${orderId} narxini qabul qildingiz.`
      );

      const updatedOrder = stmts.getOrder.get(orderId);

      await sendOrderPaymentRequest(updatedOrder);

      return notifyAdmin(
        `✅ Mijoz buyurtma #${orderId} narxini qabul qildi.\n` +
        `Narx: ${formatMoney(orderPrice(updatedOrder))}`
      );
    }

    // BOSHQA NARX TAKLIF QILISH
    const negotiateMatch = data.match(
      /^price_negotiate_(\d+)$/
    );

    if (negotiateMatch) {
      const orderId = Number(negotiateMatch[1]);
      const order = stmts.getOrder.get(orderId);

      if (
        !order ||
        Number(order.user_id) !== Number(userId)
      ) {
        return bot.answerCallbackQuery(
          query.id,
          { text: 'Buyurtma topilmadi.' }
        );
      }

      setSession(
        userId,
        'price_negotiation',
        { orderId }
      );

      await bot.answerCallbackQuery(query.id);

      return safeSend(
        userId,
        '💬 Qancha narx taklif qilasiz?\n\nMasalan: 40000'
      );
    }

    await bot.answerCallbackQuery(query.id);

  } catch (error) {
    console.error('Callback xatosi:', error);

    await bot.answerCallbackQuery(
      query.id,
      { text: 'Xatolik yuz berdi.' }
    ).catch(() => { });
  }
});

// ===================================
// 33. ASOSIY MESSAGE HANDLER
// ===================================

bot.on('message', async msg => {
  try {
    if (!msg.from || msg.from.is_bot) return;

    saveUser(msg.from);

    const session = getSession(msg.from.id);

    // TO‘LOV CHEKI
    if (
      msg.photo &&
      session?.state === 'payment_receipt'
    ) {
      return handleReceipt(msg, session);
    }

    // MATN
    if (msg.text) {
      return handleTextMessage(msg);
    }

  } catch (error) {
    console.error('Message handler xatosi:', error);

    await safeSend(
      msg.chat.id,
      '❌ Xatolik yuz berdi. Qayta urinib ko‘ring.'
    );
  }
});

// ===================================
// 34. XATOLIKLAR
// ===================================

bot.on('polling_error', error => {
  console.error(
    'Telegram polling error:',
    error.message
  );

  if (error.response?.body) {
    console.error(
      'Telegram javobi:',
      error.response.body
    );
  }
});

bot.on('webhook_error', error => {
  console.error(
    'Telegram webhook error:',
    error.message
  );
});

bot.on('error', error => {
  console.error(
    'Bot xatosi:',
    error.message
  );
});

// ===================================
// 35. ISHGA TUSHISH
// ===================================

console.log('================================');
console.log('🚀 DIGITAL SHOP UZ ISHGA TUSHDI');
console.log('================================');
console.log('✅ Telegram polling');
console.log('✅ FREE / PLUS / PRO');
console.log('✅ AI SYSTEM');
console.log('✅ ORDER SYSTEM');
console.log('✅ PAYMENT SYSTEM');
console.log('✅ ORDER PAYMENT');
console.log('✅ CARD SETTINGS');
console.log('✅ PRICE NEGOTIATION');
console.log('✅ ADMIN PANEL');
console.log('================================');

// ===================================
// 36. TO‘XTATISH
// ===================================

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) return;

  shuttingDown = true;

  console.log(
    `${signal}: Bot to‘xtatilmoqda...`
  );

  try {
    await bot.stopPolling();
  } catch (error) {
    console.error(
      'Pollingni to‘xtatish xatosi:',
      error.message
    );
  }

  try {
    db.close();
  } catch (error) {
    console.error(
      'Database yopish xatosi:',
      error.message
    );
  }

  process.exit(0);
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

// ===================================
// 37. SERVER ISHLASHINI TEKSHIRISH
// ===================================

console.log('🤖 Telegram bot faol');
console.log('⏰ ' + new Date().toLocaleString());

process.on('uncaughtException', err => {
  console.error('❌ Kutilmagan xato:', err);
});

process.on('unhandledRejection', reason => {
  console.error('❌ Promise xatosi:', reason);
});

const PORT = process.env.PORT || 3000;

const app = express();

app.get('/', (req, res) => {
  res.status(200).send('🚀 DIGITAL SHOP UZ ISHLAYAPTI');
});

app.get('/health', (req, res) => {
  res.status(200).json({
    status: 'OK',
    bot: 'running',
    time: new Date().toISOString()
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`🌐 HTTP SERVER: ${PORT}`);
});
