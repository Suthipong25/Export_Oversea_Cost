import { supabase } from './supabase';
import { FreightRate } from '../types';
import { getDefaultLocalCharges, isReeferRate } from './costCalculator';

interface SupabaseFreightRow {
  id: string;
  pol: string | null;
  pod: string;
  rate_20gp: string | number | null;
  rate_40gp: string | number | null;
  rate_40hq: string | number | null;
  transit_time: string | null;
  routing_type: string | null;
  service_name: string | null;
  frequency: string | null;
  remarks: string | null;
  valid_from: string | null;
  valid_to: string | null;
  carriers: { code: string; name: string } | null;
  ports: { country: string; region: string } | null;
}

const FETCH_STEP = 1000;

function mapSupabaseRow(item: SupabaseFreightRow): FreightRate {
  const carrierCode = item.carriers?.code || 'UNKNOWN';
  const region = item.ports?.region || 'International';
  const isReefer = isReeferRate(item.pod, item.service_name || '', region);

  return {
    id: item.id,
    carrier: carrierCode,
    region,
    pol: item.pol || 'LCH / BKK',
    pod: item.pod,
    rate20: parseFloat(String(item.rate_20gp || 0)) || 0,
    rate40: parseFloat(String(item.rate_40gp || 0)) || 0,
    rate40hq: parseFloat(String(item.rate_40hq || item.rate_40gp || 0)) || 0,
    validFrom: item.valid_from || undefined,
    validTo: item.valid_to || undefined,
    validity: item.valid_to
      ? `${item.valid_from ? item.valid_from.substring(5) : ''} - ${item.valid_to}`
      : undefined,
    tt: item.transit_time || '',
    routing: (item.routing_type as 'DIRECT' | 'TRANSSHIPMENT') || 'DIRECT',
    routingDetail: item.service_name || '',
    schedule: item.frequency || '',
    notes: item.remarks || '',
    localCharges: getDefaultLocalCharges(carrierCode, isReefer),
  };
}

export interface FetchRatesResult {
  rates: FreightRate[];
  error: string | null;
}

/**
 * ดึงเรทค่าระวางเรือที่ active ทั้งหมดจาก Supabase (ใช้ร่วมกันได้ทั้ง Server Component และ Client Hook)
 */
export async function fetchActiveFreightRates(): Promise<FetchRatesResult> {
  try {
    const allRows: SupabaseFreightRow[] = [];
    let from = 0;

    while (true) {
      const { data, error } = await supabase
        .from('freight_rates')
        .select(`
          id, pol, pod, rate_20gp, rate_40gp, rate_40hq, transit_time, routing_type, service_name, frequency, remarks, valid_from, valid_to,
          carriers ( code, name ),
          ports ( country, region )
        `)
        .eq('is_active', true)
        .order('id', { ascending: true })
        .range(from, from + FETCH_STEP - 1);

      if (error) {
        console.warn('Supabase fetch error:', error);
        return { rates: [], error: 'ไม่สามารถดึงข้อมูลค่าระวางจาก Supabase Cloud ได้' };
      }

      if (!data || data.length === 0) break;
      allRows.push(...(data as unknown as SupabaseFreightRow[]));
      if (data.length < FETCH_STEP) break;
      from += FETCH_STEP;
    }

    return { rates: allRows.map(mapSupabaseRow), error: null };
  } catch (e) {
    console.warn('Network error fetching live rates:', e);
    return { rates: [], error: 'เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาลองใหม่อีกครั้ง' };
  }
}
