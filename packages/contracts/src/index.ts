import { oc } from '@orpc/contract';
import { z } from 'zod';

export const Line = z.object({
	description: z.string().min(1).max(200),
	qty: z.number().positive().max(100000),
	unitPrice: z.number().nonnegative().max(100000000)
});

export const InvoiceInput = z.object({
	clientName: z.string().min(1).max(200),
	clientPhone: z.string().max(30).optional(),
	lines: z.array(Line).min(1).max(100),
	discountPct: z.number().min(0).max(100).default(0),
	taxPct: z.number().min(0).max(100).default(0),
	dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
	idempotencyKey: z.string().min(8).max(100)
});
export type InvoiceInput = z.infer<typeof InvoiceInput>;

export const PaymentInput = z.object({
	invoiceId: z.string().min(1),
	amount: z.number().positive().max(100000000),
	method: z.enum(['cash', 'instapay', 'vodafone_cash', 'bank', 'other']).default('cash'),
	idempotencyKey: z.string().min(8).max(100)
});
export type PaymentInput = z.infer<typeof PaymentInput>;

export const ReminderInput = z.object({
	invoiceId: z.string().min(1),
	channel: z.enum(['whatsapp']).default('whatsapp')
});

const InvoiceOut = z.object({
	id: z.string(),
	number: z.number(),
	code: z.string(),
	client: z.string(),
	phone: z.string(),
	total: z.number(),
	paid: z.number(),
	remaining: z.number(),
	status: z.enum(['draft', 'sent', 'paid', 'overdue', 'cancelled']),
	due: z.string(),
	issued: z.string(),
	created: z.boolean().optional()
});

export const contract = {
	health: oc.output(z.object({ ok: z.boolean(), service: z.string() })),
	dashboard: oc.output(
		z.object({
			monthIncome: z.number(),
			due: z.number(),
			overdue: z.number(),
			invoices: z.array(InvoiceOut),
			clients: z.array(
				z.object({ id: z.string(), name: z.string(), phone: z.string(), total: z.number(), outstanding: z.number() })
			)
		})
	),
	invoices: oc.output(z.object({ invoices: z.array(InvoiceOut) })),
	createInvoice: oc.input(InvoiceInput).output(z.object({ invoice: InvoiceOut })),
	recordPayment: oc.input(PaymentInput).output(
		z.object({
			payment: z.object({ id: z.string(), invoiceId: z.string(), amount: z.number(), method: z.string(), created: z.boolean() }),
			invoice: InvoiceOut
		})
	),
	claimReminder: oc.input(ReminderInput).output(
		z.object({
			claimed: z.boolean(),
			reason: z.enum(['claimed', 'already_reminded_today', 'already_paid', 'not_found']),
			phone: z.string(),
			message: z.string()
		})
	)
};
