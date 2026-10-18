import * as React from 'react';

/**
 * Rota weekly schedule header with day selector (today, selected, shift dots) plus TimeRange.
 * @startingPoint section="Scheduling" subtitle="Week header + day selector" viewport="700x600"
 */
export interface WeekSelectorProps {
  weekStart: Date;
  selected?: Date;
  onSelect?: (d: Date) => void;
  onPrev?: () => void;
  onNext?: () => void;
  today?: Date;
  counts?: Record<string, number>;
  locale?: string;
  status?: React.ReactNode;
}

export declare function WeekSelector(props: WeekSelectorProps): React.ReactElement | null;
