import { Context } from '@temporalio/activity';
import { ApplicationFailure } from '@temporalio/common';
import type { Search, Supplier } from './rates';
import { hotels } from './validation';

export function createActivities(baseUrl: string) {
  return {
    async fetchHotels(supplier: Supplier, search: Search) {
      const { city, checkIn, checkOut, modes } = search;
      const url = new URL('/supplier' + supplier + '/hotels', baseUrl);
      url.search = new URLSearchParams({
        city, checkIn, checkOut, mode: modes?.[supplier] ?? 'normal',
      }).toString();

      // Temporal delivers remote cancellation through heartbeats even during fetch.
      const ctx = Context.current();
      ctx.heartbeat();
      const heartbeat = setInterval(() => ctx.heartbeat(), 150);
      try {
        const response = await fetch(url, {
          signal: ctx.cancellationSignal,
          headers: { 'X-Attempt': String(ctx.info.attempt) },
        });
        if (!response.ok) {
          await response.body?.cancel();
          const message = 'Supplier ' + supplier + ' returned HTTP ' + response.status;
          if (response.status < 500 && ![408, 429].includes(response.status)) {
            throw ApplicationFailure.nonRetryable(message, 'InvalidSupplierRequest');
          }
          throw ApplicationFailure.retryable(message, 'SupplierUnavailable');
        }

        const parsed = hotels.safeParse(await response.json());
        if (!parsed.success) {
          throw ApplicationFailure.nonRetryable('Invalid hotel list', 'InvalidSupplierData');
        }
        return parsed.data;
      } catch (err) {
        if (ctx.cancellationSignal.aborted) throw ctx.cancellationSignal.reason;
        if (err instanceof SyntaxError) {
          throw ApplicationFailure.nonRetryable('Invalid supplier JSON', 'InvalidSupplierData');
        }
        throw err;
      } finally {
        clearInterval(heartbeat);
      }
    },
  };
}
