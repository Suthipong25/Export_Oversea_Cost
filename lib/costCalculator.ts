import { FreightRate, LocalCharges, CostBreakdown, CalculatedRate } from '../types';
import { getLkbAddonValues } from './carrierValidity';
import { isPolMatch, isPodMatch } from './routeMatcher';

export const DEFAULT_LOCAL_CHARGES: LocalCharges = {
  thc20: 2800,
  thc40: 4300,
  bl: 1500,
  seal: 300,
  telex: 1500,
};

/**
 * ตรวจสอบว่าเส้นทางเป็นประเภทตู้เย็น (Reefer) หรือไม่ (จุดตรวจเดียวทั้งระบบ)
 */
export function isReeferRate(pod?: string, routingDetail?: string, region?: string): boolean {
  return (
    (pod || '').toLowerCase().includes('reefer') ||
    (routingDetail || '').toLowerCase().includes('reefer') ||
    (region || '').toLowerCase().includes('reefer')
  );
}

/**
 * ดึงค่า Local Charges มาตรฐานเริ่มต้นตามสายเรือและประเภทตู้
 */
export function getDefaultLocalCharges(carrier: string, isReefer = false): LocalCharges {
  const isCosco = carrier?.trim().toUpperCase() === 'COSCO';
  return {
    thc20: isReefer ? 3500 : 2800,
    thc40: isReefer ? 5250 : 4300,
    bl: isCosco ? 1300 : 1500,
    seal: isCosco ? 250 : 300,
    telex: 1500,
  };
}

/**
 * ดึงฐานค่าระวางเรือ (Ocean Freight) ตามประเภทตู้คอนเทนเนอร์
 * 20 -> rate20 | 40 -> rate40 | 40hc/45 -> rate40hq (หรือ rate40 หากไม่มี)
 */
export function getBaseOceanFreight(rate: FreightRate, containerType: string): number {
  if (containerType === '20') {
    return rate.rate20;
  }
  if (containerType === '40') {
    return rate.rate40;
  }
  return rate.rate40hq && rate.rate40hq > 0 ? rate.rate40hq : rate.rate40;
}

/**
 * ตรวจสอบว่าเรทนี้ระบุต้นทางเป็น Lat Krabang โดยตรงอยู่แล้วหรือไม่
 * (ถ้าใช่ แสดงว่าราคาในตารางได้รวมค่ารถไฟ LKB ไว้แล้ว ไม่ต้องบวกซ้ำ)
 */
export function isExplicitLkbRoute(pol: string): boolean {
  const upper = (pol || '').toUpperCase();
  return upper.includes('LAT KRABANG') || upper === 'LKB' || upper === 'THLKB' || upper === 'LKR';
}

/**
 * คำนวณค่ารถไฟ Add-on กรณีส่งตู้จาก ICD ลาดกระบัง
 */
export function calculateLkbFee(rate: FreightRate, origin: string, containerType: string): number {
  if (origin !== 'LKB' || isExplicitLkbRoute(rate.pol)) {
    return 0;
  }
  const lkbAddon = getLkbAddonValues(rate.carrier, rate.notes);
  return containerType === '20' ? lkbAddon.add20 : lkbAddon.add40;
}

export interface CalculateCostParams {
  rate: FreightRate;
  containerType: string;
  quantity: number;
  origin: string;
}

/**
 * คำนวณแจกแจงโครงสร้างต้นทุน All-In ทั้งหมด (Ocean Freight + LKB + Local Charges ในไทย)
 * จุดคำนวณเดียวของทั้งระบบ ป้องกันความคลาดเคลื่อนระหว่างการ์ดและตาราง
 */
