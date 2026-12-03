import { Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { clampBigNumberDraft, clampNumberDraft, parseBigNumberDraft, parseNumberDraft } from '@/lib/numbers';
import { useApp } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * A number input that only commits on Enter or blur, so typing a long value
 * does not fire one backend write per keystroke.
 */
export function NumberField({
  value,
  onCommit,
  min = 0,
  max,
  disabled,
  className,
  placeholder,
  ariaLabel,
}: {
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(String(value));
  const draftActive = useRef(false);

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  useEffect(() => {
    return () => {
      if (draftActive.current) {
        draftActive.current = false;
        useApp.getState().markDraft(false);
      }
    };
  }, []);

  const markDraft = (active: boolean): void => {
    if (draftActive.current === active) return;
    draftActive.current = active;
    useApp.getState().markDraft(active);
  };

  const commit = (): void => {
    markDraft(false);
    const parsed = parseNumberDraft(draft);
    if (parsed === null) {
      setDraft(String(value));
      return;
    }
    const next = clampNumberDraft(parsed, value, min, max);
    if (next === null) {
      setDraft(String(value));
      return;
    }
    setDraft(String(next));
    onCommit(next);
  };

  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      className={cn('numeric h-8 w-28 text-right', className)}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(event) => {
        setDraft(event.target.value);
        markDraft(true);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(String(value));
          markDraft(false);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

/**
 * A small integer with − and + buttons around a typed field, for values that
 * move a step at a time, such as a level. Each press commits at once.
 */
export function StepperField({
  value,
  onCommit,
  min = 0,
  max,
  disabled,
  className,
  ariaLabel,
}: {
  value: number;
  onCommit: (value: number) => void;
  min?: number;
  max: number;
  disabled?: boolean;
  className?: string;
  ariaLabel: string;
}) {
  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Button
        variant="outline"
        size="icon-sm"
        disabled={disabled || value <= min}
        title={`Lower ${ariaLabel}`}
        onClick={() => onCommit(Math.max(min, value - 1))}
      >
        <Minus />
        <span className="sr-only">Lower {ariaLabel}</span>
      </Button>
      <NumberField
        value={value}
        onCommit={onCommit}
        min={min}
        max={max}
        disabled={disabled}
        ariaLabel={ariaLabel}
        className="h-8 w-14 text-center"
      />
      <Button
        variant="outline"
        size="icon-sm"
        disabled={disabled || value >= max}
        title={`Raise ${ariaLabel}`}
        onClick={() => onCommit(Math.min(max, value + 1))}
      >
        <Plus />
        <span className="sr-only">Raise {ariaLabel}</span>
      </Button>
    </div>
  );
}

/**
 * A string-backed integer field for 64-bit ids.
 *
 * JavaScript numbers lose precision above 2^53 and several save ids are
 * 17-digit values, so the value never becomes a `number` on this side of the
 * IPC boundary.
 */
export function BigNumberField({
  value,
  onCommit,
  min = 0n,
  max = 9223372036854775807n,
  disabled,
  className,
  placeholder,
  ariaLabel,
}: {
  value: string;
  onCommit: (value: string) => void;
  min?: bigint;
  max?: bigint;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState(value);
  const draftActive = useRef(false);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    return () => {
      if (draftActive.current) {
        draftActive.current = false;
        useApp.getState().markDraft(false);
      }
    };
  }, []);

  const markDraft = (active: boolean): void => {
    if (draftActive.current === active) return;
    draftActive.current = active;
    useApp.getState().markDraft(active);
  };

  const commit = (): void => {
    markDraft(false);
    const parsed = parseBigNumberDraft(draft);
    if (parsed === null) {
      setDraft(value);
      return;
    }
    const next = clampBigNumberDraft(parsed, BigInt(value), min, max);
    if (next === null) {
      setDraft(value);
      return;
    }
    setDraft(next.toString());
    onCommit(next.toString());
  };

  return (
    <Input
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      className={cn('numeric h-8 w-28 text-right', className)}
      value={draft}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(event) => {
        setDraft(event.target.value);
        markDraft(true);
      }}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur();
        if (event.key === 'Escape') {
          setDraft(value);
          markDraft(false);
          event.currentTarget.blur();
        }
      }}
    />
  );
}

export function SearchField({
  value,
  onChange,
  placeholder,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={cn('relative min-w-52 flex-1', className)}>
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      >
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder ?? 'Search'}
        className="h-8 pl-8"
      />
    </div>
  );
}
