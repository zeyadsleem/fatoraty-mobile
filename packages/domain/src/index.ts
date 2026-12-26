export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'overdue' | 'cancelled';
export interface Line {
	description: string;
	qty: number;
	unitPrice: number;
}
// Money is integer piasters (cents) end-to-end in storage; EGP only at the edges.
export const toCents = (egp: number) => Math.round(egp * 100);
export const toEgp = (cents: number) => Math.round(cents) / 100;
export function invoiceTotalsCents(lines: Line[], discountPct = 0, taxPct = 0) {
	const subtotal = lines.reduce((s, l) => s + Math.round(l.qty * toCents(l.unitPrice)), 0);
	const discount = Math.round((subtotal * discountPct) / 100);
	const tax = Math.round(((subtotal - discount) * taxPct) / 100);
	return { subtotal, discount, tax, total: subtotal - discount + tax };
}
export function derivedStatus(status: string, dueDate: string, today: string): InvoiceStatus {
	if (status === 'sent' && dueDate < today) return 'overdue';
	return status as InvoiceStatus;
}
export function normalizeClientKey(name: string, phone?: string): string {
	const digits = (phone ?? '').replace(/\D/g, '');
	if (digits.length >= 7) return 'phone:' + digits.replace(/^20/, '0');
	return 'name:' + name.trim().toLowerCase().replace(/\s+/g, ' ');
}
