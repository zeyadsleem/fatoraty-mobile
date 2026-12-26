import { View, Text, TextInput, Pressable, StyleSheet, Alert } from 'react-native';
import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { createInvoice, isIdempotencyConflict, newIdempotencyKey } from '../src/shared/api';

export default function New() {
	const [client, setClient] = useState('');
	const [phone, setPhone] = useState('');
	const [amount, setAmount] = useState('');
	const [desc, setDesc] = useState('خدمة');
	// One idempotency key per form intent: double-tap/retry reuses it, so the
	// server returns the original invoice instead of duplicating it.
	const keyRef = useRef(newIdempotencyKey());
	const qc = useQueryClient();
	const m = useMutation({
		mutationFn: () =>
			createInvoice({
				clientName: client.trim(),
				clientPhone: phone.trim() || undefined,
				lines: [{ description: desc, qty: 1, unitPrice: Number(amount) || 0 }],
				dueDate: new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10),
				idempotencyKey: keyRef.current
			}),
		onSuccess: async (r) => {
			await qc.invalidateQueries({ queryKey: ['dash'] });
			keyRef.current = newIdempotencyKey();
			setClient('');
			setPhone('');
			setAmount('');
			Alert.alert('اتعملت الفاتورة', r.invoice.code);
		},
		onError: async (e: Error) => {
			await qc.invalidateQueries({ queryKey: ['dash'] });
			if (isIdempotencyConflict(e)) {
				// Original invoice was saved (lost response) and this edit was
				// rejected with 409: keep the form as-is, rotate the key so a
				// deliberate second tap creates the edited invoice separately.
				keyRef.current = newIdempotencyKey();
				Alert.alert(
					'الفاتورة الأصلية محفوظة',
					'التعديل ده ما اتنفذش عشان العملية الأصلية وصلت قبل كده. لو عايز الفاتورة المعدّلة كفاتورة جديدة، دوس إنشاء تاني.'
				);
			} else {
				// Timeout/unknown outcome: keep the same key so retrying the
				// same payload replays instead of duplicating.
				Alert.alert('حصلت مشكلة', e.message);
			}
		}
	});
	const valid = client.trim().length > 0 && Number(amount) > 0;
	return (
		<View style={s.p}>
			<Text style={s.h}>فاتورة جديدة</Text>
			<TextInput style={s.in} placeholder="اسم العميل" value={client} onChangeText={setClient} />
			<TextInput style={s.in} placeholder="رقم واتساب العميل (اختياري)" keyboardType="phone-pad" value={phone} onChangeText={setPhone} />
			<TextInput style={s.in} placeholder="وصف الخدمة" value={desc} onChangeText={setDesc} />
			<TextInput style={s.in} placeholder="المبلغ بالجنيه" keyboardType="numeric" value={amount} onChangeText={setAmount} />
			<Pressable
				style={[s.btn, (m.isPending || !valid) && s.disabled]}
				disabled={m.isPending || !valid}
				onPress={() => m.mutate()}>
				<Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>
					{m.isPending ? 'بنعملها…' : 'إنشاء وإرسال'}
				</Text>
			</Pressable>
		</View>
	);
}
const s = StyleSheet.create({
	p: { padding: 20, gap: 14, backgroundColor: '#FFF8F1', flex: 1 },
	h: { fontSize: 28, fontWeight: '900' },
	in: { backgroundColor: '#fff', borderRadius: 14, padding: 16, fontSize: 16, minHeight: 52 },
	btn: { backgroundColor: '#E86A17', borderRadius: 14, padding: 16, alignItems: 'center', minHeight: 52 },
	disabled: { opacity: 0.5 }
});
