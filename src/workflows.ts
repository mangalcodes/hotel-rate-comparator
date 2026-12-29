import {
  ActivityCancellationType, ActivityFailure, CancellationScope, isCancellation, proxyActivities,
} from '@temporalio/workflow';
import type { createActivities } from './activities';
import { compareRates, type Reply, type Result, type Search, type Supplier } from './rates';

const { fetchHotels } = proxyActivities<ReturnType<typeof createActivities>>({
  startToCloseTimeout: '7 seconds',
  scheduleToCloseTimeout: '8 seconds',
  heartbeatTimeout: '2 seconds',
  cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
  retry: { maximumAttempts: 3, initialInterval: '200ms', backoffCoefficient: 2 },
});

async function requestRates(supplier: Supplier, search: Search): Promise<Reply> {
  const parent = CancellationScope.current();
  try {
    // One deadline per supplier covers queueing, retries and backoff together.
    return await CancellationScope.withTimeout('5 seconds', () => fetchHotels(supplier, search));
  } catch (err) {
    // A user's cancellation belongs to the workflow, not just this supplier.
    if (parent.consideredCancelled) throw err;
    if (isCancellation(err)) return 'timeout';
    if (err instanceof ActivityFailure) return 'failed';
    throw err;
  }
}

export async function searchHotels(search: Search): Promise<Result> {
  const [a, b] = await Promise.all([requestRates('A', search), requestRates('B', search)]);
  return compareRates(a, b);
}
