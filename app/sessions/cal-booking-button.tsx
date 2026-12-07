'use client';

import { useEffect } from 'react';
import { getCalApi } from '@calcom/embed-react';
import { ArrowUpRight, Calendar } from 'lucide-react';

const namespace = 'student-booking';

function getCalLink(bookingUrl: string) {
  try {
    const url = new URL(bookingUrl);
    return `${url.pathname.replace(/^\/+|\/+$/g, '')}${url.search}`;
  } catch {
    return '';
  }
}

export function CalBookingButton({ bookingUrl }: { bookingUrl: string }) {
  const calLink = getCalLink(bookingUrl);

  useEffect(() => {
    if (!calLink) return;
    void (async () => {
      const cal = await getCalApi({ namespace });
      cal('ui', { hideEventTypeDetails: false, layout: 'month_view' });
    })();
  }, [calLink]);

  if (!calLink) return null;

  return (
    <button
      type="button"
      className="book-next-button"
      data-cal-namespace={namespace}
      data-cal-link={calLink}
      data-cal-config='{"layout":"month_view","useSlotsViewOnSmallScreen":"true"}'
      aria-label="Book next session with Cal.com"
    >
      <Calendar size={16} aria-hidden="true" />
      <span>Book next session</span>
      <ArrowUpRight size={16} aria-hidden="true" />
    </button>
  );
}
