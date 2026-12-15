'use client';

import React from 'react';
import { FreightRate, CarrierKnowledge } from '../types';
import { TARIFF_TABLE_HEADERS, formatTariffRow } from '../lib/exportTable';

interface TariffTableProps {
  rates: FreightRate[];
  totalCount?: number;
  origin: string;
  knowledgeBase: Record<string, CarrierKnowledge>;
}

const HEADER_CLASSES: Record<string, string> = {
  CURRENCY: 'py-3 px-3 text-center',
  "RATE 20'GP": 'py-3 px-3 text-right',
  "RATE 40'HQ": 'py-3 px-3 text-right',
  "LKB ADD ON PER 20'/40'": 'py-3 px-3 text-center',
  'T/S': 'py-3 px-3 text-center',
  'T/T': 'py-3 px-3 text-center',
  'LOCAL CHARGE (THB)': 'py-3 px-3 text-emerald-300',
  REMARKS: 'py-3 px-4 min-w-[200px]',
};

export const TariffTable: React.FC<TariffTableProps> = React.memo(({
  rates,
  totalCount,
  origin,
  knowledgeBase,
}) => {
  const count = totalCount ?? rates.length;

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-2xs overflow-hidden">
      {/* Header bar */}
      <div className="p-4 bg-slate-50 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="text-xs">
          <span className="font-bold text-slate-900 text-sm">
            ตารางเปรียบเทียบอัตราค่าระวาง 13 หัวข้อมาตรฐาน
          </span>
          <p className="text-slate-500 mt-0.5">
            เรียงข้อมูลตามมาตรฐาน Tariff Sheet (กดปุ่ม &ldquo;คัดลอกลง Excel&rdquo; ด้านบนเพื่อคัดลอกข้อมูลได้ทันที)
          </p>
        </div>
        <span className="text-xs font-semibold px-2 py-0.5 bg-blue-50 text-blue-800 border border-blue-200 rounded self-start sm:self-auto tabular-nums">
          {count} รายการ
        </span>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left border-collapse">
          <thead>
            <tr className="bg-slate-900 text-white font-bold uppercase tracking-wider text-[11px] whitespace-nowrap">
              {TARIFF_TABLE_HEADERS.map((header) => (
                <th key={header} className={HEADER_CLASSES[header] || 'py-3 px-3'}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium text-slate-800">
            {rates.map((r, i) => {
              const row = formatTariffRow(r, origin, knowledgeBase);
              const rowKey = r.id || `${r.carrier}-${r.pol}-${r.pod}-${r.routingDetail}-${i}`;

              return (
                <tr key={rowKey} className="hover:bg-blue-50/50 transition-colors">
                  <td className="py-2.5 px-3 font-semibold text-slate-900 whitespace-nowrap">
                    {row.pol}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-slate-900 whitespace-nowrap">
                    {row.pod}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    {row.country}
                  </td>
                  <td className="py-2.5 px-3 font-bold text-blue-900 whitespace-nowrap">
                    {row.carrier}
                  </td>
                  <td className="py-2.5 px-3 text-center">
                    <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded">
                      USD
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    ${row.rate20.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold tabular-nums text-slate-900 whitespace-nowrap">
                    ${row.rate40.toLocaleString()}
                  </td>
                  <td className="py-2.5 px-3 text-center text-amber-900 font-semibold whitespace-nowrap text-[11px]">
                    {row.lkbText}
                  </td>
                  <td className="py-2.5 px-3 text-center whitespace-nowrap">
                    <span
                      className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                        row.isDirect
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-amber-50 text-amber-800 border border-amber-200'
                      }`}
                    >
                      {row.routingLabel}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-center font-semibold text-slate-800 whitespace-nowrap">
                    {row.tt}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-700">
                    {row.freeTime}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-slate-700 font-semibold">
                    {row.validity}
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-[11px] text-slate-700">
                    {row.localChargesSummary}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 text-[11px]">
                    {row.remarks}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});
TariffTable.displayName = 'TariffTable';
