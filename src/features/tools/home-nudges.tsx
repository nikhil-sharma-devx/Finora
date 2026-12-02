import { router, type Href } from 'expo-router';

import { isPaydayToday } from '@/features/payday-ritual/payday';
import { countDueReviews } from '@/features/worth-it/reviews';
import { useLiveQuery } from '@/lib/use-live-query';
import { Card, Divider, IconBadge, ListRow } from '@/ui/primitives';
import { useTheme } from '@/ui/theme';

/** Home rows that appear only when there is something to do: a payday plan, or spends waiting for a "was it worth it?". */
export function ToolNudges() {
  const t = useTheme();
  const { data } = useLiveQuery(async (db) => ({ payday: await isPaydayToday(db), due: await countDueReviews(db) }), []);
  if (!data || (!data.payday && data.due === 0)) return null;
  return (
    <Card padded={false}>
      {data.payday && (
        <ListRow
          left={<IconBadge icon="calendar-check" color={t.income} size={36} />}
          title="Payday! Plan your month"
          subtitle="Rent, SIP, budget: a 60-second ritual"
          chevron
          onPress={() => router.push('/tools/payday' as Href)}
        />
      )}
      {data.payday && data.due > 0 && <Divider inset={52} />}
      {data.due > 0 && (
        <ListRow
          left={<IconBadge icon="scale" color={t.primary} size={36} />}
          title={`${data.due} ${data.due === 1 ? 'spend' : 'spends'} to look back on`}
          subtitle="Was it worth it? One tap each"
          chevron
          onPress={() => router.push('/tools/worth-it' as Href)}
        />
      )}
    </Card>
  );
}
