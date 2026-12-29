import { setTimeout as sleep } from 'node:timers/promises';
import { Router } from 'express';
import type { Hotel, Stay, Supplier } from './rates';
import { mode, stay } from './validation';

// Keep inventory stable across retries and simultaneous searches for the same stay.
function inventory(supplier: Supplier, trip: Stay, tie: boolean): Hotel[] {
  const { city, checkIn, checkOut } = trip;
  const seed = Array.from(city.toLowerCase() + checkIn + checkOut)
    .reduce((total, char) => total + char.charCodeAt(0), 0);
  const base = 2250 + (seed % 44) * 50;
  const preferred = city.length % 2 ? 'A' : 'B';
  const price = base + (tie || supplier === preferred ? 0 : 350);
  return [
    { hotelId: 'terrace', name: 'The Terrace, ' + city, price: price + 850 },
    { hotelId: 'grove', name: 'Grove House, ' + city, price },
    { hotelId: 'grand', name: city + ' Grand Hotel', price: price + 1200 },
  ];
}

export function supplierRoutes() {
  const router = Router();
  for (const supplier of ['A', 'B'] as const) {
    router.get('/supplier' + supplier + '/hotels', async (req, res) => {
      const trip = stay.safeParse(req.query);
      const scenario = mode.safeParse(req.query.mode ?? 'normal');
      if (!trip.success || !scenario.success) {
        res.status(400).json({ error: 'Invalid stay or supplier mode.' });
        return;
      }

      const behavior = scenario.data;
      const attempt = Number(req.get('X-Attempt') ?? 1);
      const latency = behavior === 'timeout' ? 10_000
        : behavior === 'delay' ? 2_500
        : behavior === 'normal' ? 350 + Math.floor(Math.random() * 500)
        : 50;

      // Drop delayed work as soon as the caller aborts the HTTP request.
      const controller = new AbortController();
      res.once('close', () => controller.abort());
      try {
        await sleep(latency, undefined, { signal: controller.signal });
      } catch (err) {
        if (controller.signal.aborted) return;
        throw err;
      }
      if (behavior === 'error' || (behavior === 'flaky' && attempt < 3)) {
        res.status(503).json({ error: 'Temporarily unavailable' });
        return;
      }

      res.json(behavior === 'empty' ? [] : inventory(supplier, trip.data, behavior === 'tie'));
    });
  }
  return router;
}
