import { Bot, webhookCallback } from 'grammy';
import { validateInitData } from './auth';

export interface Env {
  DB: D1Database;
  BOT_TOKEN: string;
  WEBHOOK_SECRET: string;
  WEBAPP_URL: string;
  ADMIN_TELEGRAM_IDS: string; // "123456789,987654321"
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

function createBot(env: Env) {
  const bot = new Bot(env.BOT_TOKEN);

  bot.command('start', async (ctx) => {
    const user = ctx.from;
    if (!user) return;

    const payload = ctx.match?.trim();
    const refId =
      payload?.startsWith('ref_') && !Number.isNaN(Number(payload.slice(4)))
        ? Number(payload.slice(4))
        : null;

    await env.DB.prepare(
      `INSERT OR IGNORE INTO users (telegram_id, username, first_name, referrer_id)
       VALUES (?, ?, ?, ?)`
    )
      .bind(user.id, user.username ?? null, user.first_name ?? null, refId === user.id ? null : refId)
      .run();

    await ctx.reply(
      'Welcome to <b>PlainlyAI Studio</b>.\nTap below to browse curated AI prompt packs & digital tools.',
      {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [[{ text: 'Open Studio', web_app: { url: env.WEBAPP_URL } }]],
        },
      }
    );
  });

  bot.command('paysupport', async (ctx) => {
    await ctx.reply(
      'For payment questions or refunds regarding Telegram Stars orders, contact support: @YourSupportHandle'
    );
  });

  // Обязательное подтверждение перед списанием Stars
  bot.on('pre_checkout_query', async (ctx) => {
    const payload = ctx.preCheckoutQuery.invoice_payload;
    if (!payload.startsWith('order:')) {
      return ctx.answerPreCheckoutQuery(false, { error_message: 'Invalid order payload' });
    }
    await ctx.answerPreCheckoutQuery(true);
  });

  // Идемпотентная обработка успешной оплаты и выдача товара без S3
  bot.on('message:successful_payment', async (ctx) => {
    const payment = ctx.message.successful_payment;
    const chargeId = payment.telegram_payment_charge_id;
    const orderId = Number(payment.invoice_payload.split(':')[1]);

    if (!orderId) return;

    // Обновляем заказ только если он ещё не был оплачен (защита от дублей)
    const updateRes = await env.DB.prepare(
      `UPDATE orders
       SET status = 'paid', telegram_payment_charge_id = ?
       WHERE id = ? AND status = 'pending'`
    )
      .bind(chargeId, orderId)
      .run();

    if (!updateRes.meta.changes) return;

    const order = await env.DB.prepare(
      `SELECT p.title, p.delivery_file_id, p.delivery_text
       FROM orders o
       JOIN products p ON p.id = o.product_id
       WHERE o.id = ?`
    )
      .bind(orderId)
      .first<{ title: string; delivery_file_id: string | null; delivery_text: string | null }>();

    if (!order) return;

    if (order.delivery_file_id) {
      await ctx.replyWithDocument(order.delivery_file_id, {
        caption: `Thank you! Here is your pack: <b>${order.title}</b>`,
        parse_mode: 'HTML',
      });
    } else {
      await ctx.reply(
        `Thank you! Order #${orderId} (<b>${order.title}</b>) confirmed.\n\n${order.delivery_text ?? ''}`,
        { parse_mode: 'HTML' }
      );
    }
  });

  return bot;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const bot = createBot(env);

    // 1. Webhook от Telegram
    if (request.method === 'POST' && url.pathname === '/api/v1/webhooks/telegram') {
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
      if (secret !== env.WEBHOOK_SECRET) {
        return new Response('Forbidden', { status: 403 });
      }
      const handleUpdate = webhookCallback(bot, 'cloudflare-mod');
      return handleUpdate(request);
    }

    // 2. Авторизация всех остальных /api/v1/* запросов по initData
    if (url.pathname.startsWith('/api/v1/')) {
      const authHeader = request.headers.get('Authorization') ?? '';
      const rawInitData = authHeader.startsWith('tma ') ? authHeader.slice(4).trim() : '';
      const tgUser = await validateInitData(rawInitData, env.BOT_TOKEN);

      if (!tgUser) {
        return json({ error: 'Invalid or expired initData' }, 401);
      }

      const adminIds = new Set(
        (env.ADMIN_TELEGRAM_IDS ?? '')
          .split(',')
          .map((id) => Number(id.trim()))
          .filter(Boolean)
      );

      // GET /api/v1/catalog
      if (request.method === 'GET' && url.pathname === '/api/v1/catalog') {
        const { results } = await env.DB.prepare(
          `SELECT id, slug, title, description, price_stars FROM products WHERE is_active = 1`
        ).all();
        return json({ items: results });
      }

      // GET /api/v1/profile
      if (request.method === 'GET' && url.pathname === '/api/v1/profile') {
        const { results: orders } = await env.DB.prepare(
          `SELECT o.id, p.title, o.amount_stars, o.status, o.created_at
           FROM orders o
           JOIN products p ON p.id = o.product_id
           WHERE o.user_id = ?
           ORDER BY o.created_at DESC
           LIMIT 20`
        )
          .bind(tgUser.id)
          .all();

        return json({
          telegram_id: tgUser.id,
          username: tgUser.username ?? null,
          is_admin: adminIds.has(tgUser.id),
          orders,
        });
      }

      // POST /api/v1/orders/checkout (создание счёта в Telegram Stars)
      if (request.method === 'POST' && url.pathname === '/api/v1/orders/checkout') {
        const body = (await request.json()) as { productId?: number };
        const product = await env.DB.prepare(
          `SELECT id, title, price_stars FROM products WHERE id = ? AND is_active = 1`
        )
          .bind(Number(body.productId))
          .first<{ id: number; title: string; price_stars: number }>();

        if (!product || product.price_stars <= 0) {
          return json({ error: 'Product not found or free' }, 404);
        }

        const insertRes = await env.DB.prepare(
          `INSERT INTO orders (user_id, product_id, status, amount_stars)
           VALUES (?, ?, 'pending', ?)`
        )
          .bind(tgUser.id, product.id, product.price_stars)
          .run();

        const orderId = Number(insertRes.meta.last_row_id);

        const invoiceLink = await bot.api.createInvoiceLink(
          product.title,
          'Instant delivery inside Telegram',
          `order:${orderId}:user:${tgUser.id}`,
          '', // Для Stars (XTR) provider_token пустой
          'XTR',
          [{ label: product.title, amount: product.price_stars }]
        );

        return json({ order_id: orderId, invoice_link: invoiceLink });
      }
    }

    return new Response('Not Found', { status: 404 });
  },
};
