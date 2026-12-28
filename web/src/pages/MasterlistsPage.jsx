import { store, useSyncState } from '@/sync/instance';
import { masterlistRows, masterlistCounts } from '@/sync/localData';
import { ChipGroup } from '../components/ChipGroup.jsx';
import { Button as UiButton } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Icon } from '@/lib/icons';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api.js';
import { Alert } from '../components/Alert.jsx';
import { SkeletonList, SkeletonNum } from '../components/Skeleton.jsx';
import { Button } from '../components/Button.jsx';
import { showToast } from '../components/Toast.jsx';
import { downloadCsv, slug } from '../lib/csv.js';
import { localISODate } from '../lib/utils.js';
import {
  ZONES, MASTERLIST_CATEGORIES, CATEGORY_THEME, RELATIONS_TO_HEAD, CIVIL_STATUSES, EDUCATION_LEVELS,
  FP_METHODS, DISABILITY_TYPES, AGE_RISK_GROUPS, AGE_GROUP_SHORT, RELIGIONS, FP_STATUSES,
  WATER_SOURCES, TOILET_FACILITIES,
} from '../constants.js';
import { Printer, Download, PenLine, Users as UsersIcon, Baby, HeartPulse, Accessibility, Home } from 'lucide-react';

/* The four programme lists from the API, plus every resident grouped by household. */
const ALL = 'ALL_RESIDENTS';
const TABS = [...MASTERLIST_CATEGORIES, { key: ALL, label: 'All residents', desc: 'Everyone, grouped by household' }];
const CATEGORY_ICON = { SENIOR_CITIZEN: UsersIcon, UNDER_FIVE: Baby, PREGNANT: HeartPulse, PWD: Accessibility, [ALL]: Home };
const SHORT_LABEL = { SENIOR_CITIZEN: 'Senior citizens', UNDER_FIVE: 'Under-five children', PREGNANT: 'Pregnant women', PWD: 'Persons with disability', [ALL]: 'All residents' };
const DOC_TITLE = {
  SENIOR_CITIZEN: 'Masterlist of Senior Citizens (60 years and older)',
  UNDER_FIVE: 'Masterlist of Under-Five Children (0 to 59 months)',
  PREGNANT: 'Masterlist of Pregnant Women',
  PWD: 'Masterlist of Persons with Disability',
  [ALL]: 'Masterlist of Residents by Household',
};
const CONDITION_NAME = { HPN: 'Hypertension', DM: 'Diabetes', TB: 'Tuberculosis' };

