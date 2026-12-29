import { z } from 'zod';
import type { Hotel, MockMode, Search } from './rates';

export const mode = z.enum(['normal', 'delay', 'timeout', 'empty', 'error', 'flaky', 'tie']) satisfies z.ZodType<MockMode>;

export const stay = z.object({
  city: z.string().trim().min(1).max(80).regex(/^[\p{L}\p{M} .,'’()-]+$/u).regex(/\p{L}/u),
  checkIn: z.iso.date(),
  checkOut: z.iso.date(),
}).refine(s => s.checkOut > s.checkIn, {
  message: 'Check-out must be after check-in.',
  path: ['checkOut'],
});

export const search = stay.safeExtend({
  modes: z.strictObject({ A: mode.optional(), B: mode.optional() }).optional(),
}) satisfies z.ZodType<Search>;

export const hotels = z.array(z.object({
  hotelId: z.string().trim().min(1),
  name: z.string().trim().min(1),
  price: z.number().int().positive(),
})) satisfies z.ZodType<Hotel[]>;
