import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Avatar } from '@/components/Avatar';
import { RELATIONS_TO_HEAD, AGE_RISK_GROUP_LIST, formatAge, inMasterlist, printCode } from '@bhc/shared';
import { cn } from '@/lib/utils';

/** Programme badges for a member, using the masterlist rules in packages/shared (BUILD_PLAN.md 5.5). */
export function programmeBadges(member, asOf) {
  const out = [];
  if (inMasterlist('SENIOR_CITIZEN', member, asOf)) out.push(['senior', 'Senior']);
  if (inMasterlist('UNDER_FIVE', member, asOf)) out.push(['child', 'Under five']);
  if (member.is_pregnant) out.push(['maternal', 'Pregnant']);
  if (member.is_pwd) out.push(['pwd', 'PWD']);
  return out;
}

/**
 * Member card: name, relation number, age (36y 7m), age group chip, programme badges.
 * `children` renders below (for example the revisit buttons in T26).
 */
export function MemberCard({ member, asOf, className, children }) {
  const rel = printCode(RELATIONS_TO_HEAD, member.relation_to_head);
  const relName = member.relation_to_head === 'OTHER' && member.relation_other
    ? member.relation_other
    : RELATIONS_TO_HEAD.find((r) => r.code === member.relation_to_head)?.label;
  const group = printCode(AGE_RISK_GROUP_LIST, member.age_risk_group);
  const name = `${member.last_name}, ${member.first_name}${member.middle_name ? ` ${member.middle_name[0]}.` : ''}`;
  return (
    <Card className={cn(className)} data-member-card>
      <CardContent className="space-y-3 p-3 md:px-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 items-center gap-3">
        <Avatar name={name} />
        <div className="min-w-0">
        <p className="font-bold">{name}</p>
        <p className="text-sm tabular-nums text-muted-foreground">
          Relation {rel}{relName ? `, ${relName}` : ''} &middot; <span data-age>{formatAge(member.birth_date, asOf)}</span>
        </p>
        </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {group && <Badge variant="outline" title={AGE_RISK_GROUP_LIST.find((g) => g.print_code === group)?.label}>{group}</Badge>}
          {programmeBadges(member, asOf).map(([variant, text]) => <Badge key={text} variant={variant}>{text}</Badge>)}
        </div>
        </div>
        {children}
      </CardContent>
    </Card>
  );
}
