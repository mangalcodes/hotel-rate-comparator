export type Supplier = 'A' | 'B';
export type MockMode = 'normal' | 'delay' | 'timeout' | 'empty' | 'error' | 'flaky' | 'tie';

export interface Stay {
  city: string;
  checkIn: string;
  checkOut: string;
}

export interface Search extends Stay {
  modes?: Partial<Record<Supplier, MockMode>>;
}

export interface Hotel {
  hotelId: string;
  name: string;
  price: number; // Whole INR per night, before taxes
}

export type Quote = Hotel & { supplier: Supplier };
export type Reply = Hotel[] | 'failed' | 'timeout';
export type Comparison = Record<Supplier, Quote | 'empty' | 'failed' | 'timeout'>;
export type Result =
  | { best: Quote; comparison: Comparison }
  | { error: 'No hotels found' | 'Hotel suppliers unavailable'; comparison: Comparison };

function cheapest(supplier: Supplier, reply: Reply): Comparison[Supplier] {
  if (!Array.isArray(reply)) return reply;
  if (!reply.length) return 'empty';
  const hotel = reply.reduce((best, candidate) => {
    if (candidate.price !== best.price) return candidate.price < best.price ? candidate : best;
    return candidate.hotelId < best.hotelId ? candidate : best;
  });
  return { ...hotel, supplier };
}

export function compareRates(a: Reply, b: Reply): Result {
  const A = cheapest('A', a);
  const B = cheapest('B', b);
  const comparison = { A, B };
  if (typeof A === 'object' && (typeof B !== 'object' || A.price <= B.price)) {
    return { best: A, comparison };
  }
  if (typeof B === 'object') return { best: B, comparison };

  // One outage and one empty list still leave availability unknown.
  const empty = A === 'empty' && B === 'empty';
  return { error: empty ? 'No hotels found' : 'Hotel suppliers unavailable', comparison };
}
