import assert from 'node:assert/strict';
import test from 'node:test';
import { ApplicationFailure, CancelledFailure } from '@temporalio/common';
import { MockActivityEnvironment } from '@temporalio/testing';
import { DefaultLogger } from '@temporalio/worker';
import { createActivities } from '../src/activities';

const options = { logger: new DefaultLogger('ERROR') };
const trip = { city: 'Goa', checkIn: '2028-07-10', checkOut: '2028-07-13' };
const { fetchHotels } = createActivities('http://supplier.test');

test('the first two 503s are retryable and the third attempt forwards its number', async t => {
  const offers = [{ hotelId: '1', name: 'Palms', price: 1800 }];
  t.mock.method(globalThis, 'fetch', async (url: URL, init: RequestInit) => {
    assert.equal(url.pathname, '/supplierA/hotels');
    assert.equal(url.searchParams.get('mode'), 'flaky');
    const attempt = new Headers(init.headers).get('X-Attempt');
    return attempt === '3' ? Response.json(offers) : new Response(null, { status: 503 });
  });
  for (const attempt of [1, 2, 3]) {
    const env = new MockActivityEnvironment({ attempt }, options);
    const response = env.run(fetchHotels, 'A', { ...trip, modes: { A: 'flaky' } });
    if (attempt < 3) {
      await assert.rejects(response, err => err instanceof ApplicationFailure && !err.nonRetryable);
    } else {
      assert.deepEqual(await response, offers);
    }
  }
});

test('malformed supplier responses and 400s are non-retryable', async t => {
  for (const response of [new Response('bad json'), Response.json([{}]), new Response(null, { status: 400 })]) {
    const mock = t.mock.method(globalThis, 'fetch', async () => response);
    const env = new MockActivityEnvironment({}, options);
    await assert.rejects(env.run(fetchHotels, 'B', trip),
      err => err instanceof ApplicationFailure && err.nonRetryable === true);
    mock.mock.restore();
  }
});

test('activity cancellation interrupts the pending HTTP call', { timeout: 3000 }, async t => {
  const env = new MockActivityEnvironment({}, options);
  let aborted = false;
  t.mock.method(globalThis, 'fetch', (_url: URL, init: RequestInit) => new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => {
      aborted = true;
      reject(init.signal?.reason);
    });
    queueMicrotask(() => env.cancel());
  }));
  await assert.rejects(env.run(fetchHotels, 'A', trip), CancelledFailure);
  assert(aborted);
});
