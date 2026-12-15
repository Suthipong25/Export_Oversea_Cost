'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { supabase } from '../lib/supabase';
import { FreightRate, CarrierKnowledge, CalculatedRate } from '../types';
import { Header } from './Header';
import { SearchSection } from './SearchSection';
import { ContainerSelector } from './ContainerSelector';
import { RateCard } from './RateCard';
import { Pagination } from './Pagination';
import { RateCardsSkeleton } from './Skeletons';
import { Zap, DollarSign, Search, AlertCircle, Table, LayoutGrid, Copy, Check, RefreshCw } from 'lucide-react';
import { isPolMatch, isPodMatch } from '../lib/routeMatcher';
import {
  calculateFreightCost,
  getDefaultLocalCharges,
  parseTransitDays,
  DEFAULT_EXCHANGE_RATE,
} from '../lib/costCalculator';

// Code splitting: โหลดเฉพาะเมื่อผู้ใช้สลับมุมมองหรือเปิด modal
const TariffTable = dynamic(() => import('./TariffTable').then((m) => m.TariffTable), {
  loading: () => <RateCardsSkeleton count={2} />,
});
const RemarksModal = dynamic(() => import('./RemarksModal').then((m) => m.RemarksModal));
const PdfUploaderModal = dynamic(() => import('./PdfUploaderModal').then((m) => m.PdfUploaderModal));

const PAGE_SIZE = 20;
const FX_CACHE_KEY = 'export_fx_usd_thb';
const FX_CACHE_TTL_MS = 60 * 60 * 1000; // 1 ชั่วโมง
const REALTIME_DEBOUNCE_MS = 700;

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

interface RateDashboardProps {
  initialKnowledgeBase: Record<string, CarrierKnowledge>;
}

