import fs from 'fs';
import path from 'path';
import { Suspense } from 'react';
import { CarrierKnowledge } from '../types';
import { fetchActiveFreightRates } from '../lib/freightRates';
import { RateDashboard } from '../components/RateDashboard';
import { DashboardSkeleton } from '../components/Skeletons';

export const dynamic = 'force-dynamic';

let cachedKnowledgeBase: Record<string, CarrierKnowledge> | null = null;

function loadInitialKnowledgeBase(): Record<string, CarrierKnowledge> {
  if (cachedKnowledgeBase) return cachedKnowledgeBase;
  try {
    const filePath = path.join(process.cwd(), 'data', 'all_rates_database.json');
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as { carrierKnowledgeBase?: Record<string, CarrierKnowledge> };
    cachedKnowledgeBase = parsed.carrierKnowledgeBase || {};
  } catch {
    cachedKnowledgeBase = {};
  }
  return cachedKnowledgeBase;
}

async function RatesLoader() {
  const initialKnowledgeBase = loadInitialKnowledgeBase();
  const { rates, error } = await fetchActiveFreightRates();

  return (
    <RateDashboard
      initialRates={rates}
      initialCloudLive={!error}
      initialError={error}
      initialKnowledgeBase={initialKnowledgeBase}
    />
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <RatesLoader />
    </Suspense>
  );
}
