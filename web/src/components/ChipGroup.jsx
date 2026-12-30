import React, { useId, useState, useRef } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Input } from '@/components/ui/input';
import { Icon } from '@/lib/icons';
import { cn } from '@/lib/utils';
import { filterChips, needsFilter, chipSub, gridNeighbor } from '@/lib/chips';

const COLUMNS = {
  4: 'grid-cols-4 min-[720px]:grid-cols-6',
  2: 'grid-cols-2 min-[720px]:grid-cols-3',
  zones: 'grid-cols-4 min-[720px]:grid-cols-7',
  3: 'grid-cols-3',
  half: 'grid-cols-2',
  1: 'grid-cols-1',
};

/**
 * Coded field as a grid of paper-code chips (BUILD_PLAN.md 5.4).
 *
 * - `items`: entries from packages/shared: { code, label, paper_label, print_code }, in paper legend order.
 * - `value` / `onChange(code)`: the selected code, '' for none.
 * - `face`: what to print large on the chip. Default is the code. Religion uses the name; relation uses 1 to 5.
 * - `showSub`: false to hide the small label under the face (religion shows only the name).
 * - `columns`: 4 (default, 6 from 720 px), 2 for lists with long labels, 3 or 'half' (2) at any width, 'zones' for all seven zones in one row, 1 for a stack.
 * - `allowClear`: tapping the selected chip clears it. Leave off for required fields.
 * - `filter`: force the filter box on or off. By default long lists (12 or more) get one.
 *
 * Each grid is a radiogroup. Arrow keys move between chips (up and down move by row), Space selects.
 */
export function ChipGroup({
  label, items, value = '', onChange, name, required = false, allowClear = false,
  face, showSub = true, columns = 4, filter, hint, error, className, disabled = false,
}) {
  const uid = useId();
  const labelId = `${uid}-label`;
  const noteId = `${uid}-note`;
  const [query, setQuery] = useState('');
  const groupRef = useRef(null);

  const showFilter = filter ?? needsFilter(items);
  const visible = showFilter ? filterChips(items, query, value) : items;
  const nameFace = typeof face === 'function' ? face : (it) => it.code;
  const describedBy = [hint && `${noteId}-hint`, error && `${noteId}-error`].filter(Boolean).join(' ') || undefined;

  const handleChange = (next) => {
    if (next === '' && !allowClear) return; // radio behaviour: a chosen option stays chosen
    onChange?.(next);
  };

  /* Up and down move by row. Left and right come from the toggle group (roving focus). */
  const handleKeyDownCapture = (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    const chips = [...groupRef.current.querySelectorAll('[role="radio"]')];
    const index = chips.indexOf(document.activeElement);
    if (index < 0) return;
    e.preventDefault();
    e.stopPropagation();
    const rects = chips.map((c) => c.getBoundingClientRect());
    chips[gridNeighbor(rects, index, e.key === 'ArrowDown' ? 'down' : 'up')].focus();
  };

  return (
    <div className={cn('space-y-2', className)} data-field={name} data-chip-group={name}>
      <p id={labelId} className="font-bold">
        {label}{required && <span aria-hidden="true" className="text-destructive"> *</span>}
      </p>

      {showFilter && (
        <div className="relative">
          <Icon.Search size={20} strokeWidth={2} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type to narrow, for example hs"
            aria-label={`Filter ${label}`}
            aria-controls={`${uid}-grid`}
            className="pl-10"
            autoComplete="off"
          />
        </div>
      )}

      <ToggleGroup
        ref={groupRef}
        id={`${uid}-grid`}
        type="single"
        role="radiogroup"
        value={value || ''}
        onValueChange={handleChange}
        disabled={disabled}
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        aria-invalid={error ? true : undefined}
        onKeyDownCapture={handleKeyDownCapture}
        className={cn('grid items-stretch justify-stretch gap-2', COLUMNS[columns])}
      >
        {visible.map((it) => {
          const sub = chipSub(it);
          return (
            <ToggleGroupItem
              key={it.code}
              value={it.code}
              aria-label={showSub ? `${nameFace(it)}, ${sub}` : nameFace(it)}
              title={it.label}
              className="flex h-auto min-h-16 min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border border-input bg-background px-0.5 py-1.5 sm:px-1 text-foreground hover:bg-muted data-[state=on]:bg-primary data-[state=on]:text-primary-foreground"
            >
              <span className="max-w-full text-[1.25rem] font-bold leading-none [overflow-wrap:anywhere]">{nameFace(it)}</span>
              {showSub && <span className="line-clamp-2 max-w-full text-xs font-normal sm:text-[0.8125rem] [overflow-wrap:anywhere] leading-tight">{sub?.replaceAll('/', '/\u200b')}</span>}
            </ToggleGroupItem>
          );
        })}
      </ToggleGroup>

      {showFilter && query.trim() !== '' && filterChips(items, query, '').length === 0 && (
        <p role="status" className="font-bold">No match for "{query}". Clear the filter to see every option.</p>
      )}
      {hint && <p id={`${noteId}-hint`}>{hint}</p>}
      {error && <p id={`${noteId}-error`} role="alert" className="font-bold text-destructive">{error}</p>}
    </div>
  );
}
