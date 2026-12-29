import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import express from 'express';
import { supplierRoutes } from '../src/suppliers';
import { hotels } from '../src/validation';

test('supplier endpoints accept stay parameters and isolate attempts per request', async t => {
  const server = express().use(supplierRoutes()).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;
  const query = '?city=Goa&checkIn=2028-05-04&checkOut=2028-05-06';
  const a = base + '/supplierA/hotels' + query;
  const b = base + '/supplierB/hotels' + query;
  assert.equal((await fetch(base + '/supplierA/hotels')).status, 400);
  assert.equal((await fetch(b + '&mode=unknown')).status, 400);
  assert.deepEqual(await (await fetch(b + '&mode=empty')).json(), []);
  assert.equal((await fetch(a + '&mode=error')).status, 503);
  const flaky = a + '&mode=flaky';
  const third = await fetch(flaky, { headers: { 'X-Attempt': '3' } });
  const list = hotels.parse(await third.json());
  assert.equal(list.length, 3);
  assert(list.every(h => h.name.includes('Goa')));
  assert.equal((await fetch(flaky)).status, 503);
});
