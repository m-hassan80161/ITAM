import type { ReactNode } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLanguage } from "../../lib/locale";

export const PALETTE = ["#4f46e5", "#0891b2", "#16a34a", "#d97706", "#db2777", "#7c3aed", "#475569", "#ea580c"];
export const field = "h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm";
export const card = "rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5";

export function ChartCard({ title, note, children, empty }: { title: string; note?: string; children: ReactNode; empty: boolean }) {
  const { isEnglish } = useLanguage();
  return (
    <section className={`${card} break-inside-avoid`}>
      <h2 className="font-semibold text-slate-900">{title}</h2>
      {note && <p className="mt-1 text-xs text-slate-600">{note}</p>}
      <div className="mt-4" dir="ltr">
        {empty ? <p className="py-10 text-center text-sm text-slate-600" dir={isEnglish ? "ltr" : "rtl"}>{isEnglish ? "No data for the selected filters." : "لا توجد بيانات للمرشحات المحددة."}</p> : children}
      </div>
    </section>
  );
}

export function Donut({ data }: { data: Array<{ name: string; value: number; percent: number; color: string }> }) {
  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="h-52 w-52 shrink-0">
        <ResponsiveContainer>
          <PieChart>
            <Pie data={data} dataKey="value" nameKey="name" innerRadius="60%" outerRadius="90%" isAnimationActive={false}>
              {data.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
            </Pie>
            <Tooltip formatter={(value, name, item) => [`${value} (${(item.payload as { percent: number }).percent}%)`, name]} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <ul className="w-full space-y-2 text-sm" dir="auto">
        {data.map((entry) => (
          <li key={entry.name} className="flex items-center justify-between gap-3">
            <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: entry.color }} />{entry.name}</span>
            <b dir="ltr">{entry.value} · {entry.percent}%</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Bars({ data, horizontal, color = "#4f46e5" }: { data: Array<{ name: string; value: number }>; horizontal?: boolean; color?: string }) {
  const height = horizontal ? Math.max(200, data.length * 36) : 260;
  return (
    <div style={{ height }}>
      <ResponsiveContainer>
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ left: horizontal ? 24 : 0, right: 16 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          {horizontal ? <XAxis type="number" allowDecimals={false} /> : <XAxis dataKey="name" interval={0} tick={{ fontSize: 12 }} />}
          {horizontal ? <YAxis type="category" dataKey="name" width={110} tick={{ fontSize: 12 }} /> : <YAxis allowDecimals={false} />}
          <Tooltip />
          <Bar dataKey="value" fill={color} radius={4} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

