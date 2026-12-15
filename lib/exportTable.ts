import { FreightRate, CarrierKnowledge } from '../types';
import { getLkbAddonValues } from './carrierValidity';
import { computeRateCyclePeriod } from './rateCycle';
import { formatLocalChargesSummary } from './costCalculator';

export const ORIGIN_LABELS: Record<string, string> = {
  LCH: 'Laem Chabang',
  BKK: 'Bangkok',
  LKB: 'Lat Krabang',
};

export const TARIFF_TABLE_HEADERS = [
  'POL',
  'POD',
  'COUNTRY',
  'CARRIER',
  'CURRENCY',
  "RATE 20'GP",
  "RATE 40'HQ",
  "LKB ADD ON PER 20'/40'",
  'T/S',
  'T/T',
  'F/T',
  'Valid date',
  'LOCAL CHARGE (THB)',
  'REMARKS',
];

export interface FormattedTariffRow {
  pol: string;
  pod: string;
  country: string;
  carrier: string;
  rate20: number;
  rate40: number;
  lkbText: string;
  isDirect: boolean;
  routingLabel: string;
  tt: string;
  freeTime: string;
  validity: string;
  localChargesSummary: string;
  remarks: string;
}

export function formatTariffRow(
  rate: FreightRate,
  origin: string,
  knowledgeBase: Record<string, CarrierKnowledge>
): FormattedTariffRow {
  const originLabel = ORIGIN_LABELS[origin] || 'Lat Krabang';
  const lkb = getLkbAddonValues(rate.carrier, rate.notes);
  const kb = knowledgeBase[rate.carrier] || {};
  const isDirect = rate.routing === 'DIRECT';

  return {
    pol: rate.pol || originLabel,
    pod: rate.pod,
    country: rate.region || 'International',
    carrier: rate.carrier,
    rate20: rate.rate20,
    rate40: rate.rate40hq || rate.rate40,
    lkbText: `+$${lkb.add20} / +$${lkb.add40}`,
    isDirect,
    routingLabel: isDirect ? 'DIRECT' : 'T/S',
    tt: rate.tt,
    freeTime: kb.freeTime || '14 Days Combined',
    validity: rate.validity || computeRateCyclePeriod(),
    localChargesSummary: formatLocalChargesSummary(rate.localCharges),
    remarks: rate.notes || '-',
  };
}

export interface GenerateTsvParams {
  rates: FreightRate[];
  origin: string;
  knowledgeBase: Record<string, CarrierKnowledge>;
}

/**
 * แปลงรายการเรทเป็นตาราง TSV (Tab-Separated Values) สำหรับคัดลอกลง Excel หรือ Google Sheets
 */
export function generateTariffTsv({
  rates,
  origin,
  knowledgeBase,
}: GenerateTsvParams): string {
  const rows = rates.map((r) => {
    const row = formatTariffRow(r, origin, knowledgeBase);
    return [
      row.pol,
      row.pod,
      row.country,
      row.carrier,
      'USD',
      `$${row.rate20}`,
      `$${row.rate40}`,
      row.lkbText,
      row.routingLabel,
      row.tt,
      row.freeTime,
      row.validity,
      row.localChargesSummary,
      row.remarks,
    ].join('\t');
  });

  return [TARIFF_TABLE_HEADERS.join('\t'), ...rows].join('\n');
}
