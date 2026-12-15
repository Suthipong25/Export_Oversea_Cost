const thaiMonthFormatter = new Intl.DateTimeFormat('th-TH-u-ca-gregory', {
  month: 'short',
});

export function computeRateCyclePeriod(date: Date = new Date()): string {
  const year = date.getFullYear();
  const lastDay = new Date(year, date.getMonth() + 1, 0).getDate();
  return `1 - ${lastDay} ${thaiMonthFormatter.format(date)} ${year}`;
}

export function computeRateCycleMonthYear(date: Date = new Date()): string {
  return `${thaiMonthFormatter.format(date)} ${date.getFullYear()}`;
}

export function getRateCycle(date: Date = new Date()) {
  return {
    period: computeRateCyclePeriod(date),
    monthYear: computeRateCycleMonthYear(date),
  };
}

export function getCurrentMonthDateRange(date: Date = new Date()): {
  validFrom: string;
  validTo: string;
} {
  const validFrom = new Date(Date.UTC(date.getFullYear(), date.getMonth(), 1))
    .toISOString()
    .split('T')[0];
  const validTo = new Date(Date.UTC(date.getFullYear(), date.getMonth() + 1, 0))
    .toISOString()
    .split('T')[0];
  return { validFrom, validTo };
}
