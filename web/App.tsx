import { useRef, useState, type FormEvent } from 'react';
import {
  ArrowLeft, ArrowRight, ArrowUpRight, CalendarDays, CircleHelp,
  History, LoaderCircle, MapPin, Search, X,
} from 'lucide-react';
import type { Result, Search as Query, Stay } from '../src/rates';
import { addDays, displayDate, today } from './dates';
import { Results, type SearchState } from './Results';

const destinations = [
  ['Goa', 'India'], ['Jaipur', 'India'], ['Paris', 'France'], ['Tokyo', 'Japan'],
  ['Dubai', 'UAE'], ['Agra', 'India'], ['Rome', 'Italy'], ['Mumbai', 'India'],
] as const;
const scenarios: { label: string; modes?: Query['modes'] }[] = [
  { label: 'Normal search' },
  { label: 'Equal rates', modes: { A: 'tie', B: 'tie' } },
  { label: 'A fails twice, then recovers', modes: { A: 'flaky' } },
  { label: 'A fails', modes: { A: 'error' } },
  { label: 'A has no hotels', modes: { A: 'empty' } },
  { label: 'A takes over five seconds', modes: { A: 'timeout' } },
  { label: 'Both suppliers are slow', modes: { A: 'delay', B: 'delay' } },
  { label: 'Both suppliers fail', modes: { A: 'error', B: 'error' } },
  { label: 'No hotels found', modes: { A: 'empty', B: 'empty' } },
];
const historyKey = 'staywise.recent';

function readHistory(): Stay[] {
  try {
    const saved = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
    return saved.filter((s: Stay) => s?.city && s.checkIn >= today() && s.checkOut > s.checkIn);
  } catch {
    return [];
  }
}

function DateField({ label, value, min, change }: {
  label: string; value: string; min: string; change: (date: string) => void;
}) {
  return <label className="field date">
    <CalendarDays aria-hidden />
    <span>{label}<strong>{value ? displayDate(value) : 'Add date'}</strong></span>
    <input type="date" aria-label={label} value={value} min={min} required
      onChange={e => change(e.target.value)} onClick={e => e.currentTarget.showPicker?.()} />
  </label>;
}

