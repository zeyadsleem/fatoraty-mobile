import { Tabs } from 'expo-router';
import { QueryClient, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { Home, Receipt, Users, PlusCircle } from 'lucide-react-native';
import { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, Alert } from 'react-native';
import { signIn, signUp } from '../src/shared/api';

// Bounded retries with exponential backoff + jitter for reads; mutations are
// never auto-retried (the user retries with the same idempotency key, which
// the server replays safely). Requests themselves time out in api.ts.
const qc = new QueryClient({
	defaultOptions: {
		queries: {
			retry: 2,
			retryDelay: (attempt) => Math.min(8000, 1000 * 2 ** attempt) + Math.random() * 500
		},
		mutations: { retry: false }
	}
});

function Login({ onDone }: { onDone: () => void }) {
	const [name, setName] = useState('');
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [register, setRegister] = useState(false);
	const m = useMutation({
		mutationFn: () => (register ? signUp(name || 'مستخدم فاتورتي', email.trim(), password) : signIn(email.trim(), password)),
		onSuccess: onDone,
		onError: (e: Error) => Alert.alert('مش قادرين ندخّلّك', e.message)
	});
	return (
		<View style={s.p}>
			<Text style={s.h}>فاتورتي</Text>
			<Text style={s.sub}>{register ? 'اعمل حسابك وابدأ أول فاتورة' : 'سجل دخولك عشان تشوف فواتيرك'}</Text>
			{register && <TextInput style={s.in} placeholder="الاسم" value={name} onChangeText={setName} />}
			<TextInput style={s.in} placeholder="البريد الإلكتروني" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
			<TextInput style={s.in} placeholder="كلمة المرور" secureTextEntry value={password} onChangeText={setPassword} />
			<Pressable
				style={[s.btn, m.isPending && s.disabled]}
				disabled={m.isPending || !email || password.length < 8}
				onPress={() => m.mutate()}>
				<Text style={s.btnText}>{m.isPending ? 'لحظة…' : register ? 'إنشاء حساب' : 'دخول'}</Text>
			</Pressable>
			<Pressable onPress={() => setRegister(!register)} style={s.link}>
				<Text style={s.linkText}>{register ? 'عندك حساب؟ سجل دخول' : 'أول مرة؟ اعمل حساب'}</Text>
			</Pressable>
		</View>
	);
}

export default function Layout() {
	const [authed, setAuthed] = useState(false);
	return (
		<QueryClientProvider client={qc}>
			{!authed ? (
				<Login onDone={() => setAuthed(true)} />
			) : (
				<Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: '#E86A17' }}>
					<Tabs.Screen name="index" options={{ title: 'الرئيسية', tabBarIcon: ({ color }) => <Home color={color} /> }} />
					<Tabs.Screen name="invoices" options={{ title: 'الفواتير', tabBarIcon: ({ color }) => <Receipt color={color} /> }} />
					<Tabs.Screen name="clients" options={{ title: 'العملاء', tabBarIcon: ({ color }) => <Users color={color} /> }} />
					<Tabs.Screen name="new" options={{ title: 'فاتورة جديدة', tabBarIcon: ({ color }) => <PlusCircle color={color} /> }} />
				</Tabs>
			)}
		</QueryClientProvider>
	);
}

const s = StyleSheet.create({
	p: { padding: 20, gap: 14, backgroundColor: '#FFF8F1', flex: 1, justifyContent: 'center' },
	h: { fontSize: 34, fontWeight: '900', color: '#23150C' },
	sub: { color: '#7A6A5E', marginBottom: 6 },
	in: { backgroundColor: '#fff', borderRadius: 14, padding: 16, fontSize: 16, minHeight: 52 },
	btn: { backgroundColor: '#E86A17', borderRadius: 14, padding: 16, alignItems: 'center', minHeight: 52 },
	disabled: { opacity: 0.5 },
	btnText: { color: '#fff', fontWeight: '800', fontSize: 17 },
	link: { alignItems: 'center', padding: 10, minHeight: 48, justifyContent: 'center' },
	linkText: { color: '#E86A17', fontWeight: '700' }
});
