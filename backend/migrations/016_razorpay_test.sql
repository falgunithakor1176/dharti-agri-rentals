ALTER TABLE payments DROP CONSTRAINT payments_method_check;
ALTER TABLE payments ADD CONSTRAINT payments_method_check CHECK (method IN ('CASH','UPI','RZP_TEST'));
CREATE UNIQUE INDEX payments_razorpay_reference ON payments(reference_no) WHERE method = 'RZP_TEST';
CREATE TABLE razorpay_test_orders (
  order_id TEXT PRIMARY KEY,
  invoice_id BIGINT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  paise BIGINT NOT NULL CHECK (paise > 0),
  receipt_key UUID UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