export function App() {
  const [stay, setStay] = useState<Stay>(() => ({
    city: '', checkIn: addDays(today(), 7), checkOut: addDays(today(), 9),
  }));
  const [history, setHistory] = useState(readHistory);
  const [state, setState] = useState<SearchState>({ kind: 'idle' });
  const [page, setPage] = useState(0);
  const [scenario, setScenario] = useState(0);
  const [panel, setPanel] = useState<'help' | 'recent'>('help');
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef<AbortController | null>(null);
  const cityInput = useRef<HTMLInputElement>(null);
  const loading = state.kind === 'loading';

  function updateHistory(items: Stay[]) {
    setHistory(items);
    try { localStorage.setItem(historyKey, JSON.stringify(items)); } catch { /* memory only */ }
  }

  function edit(changes: Partial<Stay>) {
    setStay({ ...stay, ...changes });
    setState({ kind: 'idle' });
  }

  async function run(trip: Stay) {
    if (pending.current) return;
    setStay(trip);
    if (!trip.city || !trip.checkIn || trip.checkIn < today() || trip.checkOut <= trip.checkIn) {
      setState({ kind: 'error', message: 'Enter a city and choose valid stay dates.' });
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setState({ kind: 'loading' });
    try {
      const response = await fetch('/api/search-hotels', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...trip, modes: scenarios[scenario]?.modes }),
        signal: controller.signal,
      });
      const result: Result = await response.json();
      if (controller.signal.aborted) return;
      if ('error' in result) {
        setState({ kind: 'error', message: result.error });
      } else if (response.ok && result.best) {
        setState({ kind: 'success', result, stay: trip });
        updateHistory([trip, ...history.filter(h => h.city !== trip.city ||
          h.checkIn !== trip.checkIn || h.checkOut !== trip.checkOut)].slice(0, 5));
      } else throw new Error('Unexpected search response');
    } catch {
      if (!controller.signal.aborted) {
        setState({ kind: 'error', message: 'Could not reach the hotel search service. Please try again.' });
      }
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    setState({ kind: 'cancelled' });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    void run({ ...stay, city: stay.city.trim() });
  }

  function openPanel(name: 'help' | 'recent') {
    setPanel(name);
    dialog.current?.showModal();
  }

  function chooseScenario(index: number) {
    setScenario(index);
    setState({ kind: 'idle' });
  }

  return <>
    <div className="hero">
      <header className="wrap">
        <a className="brand" href="./"><img src="/mark.svg" alt="" />Staywise</a>
        <nav>
          <button onClick={() => openPanel('recent')}><History />Recent searches</button>
          <button onClick={() => openPanel('help')}><CircleHelp />How it works</button>
        </nav>
      </header>
      <div className="wrap intro">
        <h1>Great stays.<br /><em>Better rates.</em></h1>
        <p>Compare hotel prices from two suppliers in one search.</p>
      </div>
      <form className="wrap search" onSubmit={submit}>
        <fieldset disabled={loading}>
          <label className="field city">
            <MapPin aria-hidden />
            <span>City
              <input ref={cityInput} placeholder="Where to?" autoComplete="off" required maxLength={80}
                value={stay.city} onChange={e => edit({ city: e.target.value })} />
            </span>
          </label>
          <DateField label="Check-in" min={today()} value={stay.checkIn} change={checkIn =>
            edit({ checkIn, checkOut: checkIn && checkIn >= stay.checkOut ? addDays(checkIn, 1) : stay.checkOut })} />
          <DateField label="Check-out" min={stay.checkIn ? addDays(stay.checkIn, 1) : today()}
            value={stay.checkOut} change={checkOut => edit({ checkOut })} />
          <button className="primary" type="submit">
            {loading ? <><LoaderCircle className="spin" />Searching…</> : <><Search />Search hotels</>}
          </button>
        </fieldset>
      </form>
    </div>

    <main className="wrap">
      {scenario > 0 && <div className="demo">Demo · {scenarios[scenario]?.label}
        <button disabled={loading} onClick={() => chooseScenario(0)}>Reset</button>
      </div>}
      <div aria-live="polite">
        <Results state={state} cancel={cancel} reset={() => setState({ kind: 'idle' })} />
      </div>
      <section className="places" aria-label="Popular destinations">
        <div className="section-head">
          <h2>Popular destinations</h2>
          <div className="controls">
            <button className="circle" aria-label="Previous destinations" disabled={!page}
              onClick={() => setPage(0)}><ArrowLeft /></button>
            <button className="circle" aria-label="Next destinations" disabled={!!page}
              onClick={() => setPage(1)}><ArrowRight /></button>
          </div>
        </div>
        <div className="cards">
          {destinations.slice(page * 4, page * 4 + 4).map(([city, country]) =>
            <button key={city} disabled={loading} className="destination"
              aria-label={'Search hotels in ' + city} onClick={() => void run({ ...stay, city })}>
              <img src={'/places/' + city.toLowerCase() + '.jpg'} alt="" />
              <span>{city}<small>{country}</small></span><ArrowUpRight aria-hidden />
            </button>)}
        </div>
      </section>
      <footer>Demo rates in INR per night, before taxes.</footer>
    </main>

    <dialog ref={dialog} aria-labelledby="panel-title">
      <div className="section-head">
        <h2 id="panel-title">{panel === 'help' ? 'How it works' : 'Recent searches'}</h2>
        <button className="circle" aria-label="Close" onClick={() => dialog.current?.close()}><X /></button>
      </div>
      {panel === 'help' ? <>
        <p>Choose any city and your dates. We check two simulated suppliers at the same time and show the lowest nightly rate. Supplier A wins a tie.</p>
        <p>If a supplier takes more than five seconds, we use the other supplier’s rates. You can cancel a search while it runs.</p>
        <label>Try a demo scenario
          <select disabled={loading} value={scenario} onChange={e => chooseScenario(Number(e.target.value))}>
            {scenarios.map(({ label }, i) => <option value={i} key={label}>{label}</option>)}
          </select>
        </label>
        <button className="primary" onClick={() => {
          dialog.current?.close();
          cityInput.current?.focus();
        }}>Back to search</button>
      </> : history.length === 0 ? <p>Your last five successful searches will appear here.</p> : <>
        {history.map((item, i) => <button className="recent" key={i} disabled={loading} onClick={() => {
          dialog.current?.close();
          void run(item);
        }}><MapPin /><span>{item.city}<small>{displayDate(item.checkIn)} – {displayDate(item.checkOut)}</small></span>
          <ArrowUpRight /></button>)}
        <button className="clear" onClick={() => updateHistory([])}>Clear history</button>
      </>}
    </dialog>
  </>;
}
