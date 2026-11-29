'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const inventory = require('../lib/inventory');
const orders = require('../lib/orders');
const ledger = require('../lib/ledger');
const pricing = require('../lib/pricing');

function db(overrides) {
  return Object.assign({
    nextOrderId: 1,
    nextSettlementId: 1,
    products: [],
    orders: [],
    customers: [],
    settlements: []
  }, overrides);
}

test('allows a sale of the exact remaining sellable stock', () => {
  const products = [{ id: 1, name: 'Ghee', stock: 4, reserved: 3 }];
  assert.deepEqual(inventory.check(products, [{ id: 1, qty: 1 }]), { ok: true });
  inventory.reserve(products, [{ id: 1, qty: 1 }]);
  assert.equal(products[0].stock, 3);
});

test('combines duplicate product lines before stock validation', () => {
  const products = [{ id: 1, name: 'Rice', stock: 2, reserved: 0 }];
  assert.equal(inventory.check(products, [{ id: 1, qty: 1 }, { id: 1, qty: 2 }]).ok, false);
});

test('cancelling an order restores physical stock and reverses Khata once', () => {
  const state = db({
    products: [{ id: 1, stock: 3, reserved: 1 }],
    customers: [{ id: 7, openingBalance: 0, totalBilled: 105, totalSettled: 0, creditLimit: 500 }],
    orders: [{ id: 9, status: 'pending', paymentMode: 'khata', customerId: 7, total: 105, items: [{ id: 1, qty: 2 }] }]
  });
  assert.equal(orders.cancel(state, 9, 'test').ok, true);
  assert.equal(state.products[0].stock, 5);
  assert.equal(state.products[0].reserved, 1);
  assert.equal(state.customers[0].totalBilled, 0);
  assert.equal(orders.cancel(state, 9, 'again').ok, false);
  assert.equal(state.products[0].stock, 5);
});

test('orders sort chronologically and date ranges are inclusive', () => {
  const state = db({ orders: [
    { id: 1, date: '28/12/2021' },
    { id: 2, date: '30/01/2022' },
    { id: 3, date: '15/03/2022' },
    { id: 4, date: '04/03/2022' }
  ] });
  assert.deepEqual(orders.list(state, {}).map(function (order) { return order.id; }), [3, 4, 2, 1]);
  assert.deepEqual(orders.list(state, { from: '2022-01-01', to: '2022-01-31' }).map(function (order) { return order.id; }), [2]);
});

test('settlements use numeric paisa amounts and reject values below one paisa', () => {
  const state = db({ customers: [{ id: 1, openingBalance: 0, totalBilled: 1000, totalSettled: 200, creditLimit: 5000 }] });
  const result = ledger.recordSettlement(state, 1, '500', 'upi', 'test');
  assert.equal(result.ok, true);
  assert.equal(result.settlement.amount, 500);
  assert.equal(result.customer.totalSettled, 700);
  assert.equal(result.customer.balance, 300);
  assert.equal(ledger.recordSettlement(state, 1, 0.004, 'upi', '').ok, false);
});

test('a zero credit limit is displayed and enforced', () => {
  const state = db({ customers: [{ id: 1, openingBalance: 0, totalBilled: 0, totalSettled: 0, creditLimit: 0 }] });
  assert.equal(ledger.listCustomers(state)[0].creditLimit, 0);
  assert.equal(ledger.chargeOrderToKhata(state, 1, 1).ok, false);
});

test('line discounts add up to the order discount after rounding', () => {
  const totals = pricing.computeTotals([
    { id: 1, name: 'A', hsn: '1006', price: 50.05, qty: 1 },
    { id: 2, name: 'B', hsn: '1006', price: 50.05, qty: 1 }
  ], 'WELCOME');
  assert.equal(totals.discount, 5.01);
  assert.equal(totals.lines[0].discount + totals.lines[1].discount, totals.discount);
});

test('saved GST rate remains usable if product configuration changes later', () => {
  const invoice = require('../lib/invoice');
  const figures = invoice.computeInvoiceFigures({
    items: [{ id: 1, name: 'Rice', hsn: '1006', gstRate: 0.12, price: 100, qty: 1 }],
    coupon: ''
  });
  assert.equal(figures.rows[0].gstPercent, 12);
  assert.equal(figures.tax, 12);
});

test('an existing request ID resolves to the original order', () => {
  const state = db({ orders: [{ id: 3, requestId: 'checkout-1' }] });
  assert.equal(orders.getByRequestId(state, 'checkout-1').id, 3);
  assert.equal(orders.getByRequestId(state, 'missing'), null);
});
