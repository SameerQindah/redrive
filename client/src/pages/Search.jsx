import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { CarCard, CarImage, Empty, ErrorBox, Icon, PageHead, SkeletonCards, Stars, useLoad } from '../components/ui.jsx';
import MapView from '../components/MapView.jsx';
import { BRANDS, CITIES, CITY_CENTERS, FUEL, HOURS, TRANSMISSION, money, isoDay } from '../labels.js';
import { groupByLocation } from '../mapPins.js';
import { usePolicies } from '../components/Policies.jsx';

const FILTER_KEYS = ['minPrice', 'maxPrice', 'transmission', 'fuel', 'brand', 'model', 'minYear', 'seats'];

// "2026-12-10" + "10:00" (Palestine time on the renter's device) -> ISO for the API; a date alone stays a date.
const moment = (day, time) => (day && time ? new Date(`${day}T${time}`).toISOString() : day);

// The device's current position, or an error that says what the user can do.
const findMe = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) { reject(new Error('المتصفح ما بيدعم تحديد الموقع.')); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
    (e) => reject(new Error(e.code === 1
      ? 'الموقع مسكّر للمتصفح. اسمح بالموقع من إعدادات المتصفح لهالصفحة، وبعدها اكبس "موقعي" مرة ثانية.'
      : 'ما قدرنا نحدّد موقعك هلأ. تأكد إنه الموقع مفعّل على جهازك، وجرّب مرة ثانية.')),
    { timeout: 10000, maximumAge: 60000, enableHighAccuracy: true },
  );
});

