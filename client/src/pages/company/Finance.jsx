import { useState } from 'react';
import { api } from '../../api.js';
import { PageTitle } from '../../components/Layout.jsx';
import { Empty, ErrorBox, Icon, Loading, StatTile, useLoad } from '../../components/ui.jsx';
import { fmtDate, money } from '../../labels.js';

const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const monthName = (p) => `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
const dayLabel = (d) => fmtDate(`${d}T12:00:00`);

// Payout state of one payment (SR-25.4/25.5): held by the platform, due this month, in a settlement, or paid.
function payoutBadge(p, settlements) {
  if (p.status === 'held') return <span className="badge status amber">بينضاف عند الاستلام</span>;
  if (!p.transferAmount) return <span className="badge">ما في مستحقات</span>;
  if (p.payoutStatus === 'paid') return <span className="badge status green">انحوّل</span>;
  const s = settlements.find((x) => x._id === p.settlement);
  return <span className="badge status blue">{s ? `بتسوية ${monthName(s.period)}` : 'مستحق هالشهر'}</span>;
}

export default function Finance() {
  const { data, loading, error } = useLoad(() => api('/company/finance'));
  const [view, setView] = useState('monthly');
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  const { payments, totals, daily, monthly, settlements, payouts, iban } = data;
  const rows = view === 'daily' ? daily : monthly;
  return (
    <>
      <PageTitle kicker="المالية" title="التقارير المالية" sub="عمولة المنصة 10% بتنخصم من حصتك. صافي كل حجز بينضاف لمستحقاتك عند الاستلام (أو عند إلغاء متأخر أو عدم استلام)، وبيتحوّل لحسابك بتسوية شهرية." />
      <div className="grid stats" style={{ marginBottom: 20 }}>
        <StatTile icon="card" label="إجمالي الإيرادات" value={money(totals.gross)} />
        <StatTile icon="chart" label="عمولة المنصة" value={money(totals.fee)} tone="warn" />
        <StatTile icon="check" label="صافي الربح" value={money(totals.net)} tone="good" />
        <StatTile icon="car" label="متوسط الربح لكل حجز" value={money(totals.avg)} />
      </div>

      <section className="panel" aria-labelledby="payout-title" style={{ marginBottom: 20 }}>
        <h2 id="payout-title" className="panel-title"><span className="ic-tile sm"><Icon name="card" size={16} /></span>المستحقات والتسويات</h2>
        <div className="grid stats">
          <StatTile icon="clock" label="مستحقات هالشهر" value={money(payouts.accruing)} sub="بتدخل تسوية أول الشهر الجاي" />
          <StatTile icon="inbox" label="بانتظار التحويل" value={money(payouts.awaiting)} tone={payouts.awaiting ? 'warn' : ''} sub="تسويات جاهزة، الإدارة بتحوّلها" />
          <StatTile icon="check" label="انحوّل لحسابك" value={money(payouts.paid)} tone="good" />
        </div>
        <span className="muted small">{iban ? <>التحويلات بتروح على <span className="ltr">{iban}</span>.</> : 'ما عندك IBAN معتمد. ضيفه من إعدادات الشركة عشان توصلك التحويلات.'}</span>
        {settlements.length > 0 && (
          <div className="table-wrap">
            <table className="table stack">
              <thead><tr><th>الفترة</th><th>عدد الحجوزات</th><th>العمولة</th><th>المبلغ</th><th>الحالة</th><th>رقم المرجع</th></tr></thead>
              <tbody>
                {settlements.map((s) => (
                  <tr key={s._id}>
                    <td data-label="الفترة"><b>{monthName(s.period)}</b></td>
                    <td data-label="عدد الحجوزات">{s.count}</td>
                    <td data-label="العمولة" className="nowrap">−{money(s.commission)}</td>
                    <td data-label="المبلغ"><b>{money(s.amount)}</b></td>
                    <td data-label="الحالة">{s.status === 'paid' ? <span className="badge status green">انحوّلت {fmtDate(s.paidAt)}</span> : <span className="badge status amber">بانتظار التحويل</span>}</td>
                    <td data-label="رقم المرجع" className="ltr small">{s.reference || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="period-title" style={{ marginBottom: 20 }}>
        <div className="panel-head">
          <h2 id="period-title" className="panel-title"><span className="ic-tile sm"><Icon name="calendar" size={16} /></span>{view === 'daily' ? 'تفصيل يومي (آخر 30 يوم)' : 'تفصيل شهري (آخر 12 شهر)'}</h2>
          <div className="segmented inline" role="group" aria-label="التفصيل">
            <button type="button" aria-pressed={view === 'daily'} onClick={() => setView('daily')}>يومي</button>
            <button type="button" aria-pressed={view === 'monthly'} onClick={() => setView('monthly')}>شهري</button>
          </div>
        </div>
        {rows.length === 0 ? <span className="muted">ما في أرباح بهالفترة.</span> : (
          <div className="table-wrap">
            <table className="table stack">
              <thead><tr><th>{view === 'daily' ? 'اليوم' : 'الشهر'}</th><th>الحجوزات</th><th>الإيرادات</th><th>العمولة</th><th>الصافي</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r._id}>
                    <td data-label={view === 'daily' ? 'اليوم' : 'الشهر'}><b>{view === 'daily' ? dayLabel(r._id) : monthName(r._id)}</b></td>
                    <td data-label="الحجوزات">{r.n}</td>
                    <td data-label="الإيرادات">{money(r.gross)}</td>
                    <td data-label="العمولة" className="nowrap">−{money(r.fee)}</td>
                    <td data-label="الصافي"><b>{money(r.net)}</b></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <h2 style={{ fontSize: 18, color: 'var(--navy)', marginBottom: 12 }}>لكل حجز</h2>
      {payments.length === 0 ? <Empty icon="chart" title="لسا ما في حجوزات" text="بعد أول استلام بتظهر الأرباح هون." /> : (
        <div className="table-wrap">
          <table className="table stack">
            <thead><tr><th>رقم الحجز</th><th>السيارة</th><th>المبلغ</th><th>العمولة</th><th>الصافي</th><th>المستحقات</th></tr></thead>
            <tbody>
              {payments.map((p) => (
                <tr key={p._id}>
                  <td data-label="رقم الحجز" className="ltr">{p.rental?.code}</td>
                  <td data-label="السيارة"><b>{p.rental?.car?.brand} {p.rental?.car?.model}</b></td>
                  <td data-label="المبلغ">{money(p.amount - p.refundAmount)}</td>
                  <td data-label="العمولة" className="nowrap">{p.status === 'held' ? '—' : `−${money(p.commission)}`}</td>
                  <td data-label="الصافي"><b>{p.status === 'held' ? '—' : money(p.transferAmount)}</b></td>
                  <td data-label="المستحقات" className="small">{payoutBadge(p, settlements)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