/* "1959-03-14" -> "14 Mar 1959" */
const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};
/* Expected date of delivery: last menstrual period + 280 days (Naegele's rule). */
const eddFrom = (lmp) => {
  if (!lmp) return '';
  const d = new Date(`${lmp}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + 280);
  return localISODate(d);
};
const ageText = (r) => (r.age_years > 0 ? `${r.age_years} yrs` : `${r.age_months ?? 0} mos`);
const conditionsText = (r) => (r.medical_conditions || []).map((c) => CONDITION_NAME[c.condition_code] || c.other_specify || 'Other').join(', ');
const label = (list, code) => list.find((x) => x.code === code)?.label || code || '';
const yesNo = (v) => (v ? 'Yes' : 'No');
const ETHNIC = { IP: 'Indigenous people', NON_IP: 'Non-IP' };
const PH_MEMBERSHIP = { MEMBER: 'Member', DEPENDENT: 'Dependent' };
const PH_CATEGORY = { DIRECT: 'Direct contributor', INDIRECT: 'Indirect contributor' };
const relationText = (r) => (r.relation_to_head === 'OTHER' && r.relation_other ? r.relation_other : label(RELATIONS_TO_HEAD, r.relation_to_head));
const religionText = (r) => (r.religion_code === 'OTH' && r.religion_other ? r.religion_other : label(RELIGIONS, r.religion_code));
const fpText = (r) => (r.uses_fp ? (r.fp_method_code === 'OTH' && r.fp_method_other ? r.fp_method_other : label(FP_METHODS, r.fp_method_code)) : '');
const philhealthText = (r) => [r.philhealth_id, PH_MEMBERSHIP[r.philhealth_membership], PH_CATEGORY[r.philhealth_category]].filter(Boolean).join(', ');
const toiletOf = (code) => TOILET_FACILITIES.find((t) => t.code === code);
/* Household details from GET /api/households/{id}. */
const hhFacts = (h) => (h ? [
  ['Address', h.address_line || 'Not stated'],
  ['Visited', fmtDate(h.date_of_visit)],
  ['Water', label(WATER_SOURCES, h.water_source_code) || 'Not stated'],
  ['Toilet', label(TOILET_FACILITIES, h.toilet_facility_code) || 'Not stated'],
  ['4Ps', h.is_4ps_household ? `Yes${h.fourps_household_id ? `, ${h.fourps_household_id}` : ''}` : 'No'],
  ['Reviewed by', h.reviewed_by_name || 'Pending'],
] : []);
const notesText = (r) => [r.is_pregnant && `Pregnant (LMP ${fmtDate(r.lmp_date)})`, r.is_pwd && `PWD${r.disability_type ? `: ${r.disability_type}` : ''}`, conditionsText(r), r.uses_fp && `FP: ${fpText(r)}`].filter(Boolean).join('; ');
const fullName = (r) => `${r.last_name}, ${r.first_name}${r.middle_name ? ` ${r.middle_name}` : ''}`;

const PROGRAMME_VAR = { SENIOR_CITIZEN: 'var(--senior)', UNDER_FIVE: 'var(--child)', PREGNANT: 'var(--maternal)', PWD: 'var(--pwd)', [ALL]: 'var(--blue)' };

const SORTS = {
  name: { label: 'Name (A to Z)', fn: (a, b) => fullName(a).localeCompare(fullName(b)) },
  purok: { label: 'Zone, then name', fn: (a, b) => (a.zone_name || '').localeCompare(b.zone_name || '', undefined, { numeric: true }) || fullName(a).localeCompare(fullName(b)) },
  age: { label: 'Age (oldest first)', fn: (a, b) => (b.age_years * 12 + (b.age_months || 0)) - (a.age_years * 12 + (a.age_months || 0)) },
};

export function MasterlistsPage() {
  const { user } = useAuth();
  const isBHW = user?.role === 'BHW';
  const assignedZones = user?.zone_ids || [];
  const assignedKey = assignedZones.join(',');
  const defaultArea = isBHW
    ? `Zone ${assignedZones.join(', ')}, Barangay Tinago`
    : 'All zones, Barangay Tinago';

  const [searchParams] = useSearchParams();
  const [category, setCategory] = useState(() => {
    const c = searchParams.get('category');
    return TABS.some((x) => x.key === c) ? c : 'SENIOR_CITIZEN';
  });
  const [zoneId, setZoneId] = useState('');
  const [roundId, setRoundId] = useState('');   // '' = as of today; a round counts ages as of its end date (BUILD_PLAN.md 8.8)
  const [rounds, setRounds] = useState([]);
  const [sortBy, setSortBy] = useState('purok');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [counts, setCounts] = useState({});
  const sync = useSyncState();

  /* Editable letterhead and sign-off (kept on screen only, never saved). */
  const [lhCountry, setLhCountry] = useState('Republic of the Philippines');
  const [lhCity, setLhCity] = useState('City of Naga');
  const [lhBarangay, setLhBarangay] = useState('Barangay Tinago');
  const [healthCenterName, setHealthCenterName] = useState('Barangay Tinago Health Center');
  const [coverageArea, setCoverageArea] = useState(defaultArea);
  const [reportDate, setReportDate] = useState(localISODate());
  const [preparedBy, setPreparedBy] = useState(user?.full_name || '');
  const [preparedByRole, setPreparedByRole] = useState(user?.role === 'BHW' ? 'Barangay Health Worker' : user?.role === 'ADMIN' ? 'Administrator' : '');
  const [certifiedBy, setCertifiedBy] = useState('Maria Santos, RM');
  const [certifiedByRole, setCertifiedByRole] = useState('Rural Health Midwife');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = isBHW ? await store.listRounds() : (await api('/api/rounds')).items;
        if (!cancelled) setRounds([...list].sort((a, b) => String(b.starts_on).localeCompare(String(a.starts_on))));
      } catch { if (!cancelled) setRounds([]); }
    })();
    return () => { cancelled = true; };
  }, [isBHW, sync.lastSyncAt]);
  const round = rounds.find((r) => String(r.id ?? r.uuid) === roundId);
  const roundAsOf = round ? [round.ends_on, localISODate()].sort()[0] : localISODate();

  const fetchMasterlist = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      if (isBHW) {
        // A BHW works from the phone's own copy, so lists build with no signal.
        const [hh, rs] = await Promise.all([store.listHouseholds(), store.listResidents()]);
        const rowsLocal = masterlistRows(category, rs, hh, { zoneId, asOf: roundAsOf }).filter((r) => !round || round.zone_ids.includes(Number(r.zone_id)));
        if (category === ALL) {
          const order = { HEAD: 1, SPOUSE: 2, SON: 3, DAUGHTER: 4 };
          rowsLocal.sort((a, b) => (a.zone_name || '').localeCompare(b.zone_name || '', undefined, { numeric: true })
            || a.household_no.localeCompare(b.household_no) || (order[a.relation_to_head] ?? 5) - (order[b.relation_to_head] ?? 5)
            || String(a.birth_date).localeCompare(String(b.birth_date)));
        }
        setData({ category, items: rowsLocal, households: Object.fromEntries(hh.map((h) => [h.uuid, h])), total: rowsLocal.length, generated_at: new Date().toISOString() });
        setCounts((prev) => ({ ...prev, [category]: rowsLocal.length }));
        return;
      }
      if (category === ALL) {
        /* Every resident in scope, a page of 100 households at a time, head first. */
        const items = [];
        for (let page = 1; page <= 500; page += 1) {
          const params = new URLSearchParams({ group_by: 'household', page: String(page), page_size: '100' });
          if (zoneId) params.set('zone_id', zoneId);
          const res = await api(`/api/residents?${params.toString()}`);
          items.push(...(res.items || []));
          if (!res.items?.length || page * 100 >= (res.total ?? 0)) break;
        }
        /* Household details (address, water, toilet, 4Ps) come from the household
           record, a few at a time so the API is not flooded. */
        const ids = [...new Set(items.map((r) => r.household_id))];
        const details = {};
        for (let i = 0; i < ids.length; i += 6) {
          const batch = await Promise.all(ids.slice(i, i + 6).map((id) => api(`/api/households/${id}`).catch(() => null)));
          batch.forEach((h, j) => { details[ids[i + j]] = h; });
        }
        setData({ category: ALL, items, households: details, total: items.length, generated_at: new Date().toISOString() });
        setCounts((prev) => ({ ...prev, [ALL]: items.length }));
      } else {
        const params = new URLSearchParams();
        params.set('category', category);
        if (zoneId) params.set('zone_id', zoneId);
        if (roundId) params.set('round_id', roundId);
        const res = await api(`/api/masterlists?${params.toString()}`);
        setData(res);
        setCounts((prev) => ({ ...prev, [category]: res.total ?? 0 }));
      }
    } catch (err) {
      setData(null);
      setError(err.message || 'The masterlist could not be generated.');
      showToast({ type: 'danger', message: 'The masterlist could not be generated.' });
    } finally { setLoading(false); }
  }, [category, zoneId, roundId, roundAsOf, isBHW, sync.pending, sync.lastSyncAt]);

  useEffect(() => { fetchMasterlist(); }, [fetchMasterlist]);

  /* Totals for every programme tab, refreshed when the zone changes. */
  useEffect(() => {
    let cancelled = false;
    if (isBHW) {
      Promise.all([store.listHouseholds(), store.listResidents()]).then(([hh, rs]) => {
        if (!cancelled) setCounts(masterlistCounts(rs.filter((r) => !round || round.zone_ids.includes(Number(hh.find((h) => h.uuid === r.household_uuid)?.zone_id))), hh, { zoneId, asOf: roundAsOf }));
      }).catch(() => {});
      return () => { cancelled = true; };
    }
    Promise.all(MASTERLIST_CATEGORIES.map(async (c) => {
      try {
        const params = new URLSearchParams({ category: c.key });
        if (zoneId) params.set('zone_id', zoneId);
        if (roundId) params.set('round_id', roundId);
        const res = await api(`/api/masterlists?${params.toString()}`);
        return [c.key, res.total ?? 0];
      } catch { return [c.key, undefined]; }
    }).concat((async () => {
      try {
        const params = new URLSearchParams({ page: '1', page_size: '1' });
        if (zoneId) params.set('zone_id', zoneId);
        const res = await api(`/api/residents?${params.toString()}`);
        return [ALL, res.total_residents ?? res.total ?? 0];
      } catch { return [ALL, undefined]; }
    })())).then((entries) => { if (!cancelled) setCounts(Object.fromEntries(entries)); });
    return () => { cancelled = true; };
  }, [zoneId, roundId, roundAsOf, isBHW, sync.pending, sync.lastSyncAt]);

  useEffect(() => {
    setCoverageArea(zoneId ? `${ZONES.find((z) => String(z.id) === String(zoneId))?.name || ''}, Barangay Tinago` : defaultArea);
  }, [zoneId, defaultArea]);

  const isAll = category === ALL;
  /* All residents keep the household order from the API; programme lists use the chosen order. */
  const rows = useMemo(
    () => (data?.category === ALL ? [...(data?.items || [])] : [...(data?.items || [])].sort(SORTS[sortBy].fn)),
    [data, sortBy],
  );
  const households = useMemo(() => {
    const out = [];
    for (const r of rows) {
      let hh = out[out.length - 1];
      if (!hh || hh.id !== r.household_id) { hh = { id: r.household_id, no: r.household_no, zone: r.zone_name, detail: data?.households?.[r.household_id], members: [] }; out.push(hh); }
      hh.members.push(r);
    }
    return out;
  }, [rows, data]);
  const female = rows.filter((r) => r.sex === 'F').length;
  const male = rows.length - female;
  const generatedAt = data?.generated_at ? new Date(data.generated_at) : new Date();
  const generatedText = generatedAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });

  const theme = CATEGORY_THEME[category] || '';
  const isPregnant = category === 'PREGNANT';
  const isPwd = category === 'PWD';
  const cols = isAll ? 12 : 10 + (isPregnant ? 2 : 0) + (isPwd ? 1 : 0);

  /* Same content as the printed sheet, for opening in a spreadsheet. */
  const handleDownload = () => {
    const zonePart = zoneId ? `zone-${zoneId}` : (isBHW ? 'my-zones' : 'all-zones');
    if (isAll) {
      const head = ['Household no.', 'Zone', 'Date of visit', 'Address', 'Barangay', 'City/Municipality', 'Water source', 'Toilet facility',
        'Sanitary toilet', '4Ps household', '4Ps ID', 'Reviewed by',
        'Last name', 'First name', 'Middle name', 'Relation to head', 'Sex', 'Birth date', 'Age (years)', 'Age (months)', 'Target group',
        'Civil status', 'Education', 'Religion', 'Ethnic group', 'Occupation', 'PhilHealth no.', 'PhilHealth membership', 'PhilHealth category',
        'Pregnant', 'LMP', 'EDD (estimated)', 'Family planning', 'FP method', 'FP status', 'Person with disability', 'Disability', 'Conditions'];
      const body = rows.map((r) => {
        const h = data?.households?.[r.household_id] || {};
        return [
          r.household_no, r.zone_name, h.date_of_visit, h.address_line, h.barangay, h.municipality_city,
          label(WATER_SOURCES, h.water_source_code), label(TOILET_FACILITIES, h.toilet_facility_code),
          h.toilet_facility_code ? yesNo(toiletOf(h.toilet_facility_code)?.sanitary) : '', yesNo(h.is_4ps_household), h.fourps_household_id, h.reviewed_by_name,
          r.last_name, r.first_name, r.middle_name, relationText(r), r.sex === 'M' ? 'Male' : 'Female', r.birth_date, r.age_years, r.age_months,
          AGE_RISK_GROUPS[r.age_risk_group] || r.age_risk_group, label(CIVIL_STATUSES, r.civil_status_code), label(EDUCATION_LEVELS, r.education_code),
          religionText(r), ETHNIC[r.ethnic_group] || '', r.occupation, r.philhealth_id, PH_MEMBERSHIP[r.philhealth_membership] || '', PH_CATEGORY[r.philhealth_category] || '',
          yesNo(r.is_pregnant), r.is_pregnant ? r.lmp_date : '', r.is_pregnant ? eddFrom(r.lmp_date) : '',
          r.uses_fp === null || r.uses_fp === undefined ? '' : yesNo(r.uses_fp), fpText(r), r.uses_fp ? label(FP_STATUSES, r.fp_status_code) : '',
          yesNo(r.is_pwd), r.is_pwd ? (r.disability_type || label(DISABILITY_TYPES, r.disability_type_code)) : '',
          conditionsText(r).replace(/, /g, '; '),
        ];
      });
      downloadCsv(`residents-${round ? `${slug(round.name)}-` : ''}${zonePart}-${reportDate}.csv`, [head, ...body]);
      return;
    }
    const head = ['No.', 'Name', 'Sex', 'Birth date', 'Age', 'Household no.', 'Zone',
      ...(isPregnant ? ['LMP', 'EDD (estimated)'] : []), ...(isPwd ? ['Disability'] : []), 'Conditions', 'PhilHealth no.'];
    const body = rows.map((r, i) => [i + 1, fullName(r), r.sex, r.birth_date, ageText(r), r.household_no, r.zone_name,
      ...(isPregnant ? [r.lmp_date || '', eddFrom(r.lmp_date)] : []), ...(isPwd ? [r.disability_type || r.disability_type_code || ''] : []),
      conditionsText(r), r.philhealth_id || '']);
    downloadCsv(`masterlist-${slug(SHORT_LABEL[category])}-${round ? `${slug(round.name)}-` : ''}${zonePart}-${reportDate}.csv`, [head, ...body]);
  };

  return (
    <div className="page-stack">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose">Pick a program, or all residents, and a zone. Check the sheet, then print or download it.</p>
      </div>

      <div className="no-print"><Alert type="danger" message={error} onClose={() => setError('')} /></div>

      <div className="no-print grid grid-cols-2 gap-3 md:grid-cols-5" role="group" aria-label="Which list" data-list-cards>
        {TABS.map((cat) => (
          <button
            key={cat.key}
            type="button"
            aria-pressed={category === cat.key}
            onClick={() => setCategory(cat.key)}
            style={{ borderLeftColor: PROGRAMME_VAR[cat.key] }}
            className={`flex min-h-20 flex-col items-start justify-between rounded-xl border border-l-[6px] border-border p-3 text-left font-bold ${category === cat.key ? 'bg-primary text-primary-foreground' : 'bg-background text-foreground'}`}
          >
            <span>{SHORT_LABEL[cat.key]}</span>
            <strong className="text-2xl tabular-nums">{counts[cat.key] ?? <SkeletonNum />}</strong>
          </button>
        ))}
      </div>

      <div className="no-print space-y-3">
        <ChipGroup
          name="purok" label="Zone" allowClear filter={false} columns={4}
          items={ZONES.filter((z) => !isBHW || assignedZones.includes(z.id)).map((z) => ({ code: String(z.id), label: z.name, paper_label: z.name, print_code: `P${z.id}` }))}
          face={(it) => it.code}
          value={zoneId}
          onChange={setZoneId}
          hint={zoneId ? undefined : (isBHW ? 'All my zones' : 'All zones')}
        />
        {rounds.length > 0 && (
          <ChipGroup
            name="round" label="Round" allowClear filter={false} columns={2}
            items={rounds.map((r) => ({ code: String(r.id ?? r.uuid), label: r.name, paper_label: r.name, print_code: r.name }))}
            face={(it) => it.label} showSub={false}
            value={roundId}
            onChange={setRoundId}
            hint={round ? `Ages as of ${roundAsOf}` : 'As of today'}
          />
        )}
        {!isAll && (
          <ChipGroup
            name="sort" label="Order by" filter={false} columns={4}
            items={Object.entries(SORTS).map(([k, v]) => ({ code: k, label: v.label, paper_label: v.label, print_code: k === 'purok' ? 'Zone' : k[0].toUpperCase() + k.slice(1) }))}
            face={(it) => it.print_code}
            showSub={false}
            value={sortBy}
            onChange={setSortBy}
          />
        )}
        <div className="flex flex-wrap gap-3 pt-2">
          <UiButton variant="outline" onClick={handleDownload} disabled={loading || rows.length === 0}>Download CSV</UiButton>
          <UiButton onClick={() => window.print()} disabled={loading}>
            <Icon.Print size={20} strokeWidth={2} aria-hidden="true" />{isAll ? 'Print all residents' : 'Print masterlist'}
          </UiButton>
        </div>
        <p className="toolbar-meta" data-list-meta>
          {isAll && <><strong>{households.length}</strong> {households.length === 1 ? 'household' : 'households'}, </>}
          <strong>{rows.length}</strong> {rows.length === 1 ? 'resident' : 'residents'} listed
        </p>
      </div>

      {/* Phones: resident cards. The paper sheet below is for wider screens and for printing. */}
      <div className="no-print space-y-3 md:hidden" data-list-cards-phone>
        {!loading && rows.length === 0 && <p>No residents are recorded for the selected zone.</p>}
        {rows.map((r) => (
          <Card key={r.id} data-list-resident>
            <CardContent className="space-y-1 p-4">
              <p className="text-lg font-bold">{fullName(r)}</p>
              <p className="tabular-nums">{r.age_years}y {r.age_months}m &middot; {r.sex === 'F' ? 'Female' : 'Male'} &middot; {r.household_no}</p>
              <p>{r.zone_name}</p>
              {notesText(r) && <p>{notesText(r)}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      <p className="sheet-hint no-print"><PenLine className="h-4 w-4" aria-hidden="true" />The letterhead, coverage, date and signatories can be edited on the sheet before printing. Edits are not saved.</p>

      <div className="sheet-desk hidden md:block print:block">
        <article className={`sheet ${theme}`} aria-label={DOC_TITLE[category]}>
          <header className="letterhead">
            <input className="lh-input lh-line" value={lhCountry} onChange={(e) => setLhCountry(e.target.value)} aria-label="Letterhead, first line" />
            <input className="lh-input lh-line" value={lhCity} onChange={(e) => setLhCity(e.target.value)} aria-label="Letterhead, city" />
            <input className="lh-input lh-line" value={lhBarangay} onChange={(e) => setLhBarangay(e.target.value)} aria-label="Letterhead, barangay" />
            <input className="lh-input lh-big" value={healthCenterName} onChange={(e) => setHealthCenterName(e.target.value)} aria-label="Health center name" />
          </header>

          <h2 className="doc-title">{DOC_TITLE[category]}</h2>

          <dl className="doc-meta">
            <div><dt>Coverage area</dt><dd><input className="lh-input" value={coverageArea} onChange={(e) => setCoverageArea(e.target.value)} aria-label="Coverage area" /></dd></div>
            <div>
              <dt>As of</dt>
              <dd>
                <input type="date" className="lh-input no-print" value={reportDate} onChange={(e) => setReportDate(e.target.value)} aria-label="Report date" />
                <span className="print-only">{fmtDate(reportDate)}</span>
              </dd>
            </div>
            <div><dt>{isAll ? 'Residents' : 'Total listed'}</dt><dd>{loading ? <SkeletonNum /> : `${rows.length} (${female} female, ${male} male)`}</dd></div>
            {isAll
              ? <div><dt>Households</dt><dd>{loading ? <SkeletonNum /> : households.length}</dd></div>
              : <div><dt>Arranged by</dt><dd>{SORTS[sortBy].label}</dd></div>}
          </dl>

          <div className="sheet-scroll">
{isAll ? (
            <table className="sheet-table">
              <thead>
                <tr>
                  <th className="c n">No.</th>
                  <th>Name<span className="th-sub">Last, first, middle</span></th>
                  <th>Relation</th>
                  <th className="c">Sex</th>
                  <th>Birth date</th>
                  <th className="c">Age</th>
                  <th>Target group</th>
                  <th>Civil status<span className="th-sub">Religion</span></th>
                  <th>Education<span className="th-sub">Occupation</span></th>
                  <th>PhilHealth</th>
                  <th>Health notes</th>
                  <th className="remarks">Remarks</th>
                </tr>
              </thead>
              {loading ? (
                <tbody><tr><td colSpan={cols} style={{ padding: 0 }}><SkeletonList count={4} variant="row" /></td></tr></tbody>
              ) : rows.length === 0 ? (
                <tbody><tr><td colSpan={cols} className="c empty">No residents are recorded for the selected zone.</td></tr></tbody>
              ) : (() => {
                let n = 0;
                return households.map((hh) => {
                  const head = hh.members.find((m) => m.relation_to_head === 'HEAD') || hh.members[0];
                  return (
                    <tbody key={hh.id} className="hh-group">
                      <tr className="hh-row">
                        <td colSpan={cols}>
                          <strong>{head.last_name} household</strong>
                          <span>{hh.no}</span>
                          <span>{hh.zone}</span>
                          <span>{hh.members.length} {hh.members.length === 1 ? 'member' : 'members'}</span>
                          {hh.detail && (
                            <span className="hh-facts">
                              {hhFacts(hh.detail).map(([k, v]) => <span key={k}><b>{k}:</b> {v}</span>)}
                            </span>
                          )}
                        </td>
                      </tr>
                      {hh.members.map((r) => {
                        n += 1;
                        return (
                          <tr key={r.id}>
                            <td className="c n">{n}</td>
                            <td className="name">{fullName(r)}</td>
                            <td>{relationText(r)}</td>
                            <td className="c">{r.sex}</td>
                            <td className="nowrap">{fmtDate(r.birth_date)}</td>
                            <td className="c nowrap">{ageText(r)}</td>
                            <td>{AGE_GROUP_SHORT[r.age_risk_group] || r.age_risk_group}</td>
                            <td>{label(CIVIL_STATUSES, r.civil_status_code)}<span className="td-sub">{religionText(r)}</span></td>
                            <td>{label(EDUCATION_LEVELS, r.education_code)}<span className="td-sub">{r.occupation || ''}</span></td>
                            <td>{philhealthText(r) || '—'}</td>
                            <td>{notesText(r) || '—'}</td>
                            <td className="remarks" />
                          </tr>
                        );
                      })}
                    </tbody>
                  );
                });
              })()}
            </table>
            ) : (
            <table className="sheet-table">
              <thead>
                <tr>
                  <th className="c n">No.</th>
                  <th>Name<span className="th-sub">Last, first, middle</span></th>
                  <th className="c">Sex</th>
                  <th>Birth date</th>
                  <th className="c">Age</th>
                  <th>Household no.</th>
                  <th>Zone</th>
                  {isPregnant && <th>LMP</th>}
                  {isPregnant && <th>EDD<span className="th-sub">Estimated</span></th>}
                  {isPwd && <th>Disability</th>}
                  <th>Conditions</th>
                  <th>PhilHealth no.</th>
                  <th className="remarks">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td colSpan={cols} style={{ padding: 0 }}><SkeletonList count={4} variant="row" /></td></tr>
                ) : rows.length === 0 ? (
                  <tr><td colSpan={cols} className="c empty">No residents are on this list for the selected zone.</td></tr>
                ) : (
                  rows.map((r, i) => (
                    <tr key={r.id}>
                      <td className="c n">{i + 1}</td>
                      <td className="name">{fullName(r)}</td>
                      <td className="c">{r.sex}</td>
                      <td className="nowrap">{fmtDate(r.birth_date)}</td>
                      <td className="c nowrap">{ageText(r)}</td>
                      <td className="nowrap">{r.household_no}</td>
                      <td className="nowrap">{r.zone_name}</td>
                      {isPregnant && <td className="nowrap">{fmtDate(r.lmp_date) || '—'}</td>}
                      {isPregnant && <td className="nowrap">{fmtDate(eddFrom(r.lmp_date)) || '—'}</td>}
                      {isPwd && <td>{r.disability_type || r.disability_type_code || '—'}</td>}
                      <td>{conditionsText(r) || '—'}</td>
                      <td className="nowrap">{r.philhealth_id || '—'}</td>
                      <td className="remarks" />
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            )}
          </div>

          {!loading && rows.length > 0 && (
            <p className="doc-total">
              Total: {isAll && <><strong>{households.length}</strong> {households.length === 1 ? 'household' : 'households'}, </>}
              <strong>{rows.length}</strong> {rows.length === 1 ? 'resident' : 'residents'}. Nothing follows.
            </p>
          )}

          <footer className="sheet-sign">
            <div>
              <p className="lbl">Prepared by:</p>
              <input className="lh-input sig-name" value={preparedBy} onChange={(e) => setPreparedBy(e.target.value)} aria-label="Prepared by name" />
              <input className="lh-input sig-role" value={preparedByRole} onChange={(e) => setPreparedByRole(e.target.value)} aria-label="Prepared by position" />
              <p className="sig-date">Date: ____________________</p>
            </div>
            <div>
              <p className="lbl">Certified correct:</p>
              <input className="lh-input sig-name" value={certifiedBy} onChange={(e) => setCertifiedBy(e.target.value)} aria-label="Certified by name" />
              <input className="lh-input sig-role" value={certifiedByRole} onChange={(e) => setCertifiedByRole(e.target.value)} aria-label="Certified by position" />
              <p className="sig-date">Date: ____________________</p>
            </div>
          </footer>

          <p className="doc-source">
            Generated from the Resident Profiling and Masterlist System on {generatedText} by {user?.full_name}.
            Contains personal health information. Keep in the health center and dispose of properly.
          </p>
        </article>
      </div>
    </div>
  );
}
