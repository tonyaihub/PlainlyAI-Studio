CREATE TABLE IF NOT EXISTS users (
  telegram_id INTEGER PRIMARY KEY,
  username TEXT,
  first_name TEXT,
  role TEXT NOT NULL DEFAULT 'user', -- 'user' | 'admin'
  referrer_id INTEGER,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  price_stars INTEGER NOT NULL DEFAULT 0,
  delivery_file_id TEXT, -- Telegram file_id (заменяет S3 при $0)
  delivery_text TEXT,    -- Или готовый текст/ссылка
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'paid'
  amount_stars INTEGER NOT NULL,
  telegram_payment_charge_id TEXT UNIQUE, -- Защита от двойной выдачи
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  FOREIGN KEY (user_id) REFERENCES users(telegram_id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

-- Тестовый товар для проверки
INSERT OR IGNORE INTO products (slug, title, description, price_stars, delivery_text)
VALUES ('starter-pack', 'AI Starter Prompts (50x)', '50 curated prompts for YouTube, marketing & copywriting.', 50, 'Your pack is ready: https://t.me/+YourPrivatePackLink');
