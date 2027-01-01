/**
 * Lanyard, student app: everything that touches Google Calendar.
 *
 * Clash checks read only busy times, never titles. The three functions that change
 * the calendar, insertHold_, updateHold_ and removeHold_, are called only from
 * Decisions.gs, after the student's approval is recorded there. Gemini and the daily
 * check can't reach them.
 */

const CALENDARS_KEY = 'CALENDARS';
const TIME_ZONE = 'Asia/Jerusalem';
const DEFAULT_HOURS = 2;
const HOUR_MS = 60 * 60 * 1000;

/** The student's calendars. The ticked ones count for clashes. Names are shown on the page and go nowhere else. */
function getCalendars() {
  const list = [];
  const query = { minAccessRole: 'freeBusyReader', maxResults: 250 };
  do {
    const page = retry_(() => Calendar.CalendarList.list(query));
    list.push(...(page.items || []));
    query.pageToken = page.nextPageToken;
  } while (query.pageToken);
  const saved = JSON.parse(PropertiesService.getUserProperties().getProperty(CALENDARS_KEY) || 'null');
  const calendars = list.map((item) => {
    const id = item.primary ? 'primary' : item.id;
    // Until the student chooses, every calendar they own counts. A missed class is worse than an extra question.
    return { id, name: item.summaryOverride || item.summary || 'Calendar', main: Boolean(item.primary),
      chosen: saved ? saved.includes(id) : item.accessRole === 'owner' };
  }).sort((a, b) => b.main - a.main || b.chosen - a.chosen || (a.name < b.name ? -1 : 1));
  if (!calendars.some((calendar) => calendar.chosen) && calendars.length) calendars[0].chosen = true;
  return calendars;
}

/** Saves which calendars count for clashes, then reads the choice back. */
function saveCalendars(ids) {
  const known = getCalendars().map((calendar) => calendar.id);
  const chosen = known.filter((id) => Array.isArray(ids) && ids.includes(id));
  if (!chosen.length) throw new Error('Tick at least one calendar, so I can see when you’re busy.');
  if (chosen.length > 50) throw new Error('Google checks up to 50 calendars at once. Tick fewer.');
  PropertiesService.getUserProperties().setProperty(CALENDARS_KEY, JSON.stringify(chosen));
  return getCalendars();
}

/** Read-only: asks the ticked calendars whether the next 24 hours have anything booked. */
function checkCalendar() {
  const chosen = chosenCalendars_();
  const now = Date.now();
  const count = busyTimes_(chosen, now, now + 24 * HOUR_MS).length;
  return 'Calendar answered for ' + chosen.length + (chosen.length === 1 ? ' calendar' : ' calendars') +
    '. Busy blocks in the next 24 hours: ' + count + '.';
}

function chosenCalendars_() {
  return getCalendars().filter((calendar) => calendar.chosen).map((calendar) => calendar.id);
}

/** Busy blocks as [start, end] in milliseconds. If one calendar doesn't answer, nothing may be called free. */
function busyTimes_(calendars, from, to) {
  return retry_(() => {
    const result = Calendar.Freebusy.query({
      timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), items: calendars.map((id) => ({ id })),
    });
    return calendars.flatMap((id) => {
      const calendar = result.calendars && result.calendars[id];
      if (!calendar || (calendar.errors && calendar.errors.length)) throw new Error('One of your calendars did not answer.');
      return (calendar.busy || []).map((block) => [new Date(block.start).getTime(), new Date(block.end).getTime()]);
    });
  });
}

/**
 * Busy times without one hold, for checking a hold that is already in the main calendar. Google joins busy blocks that
 * overlap, so the main calendar is read event by event. Only times come back, never titles.
 */
function busyExcept_(approvalId) {
  return (calendars, from, to) => {
    const others = calendars.filter((id) => id !== 'primary');
    const blocks = others.length ? busyTimes_(others, from, to) : [];
    if (!calendars.includes('primary')) return blocks;
    const query = {
      timeMin: new Date(from).toISOString(), timeMax: new Date(to).toISOString(), singleEvents: true, maxResults: 250,
      fields: 'items(id,status,transparency,start,end,attendees(self,responseStatus)),nextPageToken',
    };
    const time = (side) => (side.date ? instant_(side.date + 'T00:00') : new Date(side.dateTime).getTime());
    do {
      const page = retry_(() => Calendar.Events.list('primary', query));
      (page.items || []).filter((item) => item.id !== holdId_(approvalId) && item.status !== 'cancelled' && item.transparency !== 'transparent'
        && !(item.attendees || []).some((guest) => guest.self && guest.responseStatus === 'declined'))
        .forEach((item) => blocks.push([time(item.start), time(item.end)]));
      query.pageToken = page.nextPageToken;
    } while (query.pageToken);
    return blocks;
  };
}

/**
 * Checks one event or hold. `status` is "free", "clash" or "unknown". Only a known start time can be "free".
 * `note` is what the student sees. `busy` is another way to read busy times: without one hold, or from a made-up calendar.
 */