export default function Search() {
  const [params, setParams] = useSearchParams();
  const get = (k) => params.get(k) || '';
  const [view, setView] = useState(params.get('near') ? 'map' : 'list');
  const [pos, setPos] = useState(null); // where "near me" searches: the user's location, or Ramallah
  const [me, setMe] = useState(null); // the user's real location, when they allowed it
  const [area, setArea] = useState(null); // centre of the map search
  const [recenter, setRecenter] = useState(0);
  const [selected, setSelected] = useState(null); // key of the clicked pin
  const [showFilters, setShowFilters] = useState(false);
  const near = params.get('near') === '1';
  const mapMode = view === 'map';

  // Location permission (SR-09.1), asked for "near me" and for the map.
  useEffect(() => {
    if (!(near || mapMode) || pos) return;
    findMe().then((here) => { setMe(here); setPos(here); }, () => setPos(CITY_CENTERS.ramallah));
  }, [near, mapMode, pos]);

  // The "my location" button on the map: shows where the user is and searches there.
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState('');
  const locate = () => {
    setLocating(true); setLocateError('');
    findMe().then((here) => {
      setMe(here); setPos(here);
      setParams((old) => { const p = new URLSearchParams(old); p.set('near', '1'); p.delete('city'); return p; }, { replace: true });
    }, (err) => setLocateError(err.message)).finally(() => setLocating(false));
  };

  // The map searches around the chosen city, otherwise around the user (SR-09.2); moving the map moves it (SR-09.4).
  const cityKey = near ? '' : get('city');
  useEffect(() => {
    if (!mapMode) return;
    const next = CITY_CENTERS[cityKey] || pos;
    if (!next) return;
    setArea(next); setRecenter((r) => r + 1); setSelected(null);
  }, [mapMode, cityKey, pos]);

  const around = mapMode ? area : near ? pos : null;
  const query = useMemo(() => ({
    city: near || mapMode ? '' : get('city'), start: get('end') ? moment(get('start'), get('st')) : '', end: get('start') ? moment(get('end'), get('et')) : '',
    minPrice: get('minPrice'), maxPrice: get('maxPrice'),
    transmission: get('transmission'), fuel: get('fuel'), brand: get('brand'), model: get('model'), seats: get('seats'), minYear: get('minYear'), q: get('q'),
    sort: get('sort') || (around ? 'distance' : ''), ...(around || {}),
  }), [params, around, mapMode]); // eslint-disable-line react-hooks/exhaustive-deps
  // Near me and the map: only cars within the platform radius (20 km) of the point, with the same search and filters.
  const waiting = (mapMode || near) && !around;
  const { data, loading, error } = useLoad(() => (waiting ? new Promise(() => {}) : api(`/cars${mapMode || near ? '/nearby' : ''}${qs(query)}`)), [JSON.stringify(query), waiting]);
  const policies = usePolicies();
  // Car links carry the chosen dates and times, so the booking box starts filled.
  const carQuery = get('start') && get('end') ? `?${new URLSearchParams({ start: `${get('start')}T${get('st') || '10:00'}`, end: `${get('end')}T${get('et') || '10:00'}` })}` : '';

  const set = (k, v) => { const p = new URLSearchParams(params); if (v) p.set(k, v); else p.delete(k); setParams(p, { replace: true }); };
  const toggle = (k, v) => { const cur = get(k).split(',').filter(Boolean); set(k, (cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v]).join(',')); };
  const clearFilters = () => setParams(new URLSearchParams({
    ...(get('city') && { city: get('city') }), ...(near && { near: '1' }),
    ...['start', 'end', 'st', 'et'].reduce((o, k) => (get(k) ? { ...o, [k]: get(k) } : o), {}),
  }));
  // Every started 24 hours is a day, at least one.
  const days = get('start') && get('end') ? Math.max(1, Math.ceil((new Date(`${get('end')}T${get('et') || '10:00'}`) - new Date(`${get('start')}T${get('st') || '10:00'}`)) / 86400000)) : 0;
  const cars = data?.cars || [];
  const pin = selected && groupByLocation(cars).find((g) => g.key === selected);
  const active = FILTER_KEYS.filter((k) => get(k)).length;
  const title = mapMode ? 'السيارات على الخريطة' : near ? 'سيارات قريبة منك' : get('city') ? `سيارات متاحة في ${CITIES[get('city')]}` : 'كل السيارات المتاحة';

  return (
    <main>
      <div className="page-band search-band">
        <div className="container">
          <PageHead
            crumbs={[['/', 'الرئيسية'], [null, 'تصفّح السيارات']]}
            kicker="تصفّح السيارات"
            title={title}
            sub="سيارات من شركات مرخّصة وموثّقة. اختار المدينة والتواريخ، وفلتر حسب اللي بيناسبك."
          />
          <form className="search-card" onSubmit={(e) => e.preventDefault()} aria-label="المدينة والتواريخ">
            <div className="field grow">
              <label htmlFor="city"><Icon name="pin" size={18} color="var(--blue)" />وين؟</label>
              <select id="city" className="input" value={near ? 'near' : get('city')} onChange={(e) => {
                const p = new URLSearchParams(params);
                if (e.target.value === 'near') { p.set('near', '1'); p.delete('city'); setView('map'); } else { p.delete('near'); if (e.target.value) p.set('city', e.target.value); else p.delete('city'); }
                setParams(p, { replace: true });
              }}>
                <option value="">كل المدن</option>
                <option value="near">قريب مني (الخريطة)</option>
                {Object.entries(CITIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="s"><Icon name="calendar" size={18} color="var(--blue)" />الاستلام</label><input id="s" type="date" className="input" value={get('start')} min={isoDay(Date.now())} onChange={(e) => set('start', e.target.value)} /></div>
            <div className="field time"><label htmlFor="st"><Icon name="clock" size={18} color="var(--blue)" />ساعة الاستلام</label><select id="st" className="input" value={get('st')} onChange={(e) => set('st', e.target.value)}><option value="">أي ساعة</option>{HOURS.map((h) => <option key={h}>{h}</option>)}</select></div>
            <div className="field"><label htmlFor="e"><Icon name="calendar" size={18} color="var(--blue)" />التسليم</label><input id="e" type="date" className="input" value={get('end')} min={get('start')} onChange={(e) => set('end', e.target.value)} /></div>
            <div className="field time"><label htmlFor="et"><Icon name="clock" size={18} color="var(--blue)" />ساعة التسليم</label><select id="et" className="input" value={get('et')} onChange={(e) => set('et', e.target.value)}><option value="">أي ساعة</option>{HOURS.map((h) => <option key={h}>{h}</option>)}</select></div>
          </form>
        </div>
      </div>

      <div className="container page-body">
        <div className="split filters">
          <aside id="filters" className={`panel filters-panel stick${showFilters ? ' open' : ''}`} aria-label="الفلاتر">
            <div className="fp-head">
              <h2><Icon name="filter" size={18} />الفلاتر</h2>
              <button type="button" className="btn ghost sm" onClick={clearFilters} disabled={!active}>مسح الكل</button>
            </div>
            <div className="fp-sec">
              <b>السعر باليوم (₪)</b>
              <div className="price-pair">
                <input className="input" type="number" inputMode="numeric" min="0" placeholder="من" value={get('minPrice')} onChange={(e) => set('minPrice', e.target.value)} aria-label="أقل سعر باليوم" />
                <input className="input" type="number" inputMode="numeric" min="0" placeholder="لـ" value={get('maxPrice')} onChange={(e) => set('maxPrice', e.target.value)} aria-label="أعلى سعر باليوم" />
              </div>
            </div>
            <div className="fp-sec">
              <b>ناقل الحركة</b>
              <div className="chips">{Object.entries(TRANSMISSION).map(([k, v]) => <button type="button" key={k} className={`chip ${get('transmission').includes(k) ? 'on' : ''}`} aria-pressed={get('transmission').includes(k)} onClick={() => toggle('transmission', k)}>{v}</button>)}</div>
            </div>
            <div className="fp-sec">
              <b>نوع الوقود</b>
              <div className="chips">{Object.entries(FUEL).map(([k, v]) => <button type="button" key={k} className={`chip ${get('fuel').includes(k) ? 'on' : ''}`} aria-pressed={get('fuel').includes(k)} onClick={() => toggle('fuel', k)}>{v}</button>)}</div>
            </div>
            <div className="fp-sec">
              <label className="bold small" htmlFor="brand">الماركة</label>
              <select id="brand" className="input" value={get('brand')} onChange={(e) => set('brand', e.target.value)}><option value="">كل الماركات</option>{BRANDS.map((b) => <option key={b}>{b}</option>)}</select>
            </div>
            <div className="fp-sec">
              <label className="bold small" htmlFor="model">الموديل</label>
              <input id="model" className="input" placeholder="مثلاً Tucson" value={get('model')} onChange={(e) => set('model', e.target.value.trim())} />
            </div>
            <div className="fp-sec">
              <label className="bold small" htmlFor="year">سنة الصنع</label>
              <select id="year" className="input" value={get('minYear')} onChange={(e) => set('minYear', e.target.value)}><option value="">أي سنة</option><option value="2025">2025 وأحدث</option><option value="2023">2023 وأحدث</option><option value="2020">2020 وأحدث</option></select>
            </div>
            <div className="fp-sec">
              <b>عدد المقاعد</b>
              <div className="chips">{['4', '5', '7'].map((n) => <button type="button" key={n} className={`chip ${get('seats') === n ? 'on' : ''}`} aria-pressed={get('seats') === n} onClick={() => set('seats', get('seats') === n ? '' : n)}>{n}+</button>)}</div>
            </div>
          </aside>

          <section className="col" style={{ gap: 16 }} aria-label="النتائج">
            <div className="results-bar">
              <div className="row" style={{ gap: 10 }}>
                <button type="button" className="btn secondary sm filters-toggle" aria-expanded={showFilters} aria-controls="filters" onClick={() => setShowFilters(!showFilters)}>
                  <Icon name="filter" size={18} />الفلاتر{active > 0 && <span className="badge blue">{active}</span>}
                </button>
                <span className="count" aria-live="polite">{loading ? 'عم ندوّر…' : `${cars.length} سيارة${days ? ` · ${days} أيام` : ''}`}</span>
              </div>
              <div className="results-tools">
                <div className="input-wrap has-lead">
                  <span className="lead-ic"><Icon name="search" size={18} /></span>
                  <input className="input" type="search" placeholder="ابحث باسم السيارة" value={get('q')} onChange={(e) => set('q', e.target.value)} aria-label="ابحث باسم السيارة" />
                </div>
                <select className="input" value={get('sort')} onChange={(e) => set('sort', e.target.value)} aria-label="رتّب حسب">
                  <option value="">الأنسب</option><option value="price">الأقل سعراً</option><option value="rating">الأعلى تقييماً</option>{(near || mapMode) && <option value="distance">الأقرب</option>}
                </select>
                <div className="segmented inline" role="group" aria-label="طريقة العرض">
                  <button type="button" aria-pressed={view === 'list'} onClick={() => setView('list')}><Icon name="list" size={18} />قائمة</button>
                  <button type="button" aria-pressed={view === 'map'} onClick={() => setView('map')}><Icon name="map" size={18} />خريطة</button>
                </div>
              </div>
            </div>

            <ErrorBox error={error} />
            {mapMode && (
              <>
                <div className="map-top">
                  <span className="muted small">
                    بنعرض السيارات اللي ضمن {policies.nearbyKm || 20} كم من {CITY_CENTERS[cityKey] ? CITIES[cityKey] : me ? 'موقعك' : 'رام الله (ما وصلنا لموقعك)'}. حرّك الخريطة عشان تدوّر بمنطقة ثانية.
                  </span>
                  <button type="button" className="btn secondary sm" onClick={locate} disabled={locating}>
                    <Icon name="pin" size={16} />{locating ? 'عم ندوّر على موقعك…' : 'موقعي'}
                  </button>
                </div>
                {locateError && <span className="small" role="alert" style={{ color: 'var(--red)' }}>{locateError}</span>}
                <MapView
                  cars={cars} center={area} user={me} radiusKm={policies.nearbyKm || 20} recenterKey={recenter}
                  zoom={CITY_CENTERS[cityKey] ? 13 : 12}
                  selectedKey={pin?.key} onSelect={setSelected} onMove={setArea}
                >
                  {pin && (
                    <div className="map-preview" role="dialog" aria-label={pin.count > 1 ? `${pin.count} سيارات بنفس الموقع` : `${pin.cars[0].brand} ${pin.cars[0].model}`}>
                      <div className="row" style={{ justifyContent: 'space-between', gap: 8 }}>
                        <b className="small">{pin.count > 1 ? `${pin.count} سيارات بنفس الموقع` : pin.cars[0].pickupLocation?.address || ''}</b>
                        <button type="button" className="btn ghost sm" onClick={() => setSelected(null)} aria-label="سكّر"><Icon name="close" size={16} /></button>
                      </div>
                      <div className="map-cars">
                        {pin.cars.map((c) => (
                          <Link key={c._id} to={`/cars/${c._id}${carQuery}`} className="map-car">
                            <CarImage car={c} />
                            <span className="col" style={{ gap: 2, minWidth: 0 }}>
                              <b>{c.brand} {c.model} {c.year}</b>
                              <span className="small muted">{c.company?.name}</span>
                              <span className="small muted">{TRANSMISSION[c.transmission]} · <Stars value={c.ratingAvg} /></span>
                              <b className="small">{money(c.dailyPrice)}/يوم</b>
                            </span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </MapView>
              </>
            )}
            {loading ? <SkeletonCards count={6} /> : cars.length === 0 ? (
              <Empty
                title="ما في سيارات بتطابق بحثك"
                text="جرّب توسّع نطاق السعر، أو شيل فلتر من الفلاتر المفعّلة، أو اختار تواريخ أو ساعات ثانية ضمن دوام الفروع."
                action={active > 0 ? <button type="button" className="btn secondary" onClick={clearFilters}>مسح الفلاتر</button> : null}
              />
            ) : (
              <div className="grid cards">{cars.map((c) => <CarCard key={c._id} car={c} days={days} query={carQuery} />)}</div>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
