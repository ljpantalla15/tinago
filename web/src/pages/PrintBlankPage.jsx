import React from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/lib/icons';
import { Button } from '@/components/ui/button';
import { PrintForm } from '../print/PrintForm.jsx';

/** /print/household/blank: the empty form for paper fallback during outages (BUILD_PLAN.md 9.8). Print on 8.5 x 13 in, scale 100 percent. */
export function PrintBlankPage() {
  return (
    <>
      <div className="no-print pf-toolbar">
        <Link to="/households" className="inline-flex min-h-12 items-center gap-1 font-bold text-primary"><Icon.Back size={20} strokeWidth={2} aria-hidden="true" />Households</Link>
        <p>Paper size 8.5 x 13 in, landscape, scale 100 percent.</p>
        <Button onClick={() => window.print()}><Icon.Print size={20} strokeWidth={2} aria-hidden="true" />Print blank form</Button>
      </div>
      <PrintForm />
    </>
  );
}
