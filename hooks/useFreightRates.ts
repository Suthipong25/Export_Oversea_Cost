'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { fetchActiveFreightRates } from '../lib/freightRates';
import { FreightRate } from '../types';

const REALTIME_DEBOUNCE_MS = 700;

interface UseFreightRatesOptions {
  initialRates: FreightRate[];
  initialCloudLive: boolean;
  initialError: string | null;
  onRealtimeToast?: (msg: string) => void;
}

export function useFreightRates({
  initialRates,
  initialCloudLive,
  initialError,
  onRealtimeToast,
}: UseFreightRatesOptions) {
  const [rates, setRates] = useState<FreightRate[]>(initialRates);
  const [isLoadingRates, setIsLoadingRates] = useState(!initialCloudLive && initialRates.length === 0 && !initialError);
  const [isCloudLive, setIsCloudLive] = useState(initialCloudLive);
  const [loadError, setLoadError] = useState<string | null>(initialError);

  const inFlightRef = useRef(false);
  const pendingRefetchRef = useRef(false);
  const mountedRef = useRef(true);
  const realtimeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastCallbackRef = useRef(onRealtimeToast);
  useEffect(() => {
    toastCallbackRef.current = onRealtimeToast;
  }, [onRealtimeToast]);

  const fetchLiveRates = useCallback(async (queueIfBusy = true) => {
    if (inFlightRef.current) {
      if (queueIfBusy) pendingRefetchRef.current = true;
      return;
    }

    inFlightRef.current = true;
    try {
      do {
        pendingRefetchRef.current = false;
        const { rates: mapped, error } = await fetchActiveFreightRates();
        if (!mountedRef.current) return;

        if (error) {
          setLoadError(error);
        } else {
          setRates(mapped);
          setIsCloudLive(true);
          setLoadError(null);
        }
      } while (pendingRefetchRef.current && mountedRef.current);
    } finally {
      inFlightRef.current = false;
      if (mountedRef.current) setIsLoadingRates(false);
    }
  }, []);

  const scheduleDebouncedRefresh = useCallback(
    (toastText?: string) => {
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      realtimeTimerRef.current = setTimeout(() => {
        realtimeTimerRef.current = null;
        if (toastText) toastCallbackRef.current?.(toastText);
        void fetchLiveRates(true);
      }, REALTIME_DEBOUNCE_MS);
    },
    [fetchLiveRates]
  );

  const retryFetch = useCallback(() => {
    setIsLoadingRates(true);
    void fetchLiveRates(false);
  }, [fetchLiveRates]);

  useEffect(() => {
    mountedRef.current = true;

    // โหลดจากฝั่ง client เฉพาะกรณีที่ Server Component ยังไม่ได้ส่งข้อมูลสดมา (กันยิงซ้ำตอน mount / Strict Mode)
    if (!initialCloudLive) {
      void fetchLiveRates(false);
    }

    const channel = supabase
      .channel('freight-rates-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'freight_rates' },
        () => {
          scheduleDebouncedRefresh('🔔 มีการอัปเดตราคาใหม่จาก Supabase Cloud แบบ Real-time!');
        }
      )
      .subscribe();

    return () => {
      mountedRef.current = false;
      if (realtimeTimerRef.current) clearTimeout(realtimeTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [initialCloudLive, fetchLiveRates, scheduleDebouncedRefresh]);

  return {
    rates,
    setRates,
    isLoadingRates,
    isCloudLive,
    loadError,
    retryFetch,
    scheduleDebouncedRefresh,
  };
}
