'use client';

import { useEffect } from 'react';
import { getCalApi } from '@calcom/embed-react';
import { Calendar } from 'lucide-react';

const namespace = '90min';
const basicCalLink = 'samannway-sil-ai-learning-session/90min';

export function CalBookingButton({
  calLink = basicCalLink,
  namespace: calNamespace = namespace,
  label = "Book next session",
}: {
  calLink?: string;
  namespace?: string;
  label?: string;
}) {
  useEffect(() => {
    void (async () => {
      const cal = await getCalApi({ namespace: calNamespace });
      cal('ui', { hideEventTypeDetails: false, layout: 'month_view' });
    })();
  }, [calNamespace]);

  return (
    <button
      type="button"
      className="book-next-button"
      data-cal-namespace={calNamespace}
      data-cal-link={calLink}
      data-cal-config='{"layout":"month_view","useSlotsViewOnSmallScreen":"true"}'
      aria-label={label}
    >
      <Calendar size={16} aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}
