import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { bearer } from 'better-auth/plugins';
import { drizzle } from 'drizzle-orm/d1';
import * as schema from './db/schema';

export interface Env {
	DB: D1Database;
	BETTER_AUTH_SECRET?: string;
	BETTER_AUTH_URL?: string;
}

export interface Actor {
	id: string;
	role: string;
	plan: string;
}

// Fail closed: without DB + secret there is no auth and no fallback role.
export function createAuth(env: Env) {
	if (!env?.DB || !env?.BETTER_AUTH_SECRET) return null;
	return betterAuth({
		database: drizzleAdapter(drizzle(env.DB, { schema }), { provider: 'sqlite', schema }),
		secret: env.BETTER_AUTH_SECRET,
		baseURL: env.BETTER_AUTH_URL,
		emailAndPassword: { enabled: true },
		plugins: [bearer()],
		user: {
			additionalFields: {
				role: { type: 'string', defaultValue: 'owner', input: false },
				plan: { type: 'string', defaultValue: 'free', input: false }
			}
		},
		trustedOrigins: ['fatoraty://', 'exp://']
	});
}

export async function requireActor(env: Env, headers: Headers): Promise<Actor | null> {
	const auth = createAuth(env);
	if (!auth) return null;
	try {
		const s = await auth.api.getSession({ headers });
		if (!s?.user) return null;
		const u = s.user as { id: string; role?: string; plan?: string };
		return { id: u.id, role: u.role ?? 'viewer', plan: u.plan ?? 'free' };
	} catch {
		return null; // any auth lookup error denies the request
	}
}
