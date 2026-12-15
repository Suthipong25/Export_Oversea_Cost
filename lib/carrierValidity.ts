import { computeRateCyclePeriod } from './rateCycle';

/**
 * ตารางอ้างอิงวันหมดอายุของเรท (Quotation Validity) และค่ารถไฟ ICD ลาดกระบัง (LKB Rail Add-on)
 */
export interface LkbAddon {
  add20: number;
  add40: number;
}

const DEFAULT_LKB_ADDON: LkbAddon = { add20: 200, add40: 250 };

// ค่า Add-on ICD ลาดกระบังสำหรับสายเรือที่มีอัตราคงที่
const STATIC_LKB_MAP: Record<string, LkbAddon> = {
  TSL: { add20: 100, add40: 100 },
  CORDELIA: { add20: 100, add40: 200 },
  CULINES: { add20: 100, add40: 180 },
  'SIAM LINER': { add20: 150, add40: 300 },
  MARINUS: { add20: 150, add40: 300 },
  PIL: { add20: 150, add40: 180 },
  SINOKOR: { add20: 100, add40: 150 },
  NAMSUNG: { add20: 160, add40: 160 },
  NUMSUNG: { add20: 160, add40: 160 },
  ESL: { add20: 115, add40: 150 },
};

/**
 * คืนค่ารอบราคาปัจจุบันเป็น fallback เมื่อเรทในฐานข้อมูลไม่ได้ระบุ valid_to ไว้
 */
export function getRouteValidity(): string {
  return computeRateCyclePeriod();
}

/**
 * คำนวณค่าบริการบวกเพิ่ม (Add-on) กรณีส่งตู้ขึ้นที่ ICD ลาดกระบัง (LKB) แทนแหลมฉบัง (LCH)
 */
export function getLkbAddonValues(carrier: string, notes = ''): LkbAddon {
  const c = carrier?.trim().toUpperCase() || '';
  const n = notes?.toLowerCase() || '';

  if (STATIC_LKB_MAP[c]) {
    return STATIC_LKB_MAP[c];
  }

  if (c === 'INTERASIA' || c === 'IAL' || n.includes('lka add up 120/200')) {
    return { add20: 120, add40: 200 };
  }

  if (c === 'COSCO') {
    if (n.includes('+$55/+$110')) return { add20: 55, add40: 110 };
    if (n.includes('ian 612')) return { add20: 50, add40: 100 };
    return { add20: 100, add40: 200 };
  }

  if (c === 'HEUNG A' || n.includes('ex lkb +$100/$150')) {
    if (n.includes('20rf/40rh lkb +$250')) return { add20: 250, add40: 250 };
    return { add20: 100, add40: 150 };
  }

  if (c === 'MULTIBOX') {
    if (n.includes('120/150')) return { add20: 120, add40: 150 };
    return { add20: 200, add40: 200 };
  }

  return DEFAULT_LKB_ADDON;
}
