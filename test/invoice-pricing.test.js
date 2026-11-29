'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pricing = require('../lib/pricing');
const invoice = require('../lib/invoice');
const tax = require('../lib/tax');

function item(overrides) {
  return Object.assign({
    id: 1,
    sku: 'RICE-1',
    name: 'Rice',
    hsn: '1006',
    price: 1000,
    qty: 1
  }, overrides);
}

test('CURRENT BEHAVIOUR: pricing uses the HSN slab and applies coupon discount before GST', () => {
  const totals = pricing.computeTotals([item()], 'SAVE10');

  assert.deepEqual({
    subtotal: totals.subtotal,
    discount: totals.discount,
    taxable: totals.taxable,
    tax: totals.tax,
    cgst: totals.cgst,
    sgst: totals.sgst,
    total: totals.total,
    line: totals.lines[0]
  }, {
    subtotal: 1000,
    discount: 100,
    taxable: 900,
    tax: 45,
    cgst: 22.5,
    sgst: 22.5,
    total: 945,
    line: {
      id: 1,
      name: 'Rice',
      hsn: '1006',
      gstPercent: 5,
      gross: 1000,
      discount: 100,
      taxable: 900,
      tax: 45,
      net: 945
    }
  });
});

test('CURRENT BEHAVIOUR: invoice resolves missing gstRate from the HSN slab', () => {
  const orderLine = item();
  const billed = pricing.computeTotals([orderLine], '');
  const invoiceFigures = invoice.computeInvoiceFigures({ items: [orderLine], coupon: '' });

  assert.equal(tax.getSlabPercent(orderLine), 5);
  assert.equal(billed.tax, 50);
  assert.equal(billed.total, 1050);
  assert.equal(invoiceFigures.rows[0].gstPercent, 5);
  assert.equal(invoiceFigures.tax, 50);
  assert.equal(invoiceFigures.total, 1050);
});

test('CURRENT BEHAVIOUR: invoice coupon discount is calculated on subtotal before GST', () => {
  const orderLine = item();
  const billed = pricing.computeTotals([orderLine], 'SAVE10');
  const invoiceFigures = invoice.computeInvoiceFigures({ items: [orderLine], coupon: 'SAVE10' });

  assert.equal(billed.discount, 100);
  assert.equal(billed.tax, 45);
  assert.equal(billed.total, 945);
  assert.equal(invoiceFigures.tax, 45);
  assert.equal(invoiceFigures.discount, 100);
  assert.equal(invoiceFigures.total, 945);
});

test('CURRENT BEHAVIOUR: order-route line shape keeps HSN but omits gstRate used by invoice', () => {
  // routes/orders.js constructs this shape from the saved product before pricing/persistence.
  const product = {
    id: 7,
    sku: 'BUTTER-1',
    name: 'Butter',
    hsn: '0405',
    price: 260
  };
  const routeLine = {
    id: product.id,
    sku: product.sku,
    name: product.name,
    hsn: product.hsn,
    price: product.price,
    qty: 1
  };
  const totals = pricing.computeTotals([routeLine], '');
  const invoiceFigures = invoice.computeInvoiceFigures({ items: [routeLine], coupon: '' });

  assert.equal(totals.lines[0].gstPercent, 12);
  assert.equal(totals.tax, 31.2);
  assert.equal(Object.hasOwn(routeLine, 'gstRate'), false);
  assert.equal(invoiceFigures.rows[0].gstPercent, 12);
  assert.equal(invoiceFigures.tax, 31.2);
});

test('CURRENT BEHAVIOUR: invoice honors a truthy gstRate as a percentage value', () => {
  const invoiceFigures = invoice.computeInvoiceFigures({
    items: [item({ gstRate: 5 })],
    coupon: ''
  });

  assert.equal(invoiceFigures.rows[0].gstPercent, 5);
  assert.equal(invoiceFigures.tax, 50);
  assert.equal(invoiceFigures.total, 1050);
});

test('Invoice matches billed GST breakdown and total for an HSN-taxed discounted order', () => {
  const orderLine = item();
  const billed = pricing.computeTotals([orderLine], 'SAVE10');
  const invoiceFigures = invoice.computeInvoiceFigures({
    items: [orderLine],
    coupon: 'SAVE10',
    subtotal: billed.subtotal,
    discount: billed.discount,
    tax: billed.tax,
    total: billed.total
  });

  assert.equal(invoiceFigures.rows[0].gstPercent, billed.lines[0].gstPercent);
  assert.equal(invoiceFigures.rows[0].lineTax, billed.lines[0].tax);
  assert.equal(invoiceFigures.discount, billed.discount);
  assert.equal(invoiceFigures.tax, billed.tax);
  assert.equal(invoiceFigures.cgst, billed.cgst);
  assert.equal(invoiceFigures.sgst, billed.sgst);
  assert.equal(invoiceFigures.total, billed.total);
});
