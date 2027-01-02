/**
 * Lanyard, shared by the student app and the guest demo: what an event's facts
 * say about one student. Code answers these, so no model is asked.
 */

const TIME_ZONE = 'Asia/Jerusalem';
const DEFAULT_HOURS = 2;
const HOUR_MS = 60 * 60 * 1000;

/** Reasons that need no judgement. A detail that isn't confirmed is never enough on its own. */
function factSkip_(event, profile) {
  const sure = (...names) => !names.some((name) => event.unconfirmed.includes(name));
  if (/^(registration )?(closed|sold out|full)$/i.test(event.status) && sure('status')) return 'Skip this one. Registration is closed.';
  if (event.deadlineDate && event.deadlineDate < today_() && sure('registration_deadline')) {
    return 'Too late for this one. Registration closed on ' + event.deadline + '.';
  }
  const slot = slot_(event);
  if (slot.start && slot.start <= local_(Date.now()) && !slot.timeDoubt) return 'Too late for this one. It already started.';
  if (priceCheck_(event, profile) === 'over budget') {
    return 'It costs ₪' + event.priceIls.toLocaleString('en-US') + ', and that’s more than you want to pay.';
  }
  if (!event.online && event.areaId && !profile.areas.includes(event.areaId) && sure('area', 'online')) {
    return 'It’s in ' + (event.areaId === 'center' ? 'the center' : event.area) + ', and you didn’t pick that area.';
  }
  return '';
}

/** Why an event doesn't fit a profile, or '' when nothing confirmed speaks against it. */
function misfit_(event, profile) {
  return factSkip_(event, profile) || accessSkip_(event, profile);
}

/** Online access and language, also only when confirmed. The agent weighs these itself. The guest demo and the chat use them as they are. */
function accessSkip_(event, profile) {
  const sure = (...names) => !names.some((name) => event.unconfirmed.includes(name));
  if (event.areaId === 'online' && !profile.areas.includes('online') && sure('area', 'online')) {
    return 'It’s online only, and you didn’t pick online events.';
  }
  const spoken = Object.keys(OPTIONS.languages).filter((id) => new RegExp(id, 'i').test(event.language));
  if (spoken.length && !spoken.some((id) => profile.languages.includes(id)) && sure('language')) {
    return 'It’s in ' + event.language + ', and you didn’t pick that language.';
  }
  return '';
}

function priceCheck_(event, profile) {
  if (event.priceIls === null) return 'price unknown';
  if (event.priceIls === 0) return event.unconfirmed.includes('price_ils') ? 'free, but not confirmed' : 'free';
  if (profile.budget === 'unknown') return 'costs money, and the student’s budget is not known';
  if (event.priceIls <= Number(profile.budget)) return 'within budget';
  return event.unconfirmed.includes('price_ils') ? 'over budget, but the price is not confirmed' : 'over budget';
}

/** The time an event takes, as "2027-01-14T18:00" local times. No start time, or several days, gives no exact time. */
function slot_(event) {
  const lastDay = event.endDate || event.startDate;
  if (!event.startTime || lastDay !== event.startDate) return { start: '', end: '', firstDay: event.startDate, lastDay };
  const start = event.startDate + 'T' + event.startTime;
  let end = event.endTime ? event.startDate + 'T' + event.endTime : local_(instant_(start) + DEFAULT_HOURS * HOUR_MS);
  if (end <= start) end = local_(instant_(end) + 24 * HOUR_MS); // It ends after midnight.
  return {
    start, end, firstDay: event.startDate, lastDay, guessedEnd: !event.endTime,
    timeDoubt: ['start_date', 'start_time', 'end_time'].some((name) => event.unconfirmed.includes(name)),
  };
}

function instant_(text) {
  return Utilities.parseDate(text.replace('T', ' '), TIME_ZONE, 'yyyy-MM-dd HH:mm').getTime();
}

function local_(time) {
  return Utilities.formatDate(new Date(time), TIME_ZONE, 'yyyy-MM-dd HH:mm').replace(' ', 'T');
}
