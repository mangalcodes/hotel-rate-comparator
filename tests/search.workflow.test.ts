import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WorkflowFailedError } from '@temporalio/client';
import { CancelledFailure } from '@temporalio/common';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { DefaultLogger, Runtime, Worker } from '@temporalio/worker';
import express from 'express';
import { createActivities } from '../src/activities';
import { createApp } from '../src/app';
import type { MockMode, Result } from '../src/rates';

const taskQueue = 'rates-test';
const dates = { checkIn: '2028-07-10', checkOut: '2028-07-13' };

async function waitFor(condition: () => boolean) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (condition()) return;
    await sleep(25);
  }
  assert.fail('Expected supplier connection change within 2.5s');
}

test('hotel search with a local Temporal server and real HTTP suppliers', { timeout: 90_000 }, async t => {
  Runtime.install({ logger: new DefaultLogger('ERROR') });
  const cli = process.env.TEMPORAL_CLI_PATH;
  const env = await TestWorkflowEnvironment.createLocal({
    server: {
      ip: '127.0.0.1',
      executable: cli ? { type: 'existing-path', path: cli } : undefined,
    },
  });
  t.after(() => env.teardown());

  const attempts: string[] = [];
  const aborted: string[] = [];
  let disconnectedId: string | undefined;
  const app = express();
  app.use((req, res, next) => {
    const path = req.path;
    if (path.startsWith('/supplier')) {
      attempts.push(path + ':' + req.get('X-Attempt'));
      res.on('close', () => {
        if (!res.writableEnded) aborted.push(path);
      });
    } else {
      res.on('close', () => {
        if (!res.writableEnded) disconnectedId = String(res.getHeader('X-Workflow-Id'));
      });
    }
    next();
  });
  app.use(createApp(env.client, taskQueue));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port;

  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue,
    workflowsPath: require.resolve('../src/workflows'),
    activities: createActivities(base),
    maxHeartbeatThrottleInterval: '200ms',
  });
  const post = (body: unknown, signal?: AbortSignal) => fetch(base + '/api/search-hotels', {
    method: 'POST', body: JSON.stringify(body), signal,
    headers: { 'Content-Type': 'application/json' },
  });

  async function search(city: string, A: MockMode, B: MockMode, status = 200) {
    attempts.length = aborted.length = 0;
    const response = await post({ city, ...dates, modes: { A, B } });
    const result = await response.json() as Result;
    assert.equal(response.status, status, JSON.stringify(result));
    assert.match(response.headers.get('X-Workflow-Id') ?? '', /^hotel-/);
    if (A === 'timeout') assert.equal(result.comparison.A, 'timeout');
    if (A === 'error') assert.equal(result.comparison.A, 'failed');
    if ('best' in result) {
      assert.equal(status, 200);
      assert.deepEqual(result.best, result.comparison[result.best.supplier]);
      assert.equal(result.best.hotelId, 'grove');
      assert(result.best.price > 0);
      return result.best.supplier;
    }
    assert.notEqual(status, 200);
    return result.error;
  }

  await worker.runUntil(async () => {
    await t.test('reject invalid input before starting a workflow', async () => {
      const res = await post({ city: 'Goa', ...dates, checkOut: dates.checkIn });
      assert.equal(res.status, 400);
      assert.equal(res.headers.has('X-Workflow-Id'), false);
    });
    await t.test('A cheaper', async () => {
      assert.equal(await search('Goa', 'normal', 'normal'), 'A');
    });
    await t.test('B cheaper', async () => {
      assert.equal(await search('Jaipur', 'normal', 'normal'), 'B');
    });
    await t.test('equal rates prefer A', async () => {
      assert.equal(await search('Jaipur', 'tie', 'tie'), 'A');
    });
    await t.test('A fails and B succeeds', async () => {
      assert.equal(await search('Goa', 'error', 'normal'), 'B');
    });
    await t.test('both fail', async () => {
      assert.equal(await search('Goa', 'error', 'error', 502), 'Hotel suppliers unavailable');
    });
    await t.test('an outage plus an empty list is not confirmed unavailability', async () => {
      assert.equal(await search('Goa', 'error', 'empty', 502), 'Hotel suppliers unavailable');
    });
    await t.test('one empty', async () => {
      assert.equal(await search('Goa', 'empty', 'normal'), 'B');
    });
    await t.test('both empty', async () => {
      assert.equal(await search('Goa', 'empty', 'empty', 404), 'No hotels found');
    });
    await t.test('cancel a slow supplier at five seconds and return B', async () => {
      const start = performance.now();
      assert.equal(await search('Goa', 'timeout', 'normal'), 'B');
      const elapsed = performance.now() - start;
      assert(elapsed >= 4_900 && elapsed < 7_500, 'elapsed ms: ' + elapsed);
      await waitFor(() => aborted.includes('/supplierA/hotels'));
    });
    await t.test('A succeeds on the third attempt, B runs only once', async () => {
      assert.equal(await search('Goa', 'flaky', 'normal'), 'A');
      assert.deepEqual(attempts.sort(), [
        '/supplierA/hotels:1', '/supplierA/hotels:2', '/supplierA/hotels:3', '/supplierB/hotels:1',
      ]);
    });
    await t.test('client disconnect cancels both parallel requests and the workflow', async () => {
      attempts.length = aborted.length = 0;
      const controller = new AbortController();
      const pending = post({ city: 'Goa', ...dates, modes: { A: 'timeout', B: 'timeout' } },
        controller.signal);
      await waitFor(() => attempts.length === 2);
      controller.abort();
      await assert.rejects(pending, { name: 'AbortError' });
      await waitFor(() => !!disconnectedId && aborted.length === 2);
      assert.deepEqual(aborted.sort(), ['/supplierA/hotels', '/supplierB/hotels']);
      const handle = env.client.workflow.getHandle(disconnectedId!);
      await assert.rejects(handle.result(), err =>
        err instanceof WorkflowFailedError && err.cause instanceof CancelledFailure);
      assert.equal((await handle.describe()).status.name, 'CANCELLED');
    });
  });
});
