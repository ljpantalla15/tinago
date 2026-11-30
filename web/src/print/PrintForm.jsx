import React, { useEffect, useLayoutEffect, useRef } from 'react';
import {
  RELATIONS_TO_HEAD, SEXES, CIVIL_STATUSES, EDUCATION_LEVELS, RELIGIONS, AGE_RISK_GROUP_LIST,
  FP_METHODS, FP_STATUSES, WATER_SOURCES, TOILET_FACILITIES,
} from '@bhc/shared';
import { COLUMNS, GROUPS, ROWS_PER_PAGE, PAPER_TEXT } from './columns.js';
import { fitAll } from './fit.js';
import '../styles/print.css';

const QUARTERS = ['First Quarter', 'Second Quarter', 'Third Quarter', 'Fourth Quarter'];
const label = (list) => list.map((e) => e.paper_label);
const withCode = (e) => (e.paper_label.startsWith(`${e.print_code} - `) ? e.paper_label : `${e.print_code} - ${e.paper_label}`);

/** Legend blocks, left to right, built from the paper_label of the shared lists (BUILD_PLAN.md 9.5). */
const LEGENDS = [
  { title: 'Members of Household', lines: RELATIONS_TO_HEAD.map((e) => `${e.print_code} - ${e.paper_label}`) },
  { title: 'Sex/Gender', lines: SEXES.map((e) => `${e.code} - ${e.paper_label}`) },
  { title: 'Civil Status', lines: CIVIL_STATUSES.map(withCode) },
  { title: 'Educational Attainment', cols: 2, lines: EDUCATION_LEVELS.map(withCode) },
  { title: 'Religion', cols: 3, lines: label(RELIGIONS) },
  { title: 'Classification by Age/Health Risk Group', lines: AGE_RISK_GROUP_LIST.map((e) => e.paper_label) },
  { title: 'Family Planning Method', cols: 3, lines: label(FP_METHODS) },
  { title: 'Family Planning Status', lines: FP_STATUSES.map((e) => e.paper_label) },
  { title: 'Type of Water Source', lines: WATER_SOURCES.map((e) => e.paper_label) },
  { title: 'Type of Toilet Facility', cols: 2, sub: [
    { title: 'Sanitary Toilet', lines: TOILET_FACILITIES.filter((e) => e.sanitary).map((e) => e.paper_label) },
    { title: 'Unsanitary Toilet', lines: TOILET_FACILITIES.filter((e) => !e.sanitary).map((e) => e.paper_label) },
  ] },
];

function Header({ c }) {
  return (
    <div className="pf-fit">
      <span className={c.req ? 'pf-req' : undefined}>{c.title}{c.req ? '*' : ''}</span>
      {c.hint && <span className="pf-hint">{c.hint}</span>}
    </div>
  );
}

function Legends() {
  return (
    <section className="pf-legends" aria-label="Legends" data-legends>
      <p className="pf-legends-title">Legends:</p>
      <div className="pf-legend-row">
        {LEGENDS.map((l) => (
          <div key={l.title} className={`pf-legend pf-cols-${l.cols ?? 1}`} data-legend={l.title}>
            <p className="pf-legend-name">{l.title}</p>
            {l.sub ? l.sub.map((s) => (
              <div key={s.title}><p className="pf-legend-sub">{s.title}</p>{s.lines.map((t) => <p key={t}>{t}</p>)}</div>
            )) : <div className="pf-legend-lines">{l.lines.map((t) => <p key={t}>{t}</p>)}</div>}
          </div>
        ))}
      </div>
    </section>
  );
}

