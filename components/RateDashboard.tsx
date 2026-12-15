'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import dynamic from 'next/dynamic';
import { FreightRate, CarrierKnowledge, CalculatedRate } from '../types';
import { useFreightRates } from '../hooks/useFreightRates';
import { filterAndCalculateRates } from '../lib/costCalculator';
import { generateTariffTsv } from '../lib/exportTable';
import { Header } from './Header';
import { SearchSection } from './SearchSection';
import { ContainerSelector } from './ContainerSelector';
import { RateCard } from './RateCard';
import { Pagination } from './Pagination';
import { RateCardsSkeleton } from './Skeletons';
import { Zap, DollarSign, Search, AlertCircle, Table, LayoutGrid, Copy, Check, RefreshCw } from 'lucide-react';

// Code splitting: โหลดเฉพาะเมื่อผู้ใช้สลับมุมมองหรือเปิด modal
const TariffTable = dynamic(() => import('./TariffTable').then((m) => m.TariffTable), {
  loading: () => <RateCardsSkeleton count={2} />,
});
const RemarksModal = dynamic(() => import('./RemarksModal').then((m) => m.RemarksModal));
const PdfUploaderModal = dynamic(() => import('./PdfUploaderModal').then((m) => m.PdfUploaderModal));

const PAGE_SIZE = 20;

const ORIGIN_DISPLAY: Record<string, { full: string; shortTh: string }> = {
  LCH: { full: 'Laem Chabang (THLCH)', shortTh: 'แหลมฉบัง (LCH)' },
  BKK: { full: 'Bangkok (THBKK)', shortTh: 'กรุงเทพฯ (BKK)' },
  LKB: { full: 'Lat Krabang ICD (THLKB)', shortTh: 'ลาดกระบัง ICD (LKB)' },
};

interface RateDashboardProps {
  initialRates: FreightRate[];
  initialCloudLive: boolean;
  initialError: string | null;
  initialKnowledgeBase: Record<string, CarrierKnowledge>;
}

export function RateDashboard({
  initialRates,
  initialCloudLive,
  initialError,
  initialKnowledgeBase,
}: RateDashboardProps) {
  const [knowledgeBase, setKnowledgeBase] = useState<Record<string, CarrierKnowledge>>(initialKnowledgeBase);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 5000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const {
    rates,
    setRates,
    isLoadingRates,
    isCloudLive,
    loadError,
    retryFetch,
    scheduleDebouncedRefresh,
  } = useFreightRates({
    initialRates,
    initialCloudLive,
    initialError,
    onRealtimeToast: showToast,
  });

  // Search, Filter, Pagination & Equipment States
  const [origin, setOrigin] = useState('LCH');
  const [destination, setDestination] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [selectedCarrier, setSelectedCarrier] = useState<string>('ALL');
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

  // Derived Lists & Filtered/Paginated Results
  const allPorts = useMemo(() => {
    const portSet = new Set<string>();
    rates.forEach((r) => {
      if (r.pod?.trim()) portSet.add(r.pod.trim());
    });
    return Array.from(portSet).sort((a, b) => a.localeCompare(b));
  }, [rates]);

  const carriersList = useMemo(
    () => Array.from(new Set(rates.map((r) => r.carrier))).sort(),
    [rates]
  );

  const filteredRates: CalculatedRate[] = useMemo(() => {
    if (!hasSearched) return [];
    return filterAndCalculateRates({
      rates,
      origin,
      destination,
      selectedCarrier,
      eqType,
      containerType,
      quantity,
      directOnly,
      sortOption,
    });
  }, [
    hasSearched,
    rates,
    origin,
    destination,
    selectedCarrier,
    eqType,
    containerType,
    quantity,
    directOnly,
    sortOption,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRates.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedRates = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredRates.slice(start, start + PAGE_SIZE);
  }, [filteredRates, safePage]);

  const minPrice = useMemo(
    () => (filteredRates.length === 0 ? 0 : Math.min(...filteredRates.map((r) => r.ofUsd))),
    [filteredRates]
  );

  const minDays = useMemo(() => {
    const valid = filteredRates.filter((r) => r.days < 99);
    return valid.length > 0 ? Math.min(...valid.map((r) => r.days)) : 0;
  }, [filteredRates]);

  // Stable handlers for React.memo children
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
    setHasSearched(true);
    setCurrentPage(1);
  }, []);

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

  const handleCopyTable = async () => {
    const tsv = generateTariffTsv({
      rates: filteredRates,
      origin,
      knowledgeBase,
    });
    await navigator.clipboard.writeText(tsv);
    setCopiedTable(true);
    setTimeout(() => setCopiedTable(false), 3000);
    showToast(`📋 คัดลอกข้อมูลตารางครบทั้ง ${filteredRates.length} รายการลง Clipboard แล้ว (วางลง Excel ได้ทันที!)`);
  };

  const handleApplyPdfData = async (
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
  };

  const originDisplay = ORIGIN_DISPLAY[origin] || ORIGIN_DISPLAY.LKB;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-800 flex flex-col font-sans">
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

      <Header
        onOpenRemarks={handleOpenRemarks}
        onOpenPdfUploader={handleOpenPdf}
        isCloudLive={isCloudLive}
        isLoadingRates={isLoadingRates}
      />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 flex-1 w-full space-y-8">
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
              onClick={retryFetch}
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
                ไม่มีสายเรือให้บริการจาก <strong>{originDisplay.shortTh}</strong> ไปยัง <strong>&ldquo;{destination || 'พอร์ตปลายทาง'}&rdquo;</strong> ข้อมูลค่าระวางจึงไม่แสดงขึ้นมา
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
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0"></span>
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    {originDisplay.full} ➔ {destination || 'ทุกท่าเรือปลายทาง'}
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

                <button
                  type="button"
                  onClick={handleCopyTable}
                  className="px-2.5 py-1.5 rounded-lg font-semibold flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-200 bg-white hover:bg-slate-50 text-slate-700"
                  title="คัดลอกตารางครบทุกหน้าไปวางใน Excel หรือ Google Sheets"
                >
                  {copiedTable ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedTable ? 'คัดลอกแล้ว!' : 'คัดลอกลง Excel'}</span>
                </button>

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

            <Pagination
              currentPage={safePage}
              totalItems={filteredRates.length}
              pageSize={PAGE_SIZE}
              onPageChange={handlePageChange}
            />
          </>
        )}
      </main>

      {isRemarksOpen && (
        <RemarksModal
          onClose={handleCloseRemarks}
          knowledgeBase={knowledgeBase}
        />
      )}

      {isPdfModalOpen && (
        <PdfUploaderModal
          onClose={handleClosePdf}
          onApplyData={handleApplyPdfData}
          carriers={carriersList}
        />
      )}
    </div>
  );
}
