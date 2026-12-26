# فاتورتي Fatoraty
Expo RN + Hono/oRPC + Cloudflare. انظر docs/PRD.md و docs/SRS.md.
تشغيل: cd apps/mobile && npx expo start (امسح QR بتطبيق Expo Go)
API: apps/api (Hono Worker)
API live: https://fatoraty-api.zeyadsleem1.workers.dev (D1 + Better Auth، تسجيل دخول مطلوب)
اختبارات التزامن: cd apps/api && ./node_modules/.bin/tsx --test test/concurrency.test.ts
