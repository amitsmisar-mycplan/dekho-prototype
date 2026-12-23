'use client';

import { useId } from 'react';
import { formatCopy } from '@/lib/copy';
import { commonCopy } from '@/.generated/copy/common';
import type { TitleFilter } from '@/lib/data';

const formats = [
  { value: 'all', label: commonCopy.format_all },
  { value: 'movie', label: commonCopy.format_movies },
  { value: 'series', label: commonCopy.format_series },
] as const;

export function TitleFormatFilter({ value, onChange }: { value: TitleFilter; onChange: (filter: TitleFilter) => void }) {
  const name = useId();
  return <fieldset className="title-format-filter">
    <legend className="sr-only">{formatCopy(commonCopy.title_format)}</legend>
    <div className="title-format-options">{formats.map(option => <label key={option.value}>
      <input type="radio" name={name} value={option.value} checked={value === option.value} onChange={() => onChange(option.value)}/>
      <span>{formatCopy(option.label)}</span>
    </label>)}</div>
  </fieldset>;
}