export function RateDashboard({ initialKnowledgeBase }: RateDashboardProps) {
  // ============================================================================
  // 1. Database & Connectivity States
  // ============================================================================
  const [rates, setRates] = useState<FreightRate[]>([]);
  const [knowledgeBase, setKnowledgeBase] = useState<Record<string, CarrierKnowledge>>(initialKnowledgeBase);
  const [isLoadingRates, setIsLoadingRates] = useState(true);
  const [isCloudLive, setIsCloudLive] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Refs สำหรับกันยิง API ซ้ำ (in-flight lock + debounce)
  const inFlightRef = useRef(false);
  const pendingRefetchRef = useRef(false);
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ============================================================================
  // 2. Search, Filter, Pagination & Equipment States
  // ============================================================================
  const [origin, setOrigin] = useState('LCH');
  const [destination, setDestination] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedCarrier, setSelectedCarrier] = useState<string>('ALL');
  const [exchangeRate, setExchangeRate] = useState<number>(DEFAULT_EXCHANGE_RATE);
  const [eqType, setEqType] = useState<'Dry' | 'Reefer' | 'Special'>('Dry');

  const [containerType, setContainerType] = useState('40hc');
  const [quantity, setQuantity] = useState(1);

  const [sortOption, setSortOption] = useState<'price' | 'transit'>('price');
  const [directOnly, setDirectOnly] = useState(false);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [copiedTable, setCopiedTable] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);

  const [isRemarksOpen, setIsRemarksOpen] = useState(false);
  const [isPdfModalOpen, setIsPdfModalOpen] = useState(false);

  // ============================================================================
  // 3. Helper Functions & Derived Lists
  // ============================================================================
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 5000);
  }, []);

  const allPorts = useMemo(() => {
    const portSet = new Set<string>();
    rates.forEach((r) => {
      if (r.pod?.trim()) portSet.add(r.pod.trim());
    });
    return Array.from(portSet).sort((a, b) => a.localeCompare(b));
  }, [rates]);

  const carriersList = useMemo(() => {
    return Array.from(new Set(rates.map((r) => r.carrier))).sort();
  }, [rates]);

  // ============================================================================
  // 4. Cached FX Rate & Deduplicated Supabase Real-time Sync
  // ============================================================================
  useEffect(() => {
    const controller = new AbortController();
    const loadFxRate = async () => {
      try {
        const cachedRaw = sessionStorage.getItem(FX_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as { rate: number; ts: number };
          if (cached.rate > 0 && Date.now() - cached.ts < FX_CACHE_TTL_MS) {
            queueMicrotask(() => setExchangeRate(cached.rate));
            return;
          }
        }
      } catch {
        // sessionStorage อาจไม่พร้อมใช้งานในบางโหมด
      }

      try {
        const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
        const data = await res.json();
        if (data?.rates?.THB) {
          const liveRate = parseFloat(Number(data.rates.THB).toFixed(2));
          setExchangeRate(liveRate);
          try {
            sessionStorage.setItem(FX_CACHE_KEY, JSON.stringify({ rate: liveRate, ts: Date.now() }));
          } catch {
            // ข้ามถ้าเขียน cache ไม่ได้
          }
        }
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        console.error('Error fetching live FX rate:', err);
      }
    };

    void loadFxRate();
    return () => controller.abort();
  }, []);

  const fetchLiveRates = useCallback(async () => {
    // กันการยิงซ้ำซ้อนระหว่างที่กำลังดึงข้อมูลอยู่
    if (inFlightRef.current) {
      pendingRefetchRef.current = true;
      return;
    }

    inFlightRef.current = true;
    try {
      do {
        pendingRefetchRef.current = false;
        let allRows: SupabaseFreightRow[] = [];
        let from = 0;
        const step = 1000;
        let fetchFailed = false;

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
            .range(from, from + step - 1);

          if (error) {
            console.warn('Supabase fetch error:', error);
            setLoadError('ไม่สามารถดึงข้อมูลค่าระวางจาก Supabase Cloud ได้');
            fetchFailed = true;
            break;
          }
          if (!data || data.length === 0) break;
          allRows = allRows.concat(data as unknown as SupabaseFreightRow[]);
          if (data.length < step) break;
          from += step;
        }

        if (!fetchFailed) {
          const mapped: FreightRate[] = allRows.map((item) => {
            const carrierCode = item.carriers?.code || 'UNKNOWN';
            const region = item.ports?.region || 'International';
            const isReefer =
              item.pod.toLowerCase().includes('reefer') ||
              (item.service_name || '').toLowerCase().includes('reefer') ||
              region.toLowerCase().includes('reefer');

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
          });

          setRates(mapped);
          setIsCloudLive(true);
          setLoadError(null);
        }
      } while (pendingRefetchRef.current);
    } catch (e) {
      console.warn('Network error fetching live rates:', e);
      setLoadError('เชื่อมต่อฐานข้อมูลไม่ได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      inFlightRef.current = false;
      setIsLoadingRates(false);
    }
  }, []);

  const scheduleDebouncedRefresh = useCallback(
    (toastText?: string) => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        realtimeTimerRef.current = null;
        if (toastText) showToast(toastText);
        void fetchLiveRates();
      }, REALTIME_DEBOUNCE_MS);
    },
    [fetchLiveRates, showToast]
  );

  useEffect(() => {
    void fetchLiveRates();

    const channel = supabase
      .channel('freight-rates-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'freight_rates' },
        () => {
          // รวม event ที่ไหลมาติดกัน (เช่น sync 100 แถว) ให้ยิงดึงข้อมูลใหม่เพียง 1 ครั้ง
          scheduleDebouncedRefresh('🔔 มีการอัปเดตราคาใหม่จาก Supabase Cloud แบบ Real-time!');
        }
      )
      .subscribe();

    return () => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [fetchLiveRates, scheduleDebouncedRefresh]);

  // ============================================================================
  // 5. Cost, Filter & Pagination Engine (Memoized)
  // ============================================================================
  const filteredRates: CalculatedRate[] = useMemo(() => {
    if (!hasSearched) return [];
    if (!destination.trim() && selectedCarrier === 'ALL') return [];

    const is20 = containerType === '20';
    const isLKB = origin === 'LKB';

    const rawMatched = rates.filter((r) => {
      const podMatch = destination.trim() ? isPodMatch(r.pod, destination) : true;
      const polMatch = isPolMatch(r.pol, origin);
      const directMatch = directOnly ? r.routing.toUpperCase() === 'DIRECT' : true;
      const carrierMatch = selectedCarrier === 'ALL' || r.carrier === selectedCarrier;
      const isReeferRoute =
        r.pod.toLowerCase().includes('reefer') ||
        r.routingDetail.toLowerCase().includes('reefer') ||
        r.region.toLowerCase().includes('reefer');
      const eqMatch = eqType === 'Reefer' ? isReeferRoute : true;
      const hasRate = is20 ? r.rate20 > 0 : (r.rate40hq && r.rate40hq > 0) || r.rate40 > 0;
      return podMatch && polMatch && directMatch && carrierMatch && eqMatch && hasRate;
    });

    const matched = isLKB
      ? rawMatched.filter((r) => {
          const isExplicitLkb = r.pol.toUpperCase().includes('LAT KRABANG') || r.pol.toUpperCase() === 'LKB';
          if (isExplicitLkb) return true;
          const hasSibling = rawMatched.some(
            (other) =>
              other !== r &&
              other.carrier === r.carrier &&
              other.pod === r.pod &&
              other.routingDetail === r.routingDetail &&
              (other.pol.toUpperCase().includes('LAT KRABANG') || other.pol.toUpperCase() === 'LKB')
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
        exchangeRate,
      });

      return {
        ...item,
        ofUsd: costBreakdown.finalOfUsd,
        grandTotalUsd: costBreakdown.grandTotalUsd,
        days: parseTransitDays(item.tt),
        costBreakdown,
      };
    });

    calculated.sort((a, b) => {
      if (sortOption === 'price') return a.ofUsd - b.ofUsd;
      return a.days - b.days;
    });

    return calculated;
  }, [
    rates,
    destination,
    origin,
    containerType,
    quantity,
    directOnly,
    sortOption,
    selectedCarrier,
    hasSearched,
    exchangeRate,
    eqType,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRates.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedRates = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRates.slice(start, start + PAGE_SIZE);
  }, [filteredRates, safePage]);

  const minPrice = useMemo(() => {
    if (filteredRates.length === 0) return 0;
    return Math.min(...filteredRates.map((r) => r.ofUsd));
  }, [filteredRates]);

  const minDays = useMemo(() => {
    const valid = filteredRates.filter((r) => r.days < 99);
    return valid.length > 0 ? Math.min(...valid.map((r) => r.days)) : 0;
  }, [filteredRates]);

  // ============================================================================
  // 6. Memoized Action Handlers (กัน Child Re-render ซ้ำ)
  // ============================================================================
  const handleOpenRemarks = useCallback(() => setIsRemarksOpen(true), []);
  const handleCloseRemarks = useCallback(() => setIsRemarksOpen(false), []);
  const handleOpenPdf = useCallback(() => setIsPdfModalOpen(true), []);
  const handleClosePdf = useCallback(() => setIsPdfModalOpen(false), []);

  const handleOriginChange = useCallback((val: string) => {
    setOrigin(val);
    setCurrentPage(1);
  }, []);

  const handleDestinationChange = useCallback((val: string) => {
    setDestination(val);
    setCurrentPage(1);
  }, []);

  const handleCarrierChange = useCallback((val: string) => {
    setSelectedCarrier(val);
    setCurrentPage(1);
  }, []);

  const handleEqTypeChange = useCallback((val: 'Dry' | 'Reefer' | 'Special') => {
    setEqType(val);
    setCurrentPage(1);
  }, []);

  const handleSearch = useCallback(() => {
    if (destination.trim() || selectedCarrier !== 'ALL') {
      setHasSearched(true);
      setCurrentPage(1);
    }
  }, [destination, selectedCarrier]);

  const handleReset = useCallback(() => {
    setOrigin('LCH');
    setDestination('');
    setContainerType('40hc');
    setQuantity(1);
    setDirectOnly(false);
    setSelectedCarrier('ALL');
    setHasSearched(false);
    setCurrentPage(1);
  }, []);

  const handleSelectContainer = useCallback((type: string, qty: number) => {
    setContainerType(type);
    setQuantity(qty);
  }, []);

  const handleAdjustQty = useCallback((delta: number) => {
    setQuantity((prev) => Math.max(1, prev + delta));
  }, []);

  const handlePageChange = useCallback((page: number) => {
    setCurrentPage(page);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleCopyTable = useCallback(async () => {
    const { generateTariffTsv } = await import('../lib/exportTable');
    const tsv = generateTariffTsv({
      rates: filteredRates,
      origin,
      knowledgeBase,
    });
    await navigator.clipboard.writeText(tsv);
    setCopiedTable(true);
    setTimeout(() => setCopiedTable(false), 3000);
    showToast('📋 คัดลอกข้อมูลตาราง 13 หัวข้อลง Clipboard แล้ว (วางลง Excel ได้ทันที!)');
  }, [filteredRates, origin, knowledgeBase, showToast]);

  const handleApplyPdfData = useCallback(
    async (
      carrier: string,
      newRoutes: FreightRate[],
      knowledge: CarrierKnowledge,
      remarksSummary: string,
      validityDates?: { validFrom: string; validTo: string }
    ) => {
      const prevRates = rates;
      const prevKnowledgeBase = knowledgeBase;
      const targetPodSet = new Set(newRoutes.map((r) => (r.pod || '').trim().toLowerCase()));

      setRates((prev) => {
        const remaining = prev.filter(
          (r) => !(r.carrier === carrier && targetPodSet.has((r.pod || '').trim().toLowerCase()))
        );
        return [...newRoutes, ...remaining];
      });

      setKnowledgeBase((prev) => ({
        ...prev,
        [carrier]: {
          ...prev[carrier],
          fullName: knowledge.fullName || carrier,
          freeTime: knowledge.freeTime || prev[carrier]?.freeTime || '14 Days Combined',
          weightLimit: knowledge.weightLimit || prev[carrier]?.weightLimit || 'ตามพิกัดตู้มาตรฐาน ISO',
          manifest: knowledge.manifest || prev[carrier]?.manifest || 'ตามระเบียบศุลกากรปลายทาง',
          specialRules: [
            ...(knowledge.specialRules || []),
            ...(remarksSummary ? [`สรุปเงื่อนไข: ${remarksSummary}`] : []),
            ...(prev[carrier]?.specialRules || []),
          ],
        },
      }));

      showToast(`⏳ กำลังบันทึกข้อมูล ${carrier} (${newRoutes.length} เส้นทาง) ลง Supabase Cloud...`);

      try {
        const TOKEN_KEY = 'export_admin_sync_token';
        let adminToken = sessionStorage.getItem(TOKEN_KEY) || '';
        if (!adminToken) {
          adminToken = (window.prompt('กรอก Admin Token เพื่อบันทึกเรตลง Cloud') || '').trim();
          if (!adminToken) {
            setRates(prevRates);
            setKnowledgeBase(prevKnowledgeBase);
            showToast(`⚠️ ยกเลิกการบันทึก ${carrier}: ไม่ได้กรอก Admin Token`);
            return;
          }
          sessionStorage.setItem(TOKEN_KEY, adminToken);
        }

        const res = await fetch('/api/sync-carrier-rates', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-admin-token': adminToken,
          },
          body: JSON.stringify({
            carrier,
            routes: newRoutes,
            knowledge,
            remarksSummary,
            validFrom: validityDates?.validFrom,
            validTo: validityDates?.validTo,
          }),
        });

        if (res.status === 401) sessionStorage.removeItem(TOKEN_KEY);
        const data = await res.json();
        if (res.ok && data.success) {
          showToast(`🎉 บันทึกลง Supabase Cloud สำเร็จ: ${carrier} (${data.count} เส้นทาง)`);
          // รวมการรีเฟรชเข้า debounced timer เดียวกับ Realtime เพื่อไม่ให้ยิงซ้ำ
          scheduleDebouncedRefresh();
        } else {
          setRates(prevRates);
          setKnowledgeBase(prevKnowledgeBase);
          showToast(`⚠️ บันทึกไม่สำเร็จ (ยกเลิกการแสดงผลของ ${carrier} แล้ว): ${data.error || 'โปรดตรวจสอบสิทธิ์'}`);
        }
      } catch (err) {
        console.error('Failed to sync rates:', err);
        setRates(prevRates);
        setKnowledgeBase(prevKnowledgeBase);
        showToast(`⚠️ เชื่อมต่อ Cloud ไม่ได้ ยังไม่ได้บันทึก ${carrier} (ยกเลิกการแสดงผลแล้ว) กรุณาลองใหม่`);
      }
    },
    [rates, knowledgeBase, showToast, scheduleDebouncedRefresh]
  );

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex flex-col font-sans">
      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed top-20 right-6 z-50 bg-white border border-emerald-500 shadow-2xl rounded-2xl p-4 flex items-center gap-3 motion-safe:animate-bounce"
        >
          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
            🔔
          </div>
          <p className="text-xs font-bold text-slate-900">{toastMessage}</p>
        </div>
      )}

      {/* Header */}
      <Header
        onOpenRemarks={handleOpenRemarks}
        onOpenPdfUploader={handleOpenPdf}
        isCloudLive={isCloudLive}
        isLoadingRates={isLoadingRates}
      />

      {/* Main Workspace */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex-1 w-full space-y-8">
        {/* Search Section */}
        <SearchSection
          origin={origin}
          setOrigin={handleOriginChange}
          destination={destination}
          setDestination={handleDestinationChange}
          selectedCarrier={selectedCarrier}
          setSelectedCarrier={handleCarrierChange}
          carriersList={carriersList}
          eqType={eqType}
          setEqType={handleEqTypeChange}
          onSearch={handleSearch}
          onReset={handleReset}
          allPorts={allPorts}
        />

        {/* Container Size Selector */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-md p-6">
          <div className="flex items-center justify-between mb-4">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              เลือกขนาดตู้คอนเทนเนอร์ (Container Size & Volume):
            </label>
            <button
              type="button"
              onClick={handleReset}
              className="text-xs font-semibold text-slate-500 hover:text-red-600 transition-colors cursor-pointer flex items-center gap-1"
            >
              ↺ ล้างค่าค้นหา
            </button>
          </div>
          <ContainerSelector
            activeType={containerType}
            quantity={quantity}
            onSelect={handleSelectContainer}
            onAdjustQty={handleAdjustQty}
          />
        </div>

        {/* Dynamic Display: Loading Skeleton / Error / Empty Prompt / Results */}
        {isLoadingRates ? (
          <RateCardsSkeleton count={4} />
        ) : loadError && rates.length === 0 ? (
          <div className="bg-white rounded-2xl border border-red-200 p-10 text-center max-w-xl mx-auto space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center mx-auto text-red-600">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900">{loadError}</h3>
              <p className="text-xs text-slate-500 mt-1">โปรดตรวจสอบการเชื่อมต่ออินเทอร์เน็ตแล้วลองโหลดใหม่อีกครั้ง</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsLoadingRates(true);
                void fetchLiveRates();
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>โหลดข้อมูลใหม่</span>
            </button>
          </div>
        ) : !hasSearched || (!destination.trim() && selectedCarrier === 'ALL') ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-10 sm:p-14 text-center max-w-2xl mx-auto shadow-2xs">
            <div className="w-14 h-14 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto mb-4 text-slate-700">
              <Search className="w-6 h-6" />
            </div>
            <h3 className="text-lg font-bold text-slate-900 mb-1.5">
              เลือกท่าเรือปลายทาง หรือเลือกสายเรือเพื่อดูข้อมูลและราคา
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed max-w-md mx-auto mb-6">
              ระบุท่าเรือปลายทาง (POD) หรือเลือกสายเรือที่ต้องการ จากนั้นกดปุ่ม <strong>&ldquo;ค้นหาราคา&rdquo;</strong> เพื่อแสดงข้อมูลค่าระวาง
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="text-[11px] text-slate-400 font-semibold mr-1">หรือคลิกทดสอบดูทันที:</span>
              {['Shanghai', 'Tokyo', 'Busan', 'Singapore', 'Jebel Ali'].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setDestination(p);
                    setHasSearched(true);
                    setCurrentPage(1);
                  }}
                  className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-semibold transition-colors cursor-pointer"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
        ) : filteredRates.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200/90 p-10 sm:p-14 text-center max-w-2xl mx-auto shadow-2xs space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center mx-auto text-amber-700">
              <AlertCircle className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 mb-1.5">
                ไม่พบข้อมูลเที่ยวเรือที่ให้บริการในเส้นทางนี้
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto leading-relaxed">
                ไม่มีสายเรือให้บริการจาก <strong>{origin === 'LCH' ? 'แหลมฉบัง (LCH)' : 'กรุงเทพฯ (BKK)'}</strong> ไปยัง <strong>&ldquo;{destination || 'พอร์ตปลายทาง'}&rdquo;</strong> ข้อมูลค่าระวางจึงไม่แสดงขึ้นมา
              </p>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs text-slate-600 max-w-md mx-auto text-left space-y-1.5">
              <div className="font-bold text-slate-800">💡 ข้อแนะนำ:</div>
              <div>• ตรวจสอบการสะกดชื่อท่าเรือปลายทาง (POD) หรือคลิกเลือกจากรายชื่อท่าเรือในกล่องค้นหา</div>
              <div>• หากเลือกท่าเรือกรุงเทพฯ (BKK) ลองสลับเป็น <strong>แหลมฉบัง (Laem Chabang)</strong> เพื่อดูเที่ยวเรือหลักของทุกสายเรือ</div>
            </div>
          </div>
        ) : (
          <>
            {/* Results Bar */}
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {origin === 'LCH' ? 'Laem Chabang (THLCH)' : origin === 'BKK' ? 'Bangkok (THBKK)' : 'Lat Krabang ICD (THLKB)'} ➔ {destination || 'ทุกท่าเรือปลายทาง'}
                    {selectedCarrier !== 'ALL' && (
                      <span className="ml-2 text-xs font-semibold px-2 py-0.5 bg-slate-100 text-slate-700 rounded border border-slate-200">
                        เฉพาะสายเรือ {selectedCarrier}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 font-medium tabular-nums">
                    พบทั้งหมด <strong>{filteredRates.length}</strong> เที่ยวเรือ/สายเรือที่ให้บริการในรอบนี้
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                {/* View Mode Toggle */}
                <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'cards' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="มุมมองการ์ด"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>การ์ด</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      viewMode === 'table' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="มุมมองตารางเปรียบเทียบ 13 หัวข้อ"
                  >
                    <Table className="w-3.5 h-3.5" />
                    <span>ตาราง 13 หัวข้อ</span>
                  </button>
                </div>

                {/* Copy Table to Clipboard */}
                <button
                  type="button"
                  onClick={handleCopyTable}
                  className="px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  title="คัดลอกตาราง 13 หัวข้อไปวางใน Excel หรือ Google Sheets"
                >
                  {copiedTable ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedTable ? 'คัดลอกแล้ว!' : 'คัดลอกลง Excel'}</span>
                </button>

                {/* Sort Option */}
                <div className="inline-flex bg-slate-100 p-1 rounded-lg border border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => {
                      setSortOption('price');
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      sortOption === 'price' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <DollarSign className="w-3.5 h-3.5" />
                    <span>ราคาต่ำสุด</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSortOption('transit');
                      setCurrentPage(1);
                    }}
                    className={`px-2.5 py-1.5 rounded-md font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                      sortOption === 'transit' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    <span>เร็วที่สุด</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDirectOnly((prev) => !prev);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border ${
                    directOnly ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <span>{directOnly ? '✓ เฉพาะเรือตรง (Direct)' : 'รวมเรือต่อ (T/S)'}</span>
                </button>
              </div>
            </div>

            {/* Content Display: Cards vs 13-Column Table View (Paginated) */}
            {viewMode === 'cards' ? (
              <div className="space-y-4">
                {paginatedRates.map((r, idx) => (
                  <RateCard
                    key={r.id || `${r.carrier}-${r.pol}-${r.pod}-${r.routingDetail}-${idx}`}
                    rate={r}
                    knowledge={knowledgeBase[r.carrier]}
                    containerType={containerType}
                    quantity={quantity}
                    origin={origin}
                    onSelectContainer={setContainerType}
                    isBestPrice={r.ofUsd === minPrice}
                    isFastest={r.days === minDays && r.days < 99}
                  />
                ))}
              </div>
            ) : (
              <TariffTable
                rates={paginatedRates}
                totalCount={filteredRates.length}
                origin={origin}
                knowledgeBase={knowledgeBase}
              />
            )}

            {/* Pagination Bar */}
            <Pagination
              currentPage={safePage}
              totalItems={filteredRates.length}
              pageSize={PAGE_SIZE}
              onPageChange={handlePageChange}
            />
          </>
        )}
      </main>

      {/* Lazy-mounted Modals: โหลดโค้ดเฉพาะเมื่อผู้ใช้เปิด */}
      {isRemarksOpen && (
        <RemarksModal
          isOpen={isRemarksOpen}
          onClose={handleCloseRemarks}
          knowledgeBase={knowledgeBase}
        />
      )}

      {isPdfModalOpen && (
        <PdfUploaderModal
          isOpen={isPdfModalOpen}
          onClose={handleClosePdf}
          onApplyData={handleApplyPdfData}
          carriers={carriersList}
        />
      )}
    </div>
  );
}