function checkTime_(slot, calendars, busy = busyTimes_) {
  if (!slot.start) return { status: 'unknown', note: 'Time not confirmed, so I can’t tell if you’re free.' };
  const from = instant_(slot.start);
  const to = instant_(slot.end);
  // Blocks that only touch don't clash.
  const clash = busy(calendars, from, to).some(([start, end]) => start < to && end > from);
  const doubt = [slot.timeDoubt && 'time not confirmed', slot.guessedEnd && 'no end time, so I checked ' + DEFAULT_HOURS + ' hours']
    .filter(Boolean).join(', ');
  return {
    status: clash ? 'clash' : 'free',
    note: (clash ? 'You already have something then' : 'You’re free then') + (doubt ? ' (' + doubt + ')' : '') + '.',
  };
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

function addDays_(date, days) {
  return new Date(Date.parse(date + 'T00:00:00Z') + days * 24 * HOUR_MS).toISOString().slice(0, 10);
}

/** An all-day event in Calendar ends on the day after its last day. */
function dayAfter_(date) {
  return addDays_(date, 1);
}

/**
 * Creates one approved hold and reads it back. The calendar id of the hold comes from the approval,
 * so a retry or a double click finds the first hold instead of adding a second one.
 */
function insertHold_(approvalId, details) {
  const body = {
    id: holdId_(approvalId), ...holdBody_(details),
    source: { title: 'Event page', url: details.url },
    extendedProperties: { private: { lanyardApproval: approvalId } },
  };
  retry_(() => {
    try {
      Calendar.Events.insert(body, 'primary', { sendUpdates: 'none' });
    } catch (error) {
      if (!/already exists|duplicate/i.test(error.message)) throw error;
    }
  });
  const saved = readHold_(approvalId);
  if (!saved || !sameHold_(saved, details)) {
    throw new Error('Calendar didn’t confirm the hold, so I won’t say it’s saved. Look in your calendar, or try again.');
  }
}

/** Moves or renames one hold after an approval, then reads it back. Anything else the student added to it stays. */
function updateHold_(approvalId, details) {
  const hold = readHold_(approvalId);
  if (!hold) throw new Error('That hold isn’t in your calendar any more.');
  const renames = details.change === 'rename';
  Object.assign(hold, renames ? { summary: details.title, description: registerNote_(hold.description, details.title) } : holdBody_(details));
  retry_(() => Calendar.Events.update(hold, 'primary', holdId_(approvalId), { sendUpdates: 'none' }));
  const saved = readHold_(approvalId);
  if (!saved || !(renames ? saved.summary === details.title && registerNote_(saved.description, details.title) === String(saved.description || '') : sameHold_(saved, details))) {
    throw new Error('Calendar didn’t confirm the change. Look in your calendar, or try again.');
  }
}

/** What an approval decides about a hold, in Calendar's form. */
function holdBody_(details) {
  const time = (local) => ({ dateTime: local + ':00', timeZone: TIME_ZONE });
  return {
    summary: details.title, description: details.description, location: details.place,
    start: details.allDay ? { date: details.firstDay } : time(details.start),
    end: details.allDay ? { date: dayAfter_(details.lastDay) } : time(details.end),
    transparency: details.allDay ? 'transparent' : 'opaque',
  };
}

/** The hold in Calendar, or null when it's gone. Throws if the event there wasn't made by Lanyard. */
function readHold_(approvalId) {
  let event;
  try {
    event = retry_(() => Calendar.Events.get('primary', holdId_(approvalId)));
  } catch (error) {
    if (gone_(error)) return null;
    throw error;
  }
  if (event.status === 'cancelled') return null;
  const mark = ((event.extendedProperties || {}).private || {}).lanyardApproval;
  if (mark !== approvalId) throw new Error('That calendar event isn’t one of mine, so I left it alone.');
  return event;
}

/** Deletes one hold that Lanyard made, then checks that it's gone. */
function removeHold_(approvalId) {
  if (!readHold_(approvalId)) return;
  retry_(() => {
    try {
      Calendar.Events.remove('primary', holdId_(approvalId), { sendUpdates: 'none' });
    } catch (error) {
      if (!gone_(error)) throw error;
    }
  });
  if (readHold_(approvalId)) throw new Error('The hold is still in your calendar. Try again, or delete it there.');
}

/** Whether the calendar still holds exactly what the student approved. */
function sameHold_(event, details) {
  const at = (side) => (event[side].date ? event[side].date : local_(new Date(event[side].dateTime).getTime()));
  return event.summary === details.title
    && at('start') === (details.allDay ? details.firstDay : details.start)
    && at('end') === (details.allDay ? dayAfter_(details.lastDay) : details.end);
}

/** Calendar ids may hold only the digits and the letters a to v. */
function holdId_(approvalId) {
  return 'hold' + approvalId;
}

function gone_(error) {
  return /not found|deleted|\b404\b|\b410\b/i.test(error.message);
}

/** Up to 2 retries for a Google call. Errors that a retry can't fix are thrown at once. */
function retry_(work) {
  for (let i = 0; ; i++) {
    try {
      return work();
    } catch (error) {
      if (i >= 2 || gone_(error) || /permission|authoriz|scope|invalid|bad request/i.test(error.message)) throw error;
      Utilities.sleep(500 * (i + 1));
    }
  }
}