/** One physical page: title, meta block, table of 13 rows, confidentiality line, and (last page only) the legends. */
function FormPage({ rows, meta, last }) {
  const padded = [...rows, ...Array.from({ length: ROWS_PER_PAGE - rows.length }, () => null)];
  const groupSpan = (g) => COLUMNS.filter((c) => c.group === g).length;
  const seen = new Set();
  return (
    <section className="pf-page" data-print-page>
      <h1 className="pf-title">HOUSEHOLD PROFILING FORM</h1>
      <div className="pf-meta">
        <div className="pf-meta-left">
          <p>{PAPER_TEXT.instructions}</p>
          <p>Municipality/City/District: <span className="pf-line">{meta.municipality}</span></p>
          <p>Province: <span className="pf-line">{meta.province}</span></p>
        </div>
        <div className="pf-meta-center">
          <p>Interviewed by: <span className="pf-line pf-line-wide">{meta.interviewedBy}</span></p>
          <p>Reviewed by: <span className="pf-line pf-line-wide">{meta.reviewedBy}</span></p>
          {meta.unsynced && <p className="pf-unsynced" data-unsynced>Not yet synced</p>}
        </div>
        <div className="pf-meta-right">
          <p>1. Date of Visit (yyyy-mm-dd) <span className="pf-line">{meta.dateOfVisit}</span></p>
          <ul className="pf-quarters">
            {QUARTERS.map((q, i) => <li key={q}><span className={`pf-box${meta.quarter === i + 1 ? ' pf-box-on' : ''}`} data-quarter={i + 1} aria-hidden="true" />{q}</li>)}
          </ul>
        </div>
      </div>

      <table className="pf-table" data-form-table>
        <colgroup>{COLUMNS.map((c) => <col key={c.n} style={{ width: `${c.w}mm` }} data-w={c.w} />)}</colgroup>
        <thead>
          <tr>
            {COLUMNS.map((c) => {
              if (!c.group) return <th key={c.n} rowSpan={2} data-col={c.n}><Header c={c} /></th>;
              if (seen.has(c.group)) return null;
              seen.add(c.group);
              const g = GROUPS[c.group];
              return <th key={c.group} colSpan={groupSpan(c.group)} data-group={c.group}><Header c={g} /></th>;
            })}
          </tr>
          <tr>{COLUMNS.filter((c) => c.group).map((c) => <th key={c.n} data-col={c.n}><Header c={c} /></th>)}</tr>
        </thead>
        <tbody>
          {padded.map((row, i) => (
            <tr key={i} data-form-row>
              {COLUMNS.map((c, j) => <td key={c.n} className={[c.wrap && 'pf-wrap', c.nowrap && 'pf-nowrap', c.breakAny && 'pf-any'].filter(Boolean).join(' ') || undefined}><div className="pf-fit">{row?.[j] ?? ''}</div></td>)}
            </tr>
          ))}
        </tbody>
      </table>

      <p className="pf-confidential">{PAPER_TEXT.confidentiality}</p>
      {last && <Legends />}
    </section>
  );
}

/** The printable form. `rows` are printRow() results (27 strings each); 13 per page, legends on the last page only. */
export function PrintForm({ rows = [], meta = {} }) {
  const m = { municipality: '', province: '', interviewedBy: '', reviewedBy: '', dateOfVisit: '', quarter: null, ...meta };
  const pages = [];
  for (let i = 0; i < Math.max(rows.length, 1); i += ROWS_PER_PAGE) pages.push(rows.slice(i, i + ROWS_PER_PAGE));
  const root = useRef(null);
  // Wrap words onto new lines and shrink only the words that do not fit (fit.js). Again right before printing.
  useLayoutEffect(() => {
    const run = () => fitAll(root.current);
    run();
    document.fonts?.ready.then(run);
  }, [rows, meta]);
  useEffect(() => {
    const run = () => fitAll(root.current);
    window.addEventListener('beforeprint', run);
    return () => window.removeEventListener('beforeprint', run);
  }, []);
  return (
    <div className="print-form" data-print-form ref={root}>
      {pages.map((p, i) => <FormPage key={i} rows={p} meta={m} last={i === pages.length - 1} />)}
    </div>
  );
}
