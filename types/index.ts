export interface LocalCharges {
  thc20: number;
  thc40: number;
  bl: number;
  seal: number;
  telex: number;
}

export interface FreightRate {
  id?: string;
  carrier: string;
  region: string;
  pol: string;
  pod: string;
  rate20: number;
  rate40: number;
  rate40hq?: number;
  tt: string;
  routing: string;
  routingDetail: string;
  schedule: string;
  notes: string;
  validity?: string;
  validFrom?: string;
  validTo?: string;
  localCharges: LocalCharges;
}

export interface CarrierKnowledge {
  fullName?: string;
  freeTime?: string;
  weightLimit?: string;
  manifest?: string;
  localChargesNote?: string;
  specialRules?: string[];
}

export interface CostBreakdown {
  baseOf: number;
  lkbFee: number;
  finalOfUsd: number;
  // Local Charges in Thailand (THB - เงินบาทไทยล้วน)
  thcThb: number;
  blThb: number;
  sealThb: number;
  telexThb: number;
  totalLocalThb: number;
}

export interface CalculatedRate extends FreightRate {
  ofUsd: number;
  days: number;
  costBreakdown: CostBreakdown;
}