export function calculateFreightCost({
  rate,
  containerType,
  quantity,
  origin,
}: CalculateCostParams): CostBreakdown {
  const is20 = containerType === '20';

  // 1. Ocean Freight & LKB Rail Add-on
  const baseOf = getBaseOceanFreight(rate, containerType);
  const lkbFee = calculateLkbFee(rate, origin, containerType);
  const finalOfUsd = (baseOf + lkbFee) * quantity;

  // 2. Local Charges ในไทย (เป็นเงินไทยบาท THB ล้วนอย่างเดียวเท่านั้น)
  const lc = rate.localCharges || DEFAULT_LOCAL_CHARGES;
  const baseThc = is20 ? lc.thc20 : lc.thc40;

  // THC และ Seal คิดต่อตู้ (คูณ quantity) เป็นเงินบาท
  const thcThb = baseThc * quantity;
  const sealThb = lc.seal * quantity;

  // B/L และ Telex คิดต่อชิปเมนต์/ต่อชุด (ไม่คูณ quantity) เป็นเงินบาท
  const blThb = lc.bl;
  const telexThb = lc.telex || 0;

  const totalLocalThb = thcThb + blThb + sealThb + telexThb;

  return {
    baseOf,
    lkbFee,
    finalOfUsd,
    thcThb,
    blThb,
    sealThb,
    telexThb,
    totalLocalThb,
  };
}

/**
 * สรุป Local Charges แสดงผลแบบสั้นในตาราง (THC, B/L, Seal เป็นเงินไทยบาท THB ล้วน)
 */
export function formatLocalChargesSummary(
  localCharges?: LocalCharges
): string {
  const lc = localCharges || DEFAULT_LOCAL_CHARGES;
  return `THC: ฿${lc.thc40.toLocaleString()} | B/L: ฿${lc.bl.toLocaleString()} | Seal: ฿${lc.seal.toLocaleString()}`;
}

/**
 * สกัดตัวเลขวันขั้นต่ำจากข้อความ Transit Time (เช่น "7-10 Days" -> 7) เพื่อใช้จัดเรียงความเร็ว
 */
export function parseTransitDays(tt: string): number {
  if (!tt) return 99;
  const match = tt.match(/\d+/);
  return match ? parseInt(match[0], 10) : 99;
}

export interface FilterRatesParams {
  rates: FreightRate[];
  origin: string;
  destination: string;
  selectedCarrier: string;
  eqType: 'Dry' | 'Reefer' | 'Special';
  containerType: string;
  quantity: number;
  directOnly: boolean;
  sortOption: 'price' | 'transit';
}

/**
 * กรอง จัดเรียง และคำนวณต้นทุนเรทค่าระวางตามเงื่อนไขการค้นหา (Pure Function)
 */
export function filterAndCalculateRates({
  rates,
  origin,
  destination,
  selectedCarrier,
  eqType,
  containerType,
  quantity,
  directOnly,
  sortOption,
}: FilterRatesParams): CalculatedRate[] {
  const dest = destination.trim();
  if (!dest && selectedCarrier === 'ALL') return [];

  const is20 = containerType === '20';
  const isLKB = origin === 'LKB';

  const rawMatched = rates.filter((r) => {
    const podMatch = dest ? isPodMatch(r.pod, dest) : true;
    const polMatch = isPolMatch(r.pol, origin);
    const directMatch = directOnly ? r.routing.toUpperCase() === 'DIRECT' : true;
    const carrierMatch = selectedCarrier === 'ALL' || r.carrier === selectedCarrier;
    const eqMatch = eqType === 'Reefer' ? isReeferRate(r.pod, r.routingDetail, r.region) : true;
    const hasRate = is20 ? r.rate20 > 0 : (r.rate40hq && r.rate40hq > 0) || r.rate40 > 0;
    return podMatch && polMatch && directMatch && carrierMatch && eqMatch && hasRate;
  });

  const matched = isLKB
    ? rawMatched.filter((r) => {
        if (isExplicitLkbRoute(r.pol)) return true;
        const hasSibling = rawMatched.some(
          (other) =>
            other !== r &&
            other.carrier === r.carrier &&
            other.pod === r.pod &&
            other.routingDetail === r.routingDetail &&
            isExplicitLkbRoute(other.pol)
        );
        return !hasSibling;
      })
    : rawMatched;

  const calculated: CalculatedRate[] = matched.map((item) => {
    const costBreakdown = calculateFreightCost({
      rate: item,
      containerType,
      quantity,
      origin,
    });

    return {
      ...item,
      ofUsd: costBreakdown.finalOfUsd,
      days: parseTransitDays(item.tt),
      costBreakdown,
    };
  });

  calculated.sort((a, b) => (sortOption === 'price' ? a.ofUsd - b.ofUsd : a.days - b.days));
  return calculated;
}
