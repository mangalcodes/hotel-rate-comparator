import { BadgeCheck, Hotel, LoaderCircle, MapPin, X } from 'lucide-react';
import type { Result, Stay } from '../src/rates';
import { money } from './dates';

export type SearchState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'cancelled' }
  | { kind: 'error'; message: string }
  | { kind: 'success'; result: Extract<Result, { best: unknown }>; stay: Stay };

const status = { timeout: 'Timed out', failed: 'Unavailable', empty: 'No hotels' };

export function Results({ state, cancel, reset }: {
  state: SearchState;
  cancel: () => void;
  reset: () => void;
}) {
  if (state.kind === 'idle') return null;
  if (state.kind === 'loading') {
    return <section className="notice">
      <LoaderCircle className="spin" aria-hidden />
      <span>Checking both suppliers…</span>
      <button onClick={cancel}>Cancel search</button>
    </section>;
  }
  if (state.kind !== 'success') {
    return <section className="notice">
      <span role={state.kind === 'error' ? 'alert' : 'status'}>
        {state.kind === 'error' ? state.message : 'Search cancelled.'}
      </span>
      <button aria-label="Dismiss" onClick={reset}><X size={19} /></button>
    </section>;
  }
  const { stay, result: { best, comparison } } = state;
  const nights = (Date.parse(stay.checkOut) - Date.parse(stay.checkIn)) / 86_400_000;
  const other = comparison[best.supplier === 'A' ? 'B' : 'A'];
  return <section className="result">
    <div className="section-head">
      <h2>Best available rate</h2>
      <button className="circle" aria-label="Clear results" onClick={reset}><X size={20} /></button>
    </div>
    <div className="offer">
      <div className="winner">
        <Hotel size={36} strokeWidth={1.5} aria-hidden />
        <div>
          <span className="supplier"><BadgeCheck size={17} aria-hidden /> Supplier {best.supplier}</span>
          <h3>{best.name}</h3>
          <small><MapPin size={15} aria-hidden /> {stay.city} · {nights} {nights === 1 ? 'night' : 'nights'}</small>
        </div>
        <div className="price">
          <strong>{money.format(best.price)}</strong> / night
          <small>{money.format(nights * best.price)} total before taxes</small>
        </div>
      </div>
      <div className="comparison">
        {(['A', 'B'] as const).map(key => {
          const quote = comparison[key];
          return <span key={key}>Supplier {key} · {typeof quote === 'string'
            ? status[quote] : money.format(quote.price)}</span>;
        })}
        {typeof other !== 'string' && <b>{other.price === best.price
          ? 'Same price from both suppliers'
          : 'Save ' + money.format((other.price - best.price) * nights) + ' on this stay'}</b>}
      </div>
    </div>
  </section>;
}
