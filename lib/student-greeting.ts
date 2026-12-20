import { todayInPortalTimezone } from './student-access';

const greetings = {
  early: ['Early morning grind', 'Up with the sunrise', 'A quiet start to the day', 'Starting strong this morning'],
  morning: ['Ready to learn this morning', 'Morning momentum', 'Time for a learning session', 'Let’s make this morning count'],
  afternoon: ['Afternoon check-in', 'Ready for an afternoon session', 'Keeping the momentum going', 'Time for a learning break'],
  evening: ['Evening learning time', 'Wrapping up the day with a lesson', 'Ready for an evening session', 'An evening to build on what you know'],
  night: ['Late start today', 'A little late-night learning', 'Burning the midnight oil', 'Here for a late session'],
};

export function studentGreeting(now = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23',
  }).format(now));
  const period = hour >= 4 && hour < 8 ? 'early'
    : hour < 12 && hour >= 8 ? 'morning'
      : hour < 17 && hour >= 12 ? 'afternoon'
        : hour < 22 && hour >= 17 ? 'evening' : 'night';
  const day = Number(todayInPortalTimezone(now).replaceAll('-', ''));
  const messages = greetings[period];
  return messages[(day + Math.floor(hour / 2)) % messages.length];
}
