# SRS — فاتورتي
## Stack (قواعد زياد، مكتبات جاهزة لا بناء من الصفر)
- Mobile: Expo SDK 58 + React Native + TypeScript strict + Expo Router
- Data: TanStack Query, Forms: TanStack Form + Zod, Lists: FlashList/TanStack Virtual عند الحاجة
- Icons: Lucide (@lucide/react-native), Animation: Reanimated, Toast: Sonner Native, i18n: i18next, Date: date-fns
- Backend منفصل: Hono + oRPC (عقد مشترك Zod) على Cloudflare Workers، نشر Alchemy (local state)
- Onion: domain نقي -> services -> infrastructure -> Hono/oRPC adapters
- Frontend: feature architecture (features/*, shared/ui, tokens)
- DB إنتاج: D1 + Drizzle, Auth: Better Auth + RBAC (مرحلة الإنتاج؛ MVP demo seed)
- CI: typecheck + tests + bundle check
## متطلبات وظيفية
FR1 لوحة بمؤشرات حقيقية محسوبة. FR2 فواتير: إنشاء/حالة/بحث/فلترة. FR3 عملاء. FR4 تذكير واتساب برابط جاهز. FR5 حسابات: مجموع بنود، خصم، ضريبة، تقريب مركزي، متأخر بعد الاستحقاق.
## غير وظيفية
RTL كامل، تباين مقاس، لمس 48px، تحميل فوري، أخطاء واضحة، لا بيانات وهمية في المؤشرات (seed demo معلن).
## API
GET /health, GET /rpc/dashboard, GET /rpc/invoices, POST /rpc/invoices (oRPC contract في packages/contracts)

## حالة الإنتاج 2026-12-24 (إصلاح Race Conditions)
- Backend live: https://fatoraty-api.zeyadsleem1.workers.dev — Hono + oRPC contract، D1 `fatoraty-db` + Drizzle schema، Better Auth (email/password + bearer) + RBAC (owner/member/viewer) وplan (free/pro) غير قابلين للتعيين من العميل.
- عزل owner_id في كل استعلام وقيد. عملاء وفواتير وبنود ودفعات وتذكيرات حقيقية في D1، لا seed في ذاكرة Worker.
- ترقيم فواتير ذري داخل INSERT مع UNIQUE(owner_id, number) وretry محدود؛ idempotency إلزامي لإنشاء الفاتورة والدفع مع UNIQUE(owner_id, idempotency_key) وإعادة النتيجة الأصلية.
- الدفع محروس داخل SQL/batch: لا تجاوز للإجمالي، لا دفع مكرر، الحالة paid في نفس تحديث المال. التذكير claim ذري واحد لكل فاتورة/قناة/يوم ولا يُرسل بعد الدفع.
- حد الخطة المجانية 10 فواتير/شهر مفروض داخل جملة الإدخال نفسها.
- موبايل: شاشة دخول/تسجيل، useMutation + تعطيل الزر + invalidate بعد النجاح، مفاتيح idempotency ثابتة لكل نية إنشاء/دفع.
- اختبارات: apps/api/test/concurrency.test.ts (7 اختبارات) + تحقق live بطلبات متوازية حقيقية.
- متبقٍ بصراحة: حفظ التوكن في الذاكرة فقط (يحتاج expo-secure-store)، لا PDF/تقارير/دفع إلكتروني، لا تعديل/حذف فاتورة بعد، لا Expo Go link (يحتاج Expo login من زياد)، لا GitHub repo بعد.
