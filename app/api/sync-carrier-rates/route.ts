import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'crypto';
import { getSupabaseAdmin } from '../../../lib/pdfStorage';

// เทียบ token แบบ constant-time (hash ก่อนเพื่อให้ความยาวเท่ากันเสมอ)
function tokenMatches(input: string, secret: string): boolean {
  const a = createHash('sha256').update(input).digest();
  const b = createHash('sha256').update(secret).digest();
  return timingSafeEqual(a, b);
}

export interface RouteSyncInput {
  pol?: string;
  pod?: string;
  region?: string;
  rate20?: number | string;
  rate40?: number | string;
  rate40hq?: number | string;
  routing?: string;
  routingDetail?: string;
  tt?: string;
  schedule?: string;
  notes?: string;
  validFrom?: string;
  validTo?: string;
  carrier?: string;
}

const BATCH_SIZE = 100;

/** รอบราคา: วันที่มีผล 1-15 = 1H, 16 เป็นต้นไป = 2H (ตามวันที่ของ valid_from) */
function periodCycleFor(validFrom: string): '1H' | '2H' {
  const day = Number(validFrom.slice(8, 10));
  return day >= 16 ? '2H' : '1H';
}

/** แบ่งรายการเป็นชุดละ BATCH_SIZE สำหรับ insert/update/delete ผ่าน Supabase */
function chunk<T>(items: T[]): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH_SIZE) {
    batches.push(items.slice(i, i + BATCH_SIZE));
  }
  return batches;
}

/**
 * API Endpoint: POST /api/sync-carrier-rates
 * หน้าที่: บันทึกและอัปเดตเรทค่าระวางเรือลง Supabase Cloud PostgreSQL (Single Source of Truth)
 */
