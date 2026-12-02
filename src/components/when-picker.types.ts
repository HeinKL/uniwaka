export type WhenPickerProps = {
  /** The chosen day and time */
  value: Date;
  onChange: (value: Date) => void;
  /** Earliest and latest day that can be picked */
  minimumDate: Date;
  maximumDate: Date;
  /** Label for the time field, e.g. "Arrive at Unitec" */
  timeLabel: string;
  /** Show only the time field (the day is chosen some other way, e.g. chips) */
  timeOnly?: boolean;
};

/** Keep `value`'s time but move it to `day`'s date. */
export function withDate(value: Date, day: Date) {
  const d = new Date(value);
  d.setFullYear(day.getFullYear(), day.getMonth(), day.getDate());
  return d;
}

/** Keep `value`'s date but set the time from `time`. */
export function withTime(value: Date, time: Date) {
  const d = new Date(value);
  d.setHours(time.getHours(), time.getMinutes(), 0, 0);
  return d;
}
