import assert from 'node:assert/strict';
import test from 'node:test';
import { compareRates, type Hotel, type Reply } from '../src/rates';
import { hotels, search } from '../src/validation';

function hotel(price: number, hotelId = 'h1'): Hotel {
  return { hotelId, name: 'The Garden', price };
}

const options = [hotel(1900), hotel(1100), hotel(1600)];
const cases: [string, Reply, Reply, string][] = [
  ['A cheaper', options, [hotel(1200)], 'A'],
  ['B cheaper', [hotel(1200)], options, 'B'],
  ['equal rates prefer A', options, [hotel(1100)], 'A'],
  ['A fails', 'failed', options, 'B'],
  ['both fail', 'failed', 'failed', 'Hotel suppliers unavailable'],
  ['A empty', [], options, 'B'],
  ['both empty', [], [], 'No hotels found'],
  ['timeout with other offers', options, 'timeout', 'A'],
  ['failure plus empty', 'failed', [], 'Hotel suppliers unavailable'],
];
for (const [label, a, b, expected] of cases) {
  test(label, () => {
    const result = compareRates(a, b);
    if ('best' in result) assert.deepEqual(result.best, { ...hotel(1100), supplier: expected });
    else assert.equal(result.error, expected);
  });
}

test('tied hotels from one supplier are independent of list order', () => {
  const list = [hotel(100, 'b'), hotel(100, 'a')];
  assert.deepEqual(compareRates(list, []), compareRates([...list].reverse(), []));
});

test('validate city, real calendar dates and positive night count', () => {
  const stay = { city: '  São Paulo  ', checkIn: '2028-02-29', checkOut: '2028-03-02' };
  assert.equal(search.parse(stay).city, 'São Paulo');
  for (const patch of [{ city: ' ' }, { checkIn: '2027-02-29' }, { checkOut: stay.checkIn },
    { checkOut: '2028-02-28' }, { modes: { B: 'unknown' } }]) {
    assert.equal(search.safeParse({ ...stay, ...patch }).success, false);
  }
});

test('reject malformed supplier data before comparing prices', () => {
  for (const value of [null, {}, [hotel(-1)], [hotel(0)], [hotel(42.5)], [hotel(30, '')]]) {
    assert.equal(hotels.safeParse(value).success, false);
  }
});
