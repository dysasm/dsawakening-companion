import { Minus, Plus, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { clampBigNumberDraft, clampNumberDraft, parseBigNumberDraft, parseNumberDraft } from '@/lib/numbers';
import { useApp } from '@/lib/store';
import { cn } from '@/lib/utils';

/**
 * A number input that only commits on Enter or blur, so typing a long value
 * does not fire one backend write per keystroke.
 */
export function NumberField({
  id,
  value,
  onCommit,
  min = 0,
  max,
  disabled,
  className,
  placeholder,
  ariaLabel,
}: {
  id?: string;
  value: number;
  onCommit: (value: number) => unknown;
  min?: number;
  max?: number;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  // null means "not editing; show the prop value directly" — avoids effect sync
  // races and ensures failed commits snap back to the real saved value.
  const [draft, setDraft] = useState<string | null>(null);
  const draftActive = useRef(false);

  const markDraft = (active: boolean): void => {
    if (draftActive.current === active) return;
    draftActive.current = active;
    useApp.getState().markDraft(active);
  };

  useEffect(() => {
    return () => {
      if (draftActive.current) {
        draftActive.current = false;
        useApp.getState().markDraft(false);
      }
    };
  }, []);

  const commit = (): void => {
    if (!draftActive.current || draft === null) {
      setDraft(null);
      return;
    }
    markDraft(false);
    const currentDraft = draft;
    setDraft(null);
    const parsed = parseNumberDraft(currentDraft);
    if (parsed === null) return;
    const next = clampNumberDraft(parsed, value, min, max);
    if (next === null) return;
    void onCommit(next);
  };

  return (
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      className={cn('numeric h-8 w-28 text-right', className)}
      value={draft ?? String(value)}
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
          markDraft(false);
          setDraft(null);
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
  id,
  value,
  onCommit,
  min = 0,
  max,
  disabled,
  className,
  ariaLabel,
}: {
  id?: string;
  value: number;
  onCommit: (value: number) => unknown;
  min?: number;
  max: number;
  disabled?: boolean;
  className?: string;
  ariaLabel: string;
}) {
  return (
    <div className={cn('flex items-center gap-1', className)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon-sm"
            disabled={disabled || value <= min}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void onCommit(Math.max(min, value - 1))}
          >
            <Minus />
            <span className="sr-only">Lower {ariaLabel}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Lower {ariaLabel}</TooltipContent>
      </Tooltip>
      <NumberField
        id={id}
        value={value}
        onCommit={onCommit}
        min={min}
        max={max}
        disabled={disabled}
        ariaLabel={ariaLabel}
        className="h-8 w-14 text-center"
      />
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="icon-sm"
            disabled={disabled || value >= max}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => void onCommit(Math.min(max, value + 1))}
          >
            <Plus />
            <span className="sr-only">Raise {ariaLabel}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent>Raise {ariaLabel}</TooltipContent>
      </Tooltip>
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
  id,
  value,
  onCommit,
  min = 0n,
  max = 9223372036854775807n,
  disabled,
  className,
  placeholder,
  ariaLabel,
}: {
  id?: string;
  value: string;
  onCommit: (value: string) => unknown;
  min?: bigint;
  max?: bigint;
  disabled?: boolean;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const draftActive = useRef(false);

  const markDraft = (active: boolean): void => {
    if (draftActive.current === active) return;
    draftActive.current = active;
    useApp.getState().markDraft(active);
  };

  useEffect(() => {
    return () => {
      if (draftActive.current) {
        draftActive.current = false;
        useApp.getState().markDraft(false);
      }
    };
  }, []);

  const commit = (): void => {
    if (!draftActive.current || draft === null) {
      setDraft(null);
      return;
    }
    markDraft(false);
    const currentDraft = draft;
    setDraft(null);
    const parsed = parseBigNumberDraft(currentDraft);
    if (parsed === null) return;
    let currentBig: bigint;
    try {
      currentBig = BigInt(value);
    } catch {
      currentBig = 0n;
    }
    const next = clampBigNumberDraft(parsed, currentBig, min, max);
    if (next === null) return;
    void onCommit(next.toString());
  };

  return (
    <Input
      id={id}
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      className={cn('numeric h-8 w-28 text-right', className)}
      value={draft ?? value}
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
          markDraft(false);
          setDraft(null);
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
      <Search
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder ?? 'Search'}
        className={cn('h-8 pl-8', value && 'pr-7')}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          className="absolute top-1/2 right-1.5 flex size-5 -translate-y-1/2 items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
