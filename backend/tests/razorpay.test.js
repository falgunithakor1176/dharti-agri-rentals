import { afterEach, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { mountRazorpay } from '../src/modules/billing/razorpay.js';

afterEach(() => vi.unstubAllGlobals());
const path = '/invoices/5/razorpay/';
function setup(mode = 'development') {
  const app = express();
  app.use(express.json(), (req, res, next) => {
    req.auth = { userId: '2', roles: ['FARMER'] };
    next();
  });
  const recordPayment = vi.fn(async () => ({ id: '10' }));
  const db = { query: vi.fn(async () => ({ rows: [{ order_id: 'order_ABC', paise: 450000, receipt_key: 'key' }] })) };
  const billingService = {
    getInvoiceById: vi.fn(async () => ({ id: '5', balanceDue: '4500.00', status: 'ISSUED' })),
    recordPayment,
  };
  mountRazorpay(app, { db, billingService, env: {
    NODE_ENV: mode, RAZORPAY_KEY_ID: 'rzp_test_dummy', RAZORPAY_KEY_SECRET: 'dummy',
  } });
  app.use((err, req, res, next) => res.sendStatus(err.statusCode || 500));
  const gateway = vi.fn();
  vi.stubGlobal('fetch', gateway);
  return { app, recordPayment, gateway };
}
const signed = {
  razorpay_order_id: 'order_ABC', razorpay_payment_id: 'pay_ABC',
  razorpay_signature: createHmac('sha256', 'dummy').update('order_ABC|pay_ABC').digest('hex'),
};
const captured = { id: 'pay_ABC', order_id: 'order_ABC', amount: 450000, currency: 'INR', captured: true, status: 'captured' };

it('disables test checkout in production', async () => {
  await request(setup('production').app).post(path + 'order').expect(409);
});
it('uses server balance and records a captured test payment', async () => {
  const { app, gateway, recordPayment } = setup();
  gateway.mockResolvedValueOnce(Response.json({ id: 'order_ABC', amount: 450000, currency: 'INR' }))
    .mockResolvedValueOnce(Response.json(captured));
  await request(app).post(path + 'order').send({ amount: 1 }).expect(200);
  expect(JSON.parse(gateway.mock.calls[0][1].body).amount).toBe(450000);
  await request(app).post(path + 'verify').send(signed).expect(200);
  expect(recordPayment).toHaveBeenCalledWith(expect.objectContaining({
    invoiceId: '5', method: 'RZP_TEST', amount: '4500.00', referenceNo: 'pay_ABC', idempotencyKey: 'key',
  }), '2');
});
it('rejects invalid signatures before fetching payment', async () => {
  const { app, gateway } = setup();
  await request(app).post(path + 'verify').send({ ...signed, razorpay_signature: '0'.repeat(64) }).expect(400);
  expect(gateway).not.toHaveBeenCalled();
});
it.each([{ amount: 1 }, { captured: false }, { order_id: 'order_other' }])('rejects mismatched or uncaptured payments %j', async overrides => {
  const { app, gateway, recordPayment } = setup();
  gateway.mockResolvedValueOnce(Response.json({ ...captured, ...overrides }));
  await request(app).post(path + 'verify').send(signed).expect(409);
  expect(recordPayment).not.toHaveBeenCalled();
});
