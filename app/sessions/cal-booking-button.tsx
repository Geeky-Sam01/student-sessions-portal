'use client';

import { useEffect } from 'react';
import { getCalApi } from '@calcom/embed-react';
import { Calendar } from 'lucide-react';

const namespace = '90min';
const calLink = 'samannway-sil-ai-learning-session/90min';

export function CalBookingButton() {
  useEffect(() => {
    void (async () => {
      const cal = await getCalApi({ namespace });
      cal('ui', { hideEventTypeDetails: false, layout: 'month_view' });
    })();
  }, []);

  return (
    <button
      type="button"
      className="book-next-button"
      data-cal-namespace={namespace}
      data-cal-link={calLink}
      data-cal-config='{"layout":"month_view","useSlotsViewOnSmallScreen":"true"}'
      aria-label="Book next session"
    >
      <Calendar size={16} aria-hidden="true" />
      <span>Book next session</span>
    </button>
  );
}