export async function POST(req: NextRequest) {
  try {
    // ขั้นที่ 1: ตรวจสอบสิทธิ์การเข้าถึง (Authentication Guard)
    // ไม่มีค่า fallback: ถ้าไม่ได้ตั้ง ADMIN_SYNC_SECRET จะปฏิเสธทุกคำขอเขียน (fail-closed)
    const adminSecret = (process.env.ADMIN_SYNC_SECRET || '').trim();
    if (!adminSecret) {
      return NextResponse.json(
        { error: 'ยังไม่ได้ตั้งค่า ADMIN_SYNC_SECRET บนเซิร์ฟเวอร์ จึงยังบันทึกข้อมูลไม่ได้' },
        { status: 503 }
      );
    }
    const clientToken = (
      req.headers.get('x-admin-token') || req.headers.get('authorization')?.replace('Bearer ', '') || ''
    ).trim();

    if (!clientToken || !tokenMatches(clientToken, adminSecret)) {
      return NextResponse.json(
        { error: 'Unauthorized: ไม่ได้รับอนุญาตให้แก้ไขฐานข้อมูล โปรดระบุ Admin Token' },
        { status: 401 }
      );
    }

    const body = await req.json();
    const { carrier, routes, knowledge, remarksSummary, validFrom, validTo } = body;

    if (!carrier || !Array.isArray(routes) || routes.length === 0) {
      return NextResponse.json(
        { error: 'ข้อมูลไม่ครบถ้วน: ต้องระบุ carrier และ routes อย่างน้อย 1 รายการ' },
        { status: 400 }
      );
    }

    const typedRoutes = routes as RouteSyncInput[];

    const supabase = getSupabaseAdmin();

    // ขั้นที่ 2: ค้นหาหรือลงทะเบียนสายเรือ (carriers)
    const { data: carriers, error: cFetchErr } = await supabase
      .from('carriers')
      .select('id, code')
      .eq('code', carrier);

    if (cFetchErr) {
      console.error('Error fetching carrier:', cFetchErr);
    }

    let carrierId = carriers?.[0]?.id;

    if (!carrierId) {
      const { data: newCarrier, error: cErr } = await supabase
        .from('carriers')
        .insert([{
          code: carrier,
          name: knowledge?.fullName || carrier,
          is_active: true
        }])
        .select('id')
        .single();

      if (cErr) {
        console.error('Error creating carrier:', cErr);
        return NextResponse.json({ error: `ไม่สามารถสร้างสายเรือ ${carrier}: ${cErr.message}` }, { status: 500 });
      }
      carrierId = newCarrier.id;
    }

    // ขั้นที่ 3: ตรวจสอบท่าเรือปลายทาง (ports)
    const uniquePods = Array.from(new Set(typedRoutes.map((r) => (r.pod || '').trim()))).filter(Boolean);
    const { data: existingPorts } = await supabase
      .from('ports')
      .select('id, port_name')
      .in('port_name', uniquePods);

    const portMap = new Map<string, string>();
    (existingPorts || []).forEach(p => portMap.set(p.port_name.toLowerCase(), p.id));

    const missingPods = uniquePods.filter(pod => !portMap.has(pod.toLowerCase()));
    if (missingPods.length > 0) {
      const newPortsPayload = missingPods.map(pod => {
        const sample = typedRoutes.find((x) => (x.pod || '').trim().toLowerCase() === pod.toLowerCase());
        return {
          port_name: pod,
          country: sample?.region || 'International',
          region: sample?.region || 'International',
          is_popular: ['Shanghai', 'Tokyo', 'Busan', 'Singapore', 'Hochiminh'].includes(pod)
        };
      });

      const { data: insertedPorts, error: pErr } = await supabase
        .from('ports')
        .insert(newPortsPayload)
        .select('id, port_name');

      if (pErr) {
        console.warn('Warning inserting new ports:', pErr);
      } else if (insertedPorts) {
        insertedPorts.forEach(p => portMap.set(p.port_name.toLowerCase(), p.id));
      }
    }

    // ขั้นที่ 4: จดรหัสเรทที่ยัง active ของท่าเรือในชุดนี้ไว้ก่อน
    // จะถูกปิดหลัง Insert เรทใหม่สำเร็จเท่านั้น (เฉพาะ active เพื่อไม่ให้ประวัติเก่าถูกเปิดกลับตอน rollback)
    let oldRateIds: unknown[] = [];
    if (uniquePods.length > 0) {
      const { data: oldRows, error: oldErr } = await supabase
        .from('freight_rates')
        .select('id')
        .eq('carrier_id', carrierId)
        .eq('is_active', true)
        .in('pod', uniquePods);

      if (oldErr) {
        console.error('Error reading old rates for target ports:', oldErr);
        return NextResponse.json({ error: `ไม่สามารถอ่านเรทเดิม: ${oldErr.message}` }, { status: 500 });
      }
      oldRateIds = (oldRows || []).map((row) => row.id);
    }

    // ขั้นที่ 5: คำนวณวันที่มีผล
    const now = new Date();
    const defaultValidFrom = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString().split('T')[0];
    const defaultValidTo = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0)).toISOString().split('T')[0];

    const effectiveValidFrom = validFrom || typedRoutes[0]?.validFrom || defaultValidFrom;
    const effectiveValidTo = validTo || typedRoutes[0]?.validTo || defaultValidTo;

    // ขั้นที่ 6: เตรียม Payload และแบ่ง Insert ทีละ 100 แถว
    const ratesPayload = typedRoutes.map((r) => {
      const rate20gp = Number(r.rate20) || 0;
      const rate40gp = Number(r.rate40) || 0;
      const rate40hq = Number(r.rate40hq || r.rate40) || 0;
      const podStr = (r.pod || '').trim();
      const isReefer =
        podStr.toLowerCase().includes('reefer') ||
        String(r.routingDetail || '').toLowerCase().includes('reefer');
      const vf = r.validFrom || effectiveValidFrom;

      return {
        carrier_id: carrierId,
        port_id: portMap.get(podStr.toLowerCase()) || null,
        pol: r.pol || 'LCH / BKK',
        pod: podStr,
        rate_20gp: rate20gp,
        rate_40gp: rate40gp,
        rate_40hq: rate40hq,
        rate_20rf: isReefer ? rate20gp : null,
        rate_40rh: isReefer ? rate40gp : null,
        currency: 'USD',
        service_name: r.routingDetail || '',
        routing_type: r.routing || 'DIRECT',
        transit_time: r.tt || '',
        frequency: r.schedule || '',
        valid_from: vf,
        valid_to: r.validTo || effectiveValidTo,
        period_cycle: periodCycleFor(vf),
        is_active: true,
        remarks: r.notes || remarksSummary || ''
      };
    });

    // ยกเลิกแถวใหม่ที่ Insert ไปแล้ว เพื่อให้สถานะกลับเป็นเหมือนเดิมเมื่อขั้นตอนหลังล้มเหลว
    const rollbackInserted = async (ids: unknown[]) => {
      for (const batch of chunk(ids)) {
        const { error } = await supabase.from('freight_rates').delete().in('id', batch);
        if (error) console.error('Rollback of inserted rates failed:', error);
      }
    };

    const newRateIds: unknown[] = [];
    for (const batch of chunk(ratesPayload)) {
      const { data: inserted, error: insErr } = await supabase
        .from('freight_rates')
        .insert(batch)
        .select('id');

      if (insErr) {
        console.error('Error inserting rates chunk:', insErr);
        await rollbackInserted(newRateIds);
        return NextResponse.json({ error: `เกิดข้อผิดพลาดในการบันทึกเรท: ${insErr.message}` }, { status: 500 });
      }
      (inserted || []).forEach((row) => newRateIds.push(row.id));
    }
    const totalInserted = newRateIds.length;

    // ปิดการใช้งานเรทเดิมหลัง Insert ครบแล้วเท่านั้น (เก็บไว้เป็นประวัติ ไม่ลบทิ้ง)
    // ถ้าปิดไม่สำเร็จ เปิดแถวเดิมที่ปิดไปแล้วกลับ และย้อนแถวใหม่ออก
    const deactivatedIds: unknown[] = [];
    const rollbackDeactivation = async () => {
      for (const batch of chunk(deactivatedIds)) {
        const { error } = await supabase.from('freight_rates').update({ is_active: true }).in('id', batch);
        if (error) console.error('Reactivation of old rates failed:', error);
      }
    };

    for (const batch of chunk(oldRateIds)) {
      const { error: deactErr } = await supabase
        .from('freight_rates')
        .update({ is_active: false })
        .in('id', batch);

      if (deactErr) {
        console.error('Error deactivating old rates:', deactErr);
        await rollbackDeactivation();
        await rollbackInserted(newRateIds);
        return NextResponse.json({ error: `ไม่สามารถปิดการใช้งานเรทเดิม: ${deactErr.message}` }, { status: 500 });
      }
      deactivatedIds.push(...batch);
    }

    return NextResponse.json({
      success: true,
      message: `บันทึกข้อมูล ${carrier} ลง Supabase Cloud สำเร็จ (${totalInserted} เส้นทาง)`,
      count: totalInserted,
      carrier,
      validFrom: effectiveValidFrom,
      validTo: effectiveValidTo
    });

  } catch (error: unknown) {
    console.error('Fatal sync error:', error);
    const msg = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
