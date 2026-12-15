import fs from 'fs';
import path from 'path';
import { Suspense } from 'react';
import { CarrierKnowledge } from '../types';
import { RateDashboard } from '../components/RateDashboard';
import { DashboardSkeleton } from '../components/Skeletons';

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

export default function HomePage() {
  const initialKnowledgeBase = loadInitialKnowledgeBase();

  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <RateDashboard initialKnowledgeBase={initialKnowledgeBase} />
    </Suspense>
  );
}
