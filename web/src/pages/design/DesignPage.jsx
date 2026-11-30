import { useState } from 'react';
import { Link } from 'react-router-dom';
import { EDUCATION_LEVELS, RELIGIONS, TOILET_FACILITIES } from '@bhc/shared';
import { ChipGroup } from '@/components/ChipGroup';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Icon } from '@/lib/icons';
import { SyncChip, SYNC_STATES } from '@/components/SyncChip';
import { HOUSEHOLDS } from './sample';
import { HouseholdCard } from './PhoneScreens';

const SWATCHES = [
  ['Blue', 'var(--blue)', '#13307F', 'Brand: primary actions, selected chip, Synced, header'],
  ['Yellow', 'var(--yellow)', '#FFCA0A', 'Brand: accent, saved on phone, waiting to sync'],
  ['Paper', 'var(--paper)', '#FFFFFF', 'Page background'],
  ['Ink', 'var(--ink)', '#0B1A45', 'Text, outlines, icons'],
  ['Mist', 'var(--mist)', '#EEF1FA', 'Unselected chip fill, section backgrounds'],
  ['Brick', 'var(--brick)', '#B3261E', 'Errors and conflicts only'],
  ['Rule', 'var(--rule)', '#CED1DA', '1 px rules (Ink at 20 percent)'],
  ['Purple', 'var(--senior)', '#432373', 'Logo color: senior citizens list'],
  ['Teal', 'var(--child)', '#00C8C8', 'Logo color: under five list'],
  ['Red-orange', 'var(--maternal)', '#F63A1F', 'Logo color: pregnant list'],
  ['Logo yellow', 'var(--pwd)', '#FFCA0A', 'Logo color: PWD list'],
];

const PROGRAMMES = [['senior', 'Senior'], ['child', 'Under five'], ['maternal', 'Pregnant'], ['pwd', 'PWD']];

function Section({ id, title, children }) {
  return (
    <section aria-labelledby={id} className="space-y-4 border-t-2 border-foreground py-6">
      <h2 id={id} className="text-2xl font-bold">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  const [education, setEducation] = useState('HG');
  const [religion, setReligion] = useState('RC');
  const [toilet, setToilet] = useState('');
  return (
    <div className="mx-auto w-full max-w-5xl bg-background px-4 pb-16 text-foreground" data-design-page>
      <header className="space-y-2 py-6">
        <img src="/naga-logo.svg" alt="Naga City logo" width="96" height="96" />
        <h1 className="text-2xl font-bold">Design review</h1>
        <p>Tokens, chips, cards, sync states, components, icons, and the four phone screens. Sample data only. Open each screen at 360 px wide.</p>
        <nav aria-label="Phone screens" className="flex flex-wrap gap-2">
          {['round', 'households', 'lists', 'me'].map((s) => (
            <Button key={s} asChild variant="outline"><Link to={`/design/${s}`}>{s[0].toUpperCase() + s.slice(1)} screen</Link></Button>
          ))}
        </nav>
      </header>

      <Section id="tokens" title="Tokens">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SWATCHES.map(([name, css, hex, job]) => (
            <li key={name} className="flex items-center gap-3">
              <span className="h-12 w-12 shrink-0 rounded-lg border border-border" style={{ background: css }} aria-hidden="true" />
              <span><strong>{name}</strong> <span className="tabular-nums">{hex}</span><br />{job}</span>
            </li>
          ))}
        </ul>
        <div className="space-y-1">
          <p className="text-2xl font-bold">Screen title, 24 px bold</p>
          <p>Body text, 16 px regular. Household 202611-BHCT-00012, PhilHealth <span className="tabular-nums">012345678901</span>.</p>
          <p className="text-[1.25rem] font-bold">HG</p>
          <p className="text-[0.8125rem]">HS grad., chip label 13 px</p>
        </div>
      </Section>

      <Section id="chips" title="Code chip grid">
        <ChipGroup name="education" label="Educational attainment" items={EDUCATION_LEVELS} value={education} onChange={setEducation} required />
        <ChipGroup name="religion" label="Religion" items={RELIGIONS} value={religion} onChange={setReligion} face={(it) => it.print_code} showSub={false} columns={2} allowClear />
        <ChipGroup name="toilet" label="Toilet facility" items={TOILET_FACILITIES} value={toilet} onChange={setToilet} face={(it) => it.print_code} columns={2} allowClear />
      </Section>

      <Section id="cards" title="Household and member cards">
        <div className="grid gap-3 sm:grid-cols-2">
          {HOUSEHOLDS.slice(0, 2).map((h) => <HouseholdCard key={h.no} h={h} />)}
        </div>
      </Section>

      <Section id="sync" title="Sync states">
        <div className="flex flex-wrap gap-3">{SYNC_STATES.map((s) => <SyncChip key={s} state={s} />)}</div>
        <div className="flex flex-wrap gap-2">
          {PROGRAMMES.map(([v, t]) => <Badge key={v} variant={v}>{t}</Badge>)}
        </div>
      </Section>

      <Section id="components" title="Components in use">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Save household</Button>
          <Button variant="accent">Mark not home</Button>
          <Button variant="outline">Add member</Button>
          <Button variant="destructive">Mark left household</Button>
          <Button variant="ghost">Cancel</Button>
          <Button size="field">Save household (field size)</Button>
        </div>
        <Input aria-label="Sample input" placeholder="Search by name or number" />
        <Progress value={64} aria-label="Round progress" />
        <Alert>
          <Icon.Info size={20} strokeWidth={2} aria-hidden="true" />
          <AlertTitle>Saved on phone</AlertTitle>
          <AlertDescription>It sends when a connection returns.</AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <Icon.Error size={20} strokeWidth={2} aria-hidden="true" />
          <AlertTitle>Enter the LMP date</AlertTitle>
          <AlertDescription>It is required when Pregnant is Yes.</AlertDescription>
        </Alert>
        <div className="flex items-center gap-3">
          <Avatar><AvatarFallback>DB</AvatarFallback></Avatar>
          <Skeleton className="h-6 w-48" />
        </div>
        <Table>
          <TableHeader><TableRow><TableHead>Household</TableHead><TableHead>Head</TableHead><TableHead>Members</TableHead></TableRow></TableHeader>
          <TableBody>
            {HOUSEHOLDS.map((h) => (
              <TableRow key={h.no}><TableCell className="tabular-nums">{h.no}</TableCell><TableCell>{h.head}</TableCell><TableCell className="tabular-nums">{h.members}</TableCell></TableRow>
            ))}
          </TableBody>
        </Table>
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">Open dialog</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Mark not home</DialogTitle>
              <DialogDescription>The household moves to the Not home list for this round.</DialogDescription>
            </DialogHeader>
          </DialogContent>
        </Dialog>
      </Section>

      <Section id="icons" title="Icon map">
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {Object.entries(Icon).map(([name, Glyph]) => (
            <li key={name} className="flex items-center gap-2">
              <Glyph size={20} strokeWidth={2} aria-hidden="true" />
              <span>{name}</span>
            </li>
          ))}
        </ul>
      </Section>

      <Section id="screens" title="Phone screens">
        <Card>
          <CardHeader><CardTitle>Screens</CardTitle></CardHeader>
          <CardContent>
            <p>Round, Households, Lists, and Me. Screenshots are saved in docs/design.</p>
          </CardContent>
        </Card>
      </Section>
    </div>
  );
}
