import { useState } from 'react';
import { Field } from './Sheet.jsx';
import { limitsOf, limitText } from '../lib/fleet.js';

const PRESETS = [
  { key: 'frozen', name: 'Frozen', like: 'ice cream, frozen food', min: null, max: -18 },
  { key: 'chilled', name: 'Chilled', like: 'milk, vegetables, medicine', min: 2, max: 8 },
];
const OWN = 'own';
const text = (x) => (x == null ? '' : String(x));

// The two form values that hold a truck's limits, as text.
export const limitValues = (v) => { const { min, max } = limitsOf(v); return { temp_min: text(min), temp_max: text(max) }; };

// How cold the cargo has to stay. FrostGuard warns when a zone is outside this.
export default function LimitField({ form }) {
  const same = (p) => text(p.min) === form.v.temp_min && text(p.max) === form.v.temp_max;
  const [own, setOwn] = useState(() => !PRESETS.some(same));
  const pick = (e) => {
    const p = PRESETS.find((x) => x.key === e.target.value);
    setOwn(!p);
    if (p) { form.set('temp_min', text(p.min)); form.set('temp_max', text(p.max)); }
  };
  return (
    <>
      <Field as="select" label="Keep the cargo at" name="limits" value={own ? OWN : PRESETS.find(same)?.key || OWN} onChange={pick} hint="You get an alert when it is warmer or colder than this.">
        {PRESETS.map((p) => <option key={p.key} value={p.key}>{p.name}, {limitText(p)} ({p.like})</option>)}
        <option value={OWN}>My own limits</option>
      </Field>
      {own && (
        <div className="fg-2">
          <Field label="Warmest allowed (°C)" type="number" step="0.5" {...form.bind('temp_max')} />
          <Field label="Coldest allowed (°C)" type="number" step="0.5" placeholder="No limit" {...form.bind('temp_min')} />
        </div>
      )}
    </>
  );
}
