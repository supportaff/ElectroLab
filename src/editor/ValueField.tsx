import { useEffect, useState } from 'react';
import { formatForInput, parseValue } from '@engine/math/units';

interface Props {
  value: number;
  unit?: string;
  onChange: (value: number) => void;
  id?: string;
  min?: number;
  max?: number;
}

/**
 * A numeric field that speaks engineering notation.
 *
 * The user's raw text is kept while they type and only parsed on blur or
 * Enter. Reformatting mid-keystroke would fight the user — typing `4k7` passes
 * through the intermediate `4k`, which is a different valid number, and
 * rewriting the field at that moment makes the input unusable.
 */
export function ValueField({ value, unit, onChange, id, min, max }: Props) {
  const [text, setText] = useState(() => formatForInput(value));
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);

  // Follow external changes (undo, a lesson setting a value) unless being typed in.
  useEffect(() => {
    if (!editing) setText(formatForInput(value));
  }, [value, editing]);

  const commit = () => {
    const parsed = parseValue(text);
    setEditing(false);
    if (parsed === null) {
      setInvalid(true);
      setText(formatForInput(value));
      // Clear the hint once the user has seen it.
      window.setTimeout(() => setInvalid(false), 2000);
      return;
    }
    setInvalid(false);
    let next = parsed;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    onChange(next);
    setText(formatForInput(next));
  };

  return (
    <div className="relative">
      <input
        id={id}
        type="text"
        inputMode="decimal"
        className={`field pr-8 tabular ${invalid ? 'border-danger' : ''}`}
        value={text}
        onFocus={() => setEditing(true)}
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            (event.target as HTMLInputElement).blur();
          }
          if (event.key === 'Escape') {
            setText(formatForInput(value));
            setEditing(false);
            (event.target as HTMLInputElement).blur();
          }
        }}
        aria-invalid={invalid}
      />
      {unit && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-faint">
          {unit}
        </span>
      )}
      {invalid && (
        <p className="mt-1 text-[11px] text-danger">
          Not a value I recognise. Try 4k7, 2.2u or 100.
        </p>
      )}
    </div>
  );
}
