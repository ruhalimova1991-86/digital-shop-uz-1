# Digital Shop UZ 2.0

Telegram platform for AI assistance and digital services. Node.js 18+.

## What is included
- Uzbek Telegram interface and main menu.
- Multi-provider AI router: Gemini, OpenAI, Anthropic/Claude, xAI/Grok, OpenRouter, DeepSeek and Groq.
- Automatic fallback to the next configured provider when one fails.
- Free/Plus/Pro daily AI request limits.
- Digital service order flow (website, Telegram bot/Web App, design, AI automation, copy/translation).
- SQLite persistence for users, sessions, orders, payments and AI usage.
- Admin commands: `/orders`, `/approve`, `/reject`, `/deliver`, `/stats`, `/providers`, `/grant`, `/payment_ok`, `/payment_no`.
- Manual receipt review. No payment is marked as paid automatically.

## Setup
1. Install Node.js 18 or newer.
2. Copy `.env.example` to `.env`.
3. Fill `BOT_TOKEN` and `ADMIN_CHAT_ID`.
4. Add API keys for providers you actually have access to. Providers without keys are skipped.
5. Run:
   ```bash
   npm install
   npm start
   ```

## Admin commands
- `/orders` — latest 10 orders; `/orders 25` — latest 25.
- `/approve 12` — approve order #12.
- `/reject 12 reason` — reject order with reason.
- `/deliver 12 https://example.com delivered` — send delivery link/note.
- `/stats` — summary statistics.
- `/providers` — configured AI providers (does not guarantee their API is currently healthy).
- `/grant 123456789 plus 30` — manually grant Plus for 30 days.
- `/grant 123456789 pro 30` — manually grant Pro for 30 days.
- `/grant 123456789 free` — reset to Free.
- `/requestreceipt 123456789 50000 plus` — send the exact amount and payment instructions to a user. Replace the example ID and amount.
- `/payment_ok 5` and `/payment_no 5` — review receipt #5.

## Existing database
The app defaults to `database.sqlite` in this folder. To migrate an existing SQLite database, stop the bot, back up the old database, copy it into this folder as `database.sqlite`, then start the app. New tables and missing columns are created automatically. Keep the original backup until you verify orders and user records.

## Important configuration notes
- `PAYMENT_CARD` and `PAYMENT_CARD_HOLDER` only display payment details. This version uses manual receipt review; it is not connected to Click, Payme, Uzum Bank or another payment gateway. A real gateway requires merchant credentials, webhook configuration and end-to-end testing.
- AI providers are not automatically activated by installing the code. You must obtain and enter a valid API key for each provider you want to use. API usage may incur charges; set provider-side spending limits.
- Plus/Pro prices are intentionally not hardcoded. Set and disclose transparent prices and terms before accepting payments.
- Do not put Telegram tokens or API keys in source code or share `.env`. If a key was exposed, revoke/rotate it.
- Configure privacy notice, terms, refund rules, support contact and age-appropriate service policies before public launch.
- `/providers` shows configured keys/models only; it is not a live health-check call.

## Checks
Run `npm run check` for JavaScript syntax checks.
