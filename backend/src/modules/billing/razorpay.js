import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { requireAnyRole } from '../../middleware/authorize.js';
import { validate } from '../../middleware/validate.js';
import { BadRequestError, ConflictError } from '../../utils/errors.js';
import { invoiceIdParamSchema } from './billing.schemas.js';

const proof = z.object({
  razorpay_order_id: z.string().regex(/^order_[a-zA-Z0-9]+$/),
  razorpay_payment_id: z.string().regex(/^pay_[a-zA-Z0-9]+$/),
  razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/),
});

export function mountRazorpay(router, { env = {}, billingService, db }) {
  const { RAZORPAY_KEY_ID: key, RAZORPAY_KEY_SECRET: secret } = env;
  const enabled = Boolean(env.NODE_ENV === 'development' && key?.startsWith('rzp_test_') && secret);
  const farmer = requireAnyRole('FARMER');
  const base = '/invoices/:id/razorpay';
  router.get('/razorpay/status', farmer, (_req, res) => res.json({ enabled }));

  async function gateway(path, body) {
    const result = await fetch('https://api.razorpay.com/v1/' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: 'Basic ' + Buffer.from(key + ':' + secret).toString('base64'),
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    }).catch(() => null);
    if (!result?.ok) throw new ConflictError('Razorpay test request failed. Check test credentials or retry.');
    return result.json();
  }

  async function ownInvoice(req) {
    if (!enabled) throw new ConflictError('Razorpay test mode is disabled.');
    return billingService.getInvoiceById(req.validatedParams.id, { userId: req.auth.userId, roles: ['FARMER'] });
  }

  router.post(base + '/order', farmer, validate({ params: invoiceIdParamSchema }), async (req, res) => {
    const invoice = await ownInvoice(req);
    const amount = Math.round(Number(invoice.balanceDue) * 100);
    if (invoice.status !== 'ISSUED' || !Number.isSafeInteger(amount) || amount < 100) {
      throw new BadRequestError('An issued invoice with at least ₹1 due is required.');
    }
    const receipt = randomUUID();
    const order = await gateway('orders', { amount, currency: 'INR', receipt });
    if (!order.id || order.amount !== amount || order.currency !== 'INR') throw new ConflictError('Invalid order response.');
    await db.query(
      'INSERT INTO razorpay_test_orders(order_id,invoice_id,user_id,paise,receipt_key) VALUES ($1,$2,$3,$4,$5)',
      [order.id, invoice.id, req.auth.userId, amount, receipt]
    );
    res.json({ key, order_id: order.id, amount, currency: 'INR', description: invoice.invoiceNo });
  });

  router.post(base + '/verify', farmer, validate({ params: invoiceIdParamSchema, body: proof }), async (req, res) => {
    const invoice = await ownInvoice(req);
    const { razorpay_order_id, razorpay_payment_id: paymentId, razorpay_signature } = req.validatedBody;
    const { rows: [order] } = await db.query(
      'SELECT * FROM razorpay_test_orders WHERE order_id=$1 AND invoice_id=$2 AND user_id=$3',
      [razorpay_order_id, invoice.id, req.auth.userId]
    );
    if (!order) throw new BadRequestError('Unknown order.');
    const expected = createHmac('sha256', secret).update(order.order_id + '|' + paymentId).digest();
    if (!timingSafeEqual(expected, Buffer.from(razorpay_signature, 'hex'))) throw new BadRequestError('Invalid payment signature.');
    const payment = await gateway('payments/' + paymentId);
    if (payment.id !== paymentId || payment.order_id !== order.order_id || payment.currency !== 'INR' ||
        payment.amount !== Number(order.paise) || payment.status !== 'captured' || payment.captured !== true) {
      throw new ConflictError('Payment not verified as captured. Retry verification before paying again.');
    }
    const receipt = await billingService.recordPayment({
      paymentKind: 'INVOICE_PAYMENT', invoiceId: invoice.id, method: 'RZP_TEST',
      amount: (payment.amount / 100).toFixed(2), referenceNo: paymentId,
      idempotencyKey: order.receipt_key, notes: 'Razorpay TEST ONLY. No funds transferred.',
    }, req.auth.userId);
    res.json({ payment: receipt });
  });
}
