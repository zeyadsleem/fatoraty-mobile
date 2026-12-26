import { View, Text, StyleSheet, ScrollView, Pressable, Linking, Alert, useColorScheme } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import {
	claimReminder,
	dashboard,
	isIdempotencyConflict,
	money,
	newIdempotencyKey,
	recordPayment,
	type Invoice
} from '../src/shared/api';

const C = { bg: '#FFF8F1', card: '#fff', text: '#23150C', muted: '#7A6A5E', brand: '#E86A17', green: '#1B8A4B', red: '#D64545', amber: '#B7791F' };
const D = { ...C, bg: '#17110D', card: '#241A13', text: '#FFF3E8', muted: '#C9B4A3' };
const label: Record<string, [string, string]> = {
	paid: ['مدفوعة', C.green],
	sent: ['مرسلة', C.amber],
	overdue: ['متأخرة', C.red],
	draft: ['مسودة', C.muted],
	cancelled: ['ملغية', C.muted]
};

export default function Invoices() {
	const t = useColorScheme() === 'dark' ? D : C;
	const qc = useQueryClient();
	const q = useQuery({ queryKey: ['dash'], queryFn: dashboard });
	// Stable payment key per invoice intent so a retry cannot double-pay.
	const payKeys = useRef<Record<string, string>>({});

	const remind = useMutation({
		mutationFn: (inv: Invoice) => claimReminder(inv.id),
		onSuccess: async (r) => {
			await qc.invalidateQueries({ queryKey: ['dash'] });
			if (r.claimed && r.phone) {
				Linking.openURL(`https://wa.me/${r.phone}?text=${encodeURIComponent(r.message)}`);
			} else if (r.reason === 'already_paid') {
				Alert.alert('الفاتورة مدفوعة', 'مش محتاجة تذكير.');
			} else {
				Alert.alert('اتذكّر النهاردة', 'بعتنا تذكير للفاتورة دي النهاردة خلاص.');
			}
		},
		onError: async (e: Error) => {
			// Stale snapshot (e.g. invoice already paid elsewhere): refresh so
			// the list stops offering actions on old state.
			await qc.invalidateQueries({ queryKey: ['dash'] });
			Alert.alert('حصلت مشكلة', e.message);
		}
	});

	const pay = useMutation({
		mutationFn: (inv: Invoice) => {
			payKeys.current[inv.id] ??= newIdempotencyKey();
			return recordPayment({ invoiceId: inv.id, amount: inv.remaining, idempotencyKey: payKeys.current[inv.id] });
		},
		onSuccess: async (_r, inv) => {
			delete payKeys.current[inv.id];
			await qc.invalidateQueries({ queryKey: ['dash'] });
			Alert.alert('اتسجل الدفع', inv.code);
		},
		onError: async (e: Error, inv) => {
			// Always refresh: a stale remaining amount must not keep being
			// offered (and rejected) in a loop.
			await qc.invalidateQueries({ queryKey: ['dash'] });
			if (isIdempotencyConflict(e)) {
				// The original payment landed (lost response) with a different
				// amount; rotate the key so the next tap is a fresh intent
				// against the refreshed remaining balance.
				delete payKeys.current[inv.id];
				Alert.alert(
					'الدفعة الأصلية محفوظة',
					'المبلغ المعدّل ما اتسجلش عشان الدفعة الأصلية وصلت قبل كده. راجع المتبقي بعد التحديث وادفع من جديد لو لسه فيه متبقي.'
				);
			} else {
				// Timeout/unknown or stale-amount rejection: the key is either
				// replay-safe (same payload) or was never burned server-side.
				Alert.alert('حصلت مشكلة', e.message);
			}
		}
	});

	return (
		<ScrollView style={{ backgroundColor: t.bg }} contentContainerStyle={s.p}>
			<Text style={[s.h, { color: t.text }]}>الفواتير</Text>
			{q.isLoading && <Text style={{ color: t.text }}>بنحمّل…</Text>}
			{q.isError && <Text style={{ color: t.red }}>مش قادرين نوصل للسيرفر، جرّب تاني.</Text>}
			{q.data?.invoices.length === 0 && <Text style={{ color: t.muted }}>لسه مفيش فواتير، اعمل أول فاتورة.</Text>}
			{q.data?.invoices.map((i) => (
				<View key={i.id} style={[s.item, { backgroundColor: t.card }]}>
					<View style={{ flex: 1 }}>
						<Text style={{ color: t.text, fontWeight: '800' }}>{i.client}</Text>
						<Text style={{ color: t.muted }}>
							{i.code} · {money(i.total)}
							{i.paid > 0 && i.remaining > 0 ? ` · اتدفع ${money(i.paid)}` : ''} · {label[i.status][0]}
						</Text>
					</View>
					{i.remaining > 0 && i.status !== 'cancelled' && (
						<View style={s.actions}>
							<Pressable
								style={[s.btn, remind.isPending && s.disabled]}
								disabled={remind.isPending}
								onPress={() => remind.mutate(i)}>
								<Text style={s.btnText}>تذكير واتساب</Text>
							</Pressable>
							<Pressable
								style={[s.btn, s.payBtn, pay.isPending && s.disabled]}
								disabled={pay.isPending}
								onPress={() => pay.mutate(i)}>
								<Text style={s.btnText}>تسجيل دفع {money(i.remaining)}</Text>
							</Pressable>
						</View>
					)}
				</View>
			))}
		</ScrollView>
	);
}
const s = StyleSheet.create({
	p: { padding: 20, gap: 12 },
	h: { fontSize: 28, fontWeight: '900' },
	item: { borderRadius: 16, padding: 16, flexDirection: 'row-reverse', gap: 10, alignItems: 'center' },
	actions: { gap: 8 },
	btn: { backgroundColor: '#1B8A4B', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, minHeight: 48, justifyContent: 'center' },
	payBtn: { backgroundColor: '#E86A17' },
	disabled: { opacity: 0.5 },
	btnText: { color: '#fff', fontWeight: '700' }
});
