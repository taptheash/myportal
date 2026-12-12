import React, { useState, useEffect } from 'react';
import { Plus, AlertCircle, ChevronRight, Trash2, Pencil, Lock } from 'lucide-react';
import { calendarFetch, CalendarLockedError, setPortalKey, getPortalKey } from '../../lib/calendarApi';
import { parseGCalTime, isAllDay, localDateKey, localPartsToIso } from '../../lib/calendarTime';

interface CalendarProps {
  id: string;
  config: Record<string, any>;
  onUpdateConfig: (config: Record<string, any>) => void;
  isEditing: boolean;
}

interface CalendarEvent {
  id: string;
  summary: string;
  htmlLink?: string; // official Google-provided deep link to this event
  start: {
    dateTime?: string;
    date?: string;
  };
  end: {
    dateTime?: string;
    date?: string;
  };
}

interface EventFormValues {
  title: string;
  date: string;
  time: string;
  allDay?: boolean; // editing an all-day event: date only, no time field
}

// yyyy-mm-dd + n days, done on the calendar date itself (no time zones).
function addDaysToDateKey(key: string, days: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function toLocalDateTimeParts(d: Date): { date: string; time: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    time: `${pad(d.getHours())}:${pad(d.getMinutes())}`,
  };
}

function EventForm({
  values,
  onChange,
  onSubmit,
  onCancel,
  submitLabel,
}: {
  values: EventFormValues;
  onChange: (values: EventFormValues) => void;
  onSubmit: () => void;
  onCancel: () => void;
  submitLabel: string;
}) {
  return (
    <div className="p-3 bg-zinc-50 dark:bg-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-700">
      <input
        type="text"
        placeholder="Event title"
        value={values.title}
        onChange={(e) => onChange({ ...values, title: e.target.value })}
        className="w-full px-2.5 py-1.5 mb-2 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
        autoFocus
      />
      <div className="flex gap-2 mb-2">
        <input
          type="date"
          value={values.date}
          onChange={(e) => onChange({ ...values, date: e.target.value })}
          className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
        />
        {values.allDay ? (
          <span className="flex-1 flex items-center px-2.5 text-sm text-zinc-500 dark:text-zinc-400">All day</span>
        ) : (
          <input
            type="time"
            value={values.time}
            onChange={(e) => onChange({ ...values, time: e.target.value })}
            className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
          />
        )}
      </div>
      <div className="flex gap-2">
        <button
          onClick={onSubmit}
          className="flex-1 px-2.5 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150"
        >
          {submitLabel}
        </button>
        <button
          onClick={onCancel}
          className="flex-1 px-2.5 py-1.5 bg-zinc-200 dark:bg-zinc-700 text-zinc-800 dark:text-white rounded-lg text-sm font-medium transition-colors duration-150"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export default function Calendar({ config, onUpdateConfig, isEditing }: CalendarProps) {
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newEvent, setNewEvent] = useState<EventFormValues>({
    title: '',
    date: localDateKey(),
    time: '10:00',
  });

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editEvent, setEditEvent] = useState<EventFormValues>({ title: '', date: '', time: '' });
  // The event as it was before editing, so a save can keep its length.
  const [editingOriginal, setEditingOriginal] = useState<CalendarEvent | null>(null);
  // Row currently asking "Delete this event?" — deletes are permanent in
  // Google Calendar, so one stray click shouldn't do it.
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Set when the API refuses us for lack of (or a wrong) passcode.
  const [locked, setLocked] = useState<null | 'passcode' | 'unconfigured'>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  // Bumped after a passcode is saved, to re-run the fetch effect.
  const [reloadNonce, setReloadNonce] = useState(0);

  // Fetch events from backend
  useEffect(() => {
    if (isEditing) return;

    const fetchEvents = async () => {
      try {
        setLoading(true);
        const response = await calendarFetch('/api/calendar/events');
        setLocked(null);

        if (!response.ok) {
          // Show the server's own reason (e.g. a Google auth or "Not Found" error) so a bad
          // calendar ID or key can be diagnosed from the page itself.
          const detail = await response.json().then((d) => d?.error).catch(() => null);
          throw new Error(`Failed to fetch calendar events${detail ? `: ${detail}` : ` (HTTP ${response.status})`}`);
        }

        const data = await response.json();
        setEvents(data.events || []);
        setError(null);
      } catch (err) {
        if (err instanceof CalendarLockedError) {
          setLocked(err.reason);
          setError(null);
        } else {
          setError(err instanceof Error ? err.message : 'Error fetching events');
        }
        setEvents([]);
      } finally {
        setLoading(false);
      }
    };

    fetchEvents();
    const interval = setInterval(fetchEvents, 3600000); // Refresh every hour
    return () => clearInterval(interval);
  }, [isEditing, reloadNonce]);

  const savePasscode = () => {
    if (!passcodeInput.trim()) return;
    setPortalKey(passcodeInput.trim());
    setPasscodeInput('');
    setReloadNonce((n) => n + 1);
  };

  const refreshEvents = async () => {
    const response = await calendarFetch('/api/calendar/events');
    const data = await response.json();
    setEvents(data.events || []);
  };

  const handleCreateEvent = async () => {
    if (!newEvent.title.trim()) return;

    try {
      const response = await calendarFetch('/api/calendar/events', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          summary: newEvent.title,
          startDateTime: localPartsToIso(newEvent.date, newEvent.time),
        }),
      });

      if (!response.ok) throw new Error('Failed to create event');

      await refreshEvents();
      setNewEvent({ title: '', date: localDateKey(), time: '10:00' });
      setShowCreateForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event');
    }
  };

  const startEdit = (event: CalendarEvent) => {
    const startDate = parseGCalTime(event.start);
    const allDay = isAllDay(event.start);
    const parts = startDate ? toLocalDateTimeParts(startDate) : { date: '', time: '10:00' };
    setEditEvent({ title: event.summary, date: parts.date, time: allDay ? '' : parts.time, allDay });
    setEditingOriginal(event);
    setConfirmDeleteId(null);
    setEditingId(event.id);
    setShowCreateForm(false);
  };

  // Moves the event to the new start while keeping its original length:
  // all-day events keep their number of days, timed events keep their
  // duration (a 3-hour meeting stays 3 hours).
  const buildUpdateBody = () => {
    const origStart = editingOriginal ? parseGCalTime(editingOriginal.start) : null;
    const origEnd = editingOriginal ? parseGCalTime(editingOriginal.end) : null;
    if (editEvent.allDay) {
      const days = origStart && origEnd
        ? Math.max(1, Math.round((origEnd.getTime() - origStart.getTime()) / 86400000))
        : 1;
      return { summary: editEvent.title, startDate: editEvent.date, endDate: addDaysToDateKey(editEvent.date, days) };
    }
    const durationMs = origStart && origEnd && origEnd > origStart ? origEnd.getTime() - origStart.getTime() : 3600000;
    const startIso = localPartsToIso(editEvent.date, editEvent.time);
    return {
      summary: editEvent.title,
      startDateTime: startIso,
      endDateTime: new Date(new Date(startIso).getTime() + durationMs).toISOString(),
    };
  };

  const handleUpdateEvent = async () => {
    if (!editingId || !editEvent.title.trim()) return;

    try {
      const response = await calendarFetch(`/api/calendar/events?id=${encodeURIComponent(editingId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildUpdateBody()),
      });

      if (!response.ok) throw new Error('Failed to update event');

      await refreshEvents();
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update event');
    }
  };

  const handleDeleteEvent = async (eventId: string) => {
    setConfirmDeleteId(null);
    const previous = events;
    setEvents(events.filter((e) => e.id !== eventId)); // optimistic
    try {
      const response = await calendarFetch(`/api/calendar/events?id=${encodeURIComponent(eventId)}`, {
        method: 'DELETE',
      });
      if (!response.ok) throw new Error('Failed to delete event');
    } catch (err) {
      setEvents(previous); // revert on failure
      setError(err instanceof Error ? err.message : 'Failed to delete event');
    }
  };

  const formatEventTime = (event: CalendarEvent) => {
    const date = parseGCalTime(event.start);
    if (!date) return '';

    if (isAllDay(event.start)) {
      return `${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · All day`;
    }
    return date.toLocaleTimeString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  if (isEditing) {
    return (
      <div className="text-center text-zinc-600 dark:text-zinc-400 text-sm">
        <p className="mb-3">📅 Google Calendar Setup</p>
        <p className="text-xs leading-relaxed">
          To enable calendar integration:
        </p>
        <ol className="text-xs mt-2 space-y-1 text-left text-zinc-600 dark:text-zinc-400">
          <li>1. Create service account on Google Cloud</li>
          <li>2. Enable Google Calendar API</li>
          <li>3. Share calendar with service account email</li>
          <li>4. Add service account JSON to backend</li>
        </ol>
      </div>
    );
  }

  if (locked) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-6 text-center">
        <Lock size={20} className="text-zinc-400" />
        {locked === 'unconfigured' ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400 max-w-xs">
            The calendar passcode hasn't been set up yet. Add a <code>PORTAL_API_KEY</code> environment
            variable in Vercel, then redeploy.
          </p>
        ) : (
          <>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {getPortalKey()
                ? "That passcode didn't work — try again."
                : 'Enter your portal passcode to show your calendar on this browser.'}
            </p>
            <div className="flex gap-2 w-full max-w-xs">
              <input
                type="password"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && savePasscode()}
                placeholder="Passcode"
                autoComplete="current-password"
                className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white text-sm border border-zinc-300 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-indigo-400"
              />
              <button
                onClick={savePasscode}
                className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-sm font-medium transition-colors duration-150"
              >
                Unlock
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  if (loading && events.length === 0) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-indigo-500"></div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full gap-2 text-amber-600 dark:text-amber-500">
        <AlertCircle size={20} />
        <p className="text-xs text-center break-words max-w-full px-2">{error}</p>
        <p className="text-xs text-zinc-500">Check backend configuration</p>
      </div>
    );
  }

  // Get upcoming events, capped to the user's configured display count
  const now = new Date();
  const eventCount = config.eventCount || 5;
  const upcomingEvents = events
    // Keep events that haven't ENDED yet — filtering on start time dropped
    // a meeting the moment it began, and (with the UTC date parsing bug)
    // dropped today's all-day events entirely.
    .filter((event) => {
      const end = parseGCalTime(event.end) || parseGCalTime(event.start);
      return !!end && end > now;
    })
    .slice(0, eventCount);

  return (
    <div className="h-full flex flex-col">
      {/* Create Event Form */}
      {showCreateForm && (
        <div className="mb-4">
          <EventForm
            values={newEvent}
            onChange={setNewEvent}
            onSubmit={handleCreateEvent}
            onCancel={() => setShowCreateForm(false)}
            submitLabel="Create"
          />
        </div>
      )}

      {/* Create Event Button */}
      {!showCreateForm && !editingId && (
        <button
          onClick={() => setShowCreateForm(true)}
          className="mb-3 w-full px-3 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-medium flex items-center justify-center gap-2 transition-colors duration-150 text-sm"
        >
          <Plus size={16} />
          New Event
        </button>
      )}

      {/* Events List */}
      <div className="flex-1 overflow-y-auto space-y-1.5">
        {upcomingEvents.length > 0 ? (
          upcomingEvents.map((event) =>
            editingId === event.id ? (
              <EventForm
                key={event.id}
                values={editEvent}
                onChange={setEditEvent}
                onSubmit={handleUpdateEvent}
                onCancel={() => setEditingId(null)}
                submitLabel="Save"
              />
            ) : (
              <div
                key={event.id}
                className="surface-card group p-2.5 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 rounded-xl flex items-start justify-between gap-2"
              >
                {event.htmlLink ? (
                  <a
                    href={event.htmlLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 block"
                  >
                    <p className="font-medium text-zinc-900 dark:text-white text-sm truncate">
                      {event.summary}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                      <ChevronRight size={12} />
                      {formatEventTime(event)}
                    </p>
                  </a>
                ) : (
                  <div className="min-w-0">
                    <p className="font-medium text-zinc-900 dark:text-white text-sm truncate">
                      {event.summary}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 flex items-center gap-1">
                      <ChevronRight size={12} />
                      {formatEventTime(event)}
                    </p>
                  </div>
                )}
                {confirmDeleteId === event.id ? (
                  <div className="flex-shrink-0 flex items-center gap-1 text-xs">
                    <span className="text-zinc-500 dark:text-zinc-400 mr-1">Delete?</span>
                    <button
                      onClick={() => handleDeleteEvent(event.id)}
                      className="px-2 py-1 rounded-lg bg-red-500 hover:bg-red-600 text-white font-medium transition-colors duration-150"
                    >
                      Delete
                    </button>
                    <button
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors duration-150"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                <div className="flex-shrink-0 flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-150">
                  <button
                    onClick={() => startEdit(event)}
                    title="Edit event"
                    className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-indigo-600 dark:hover:bg-zinc-800 dark:hover:text-indigo-400 transition-colors duration-150"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    onClick={() => setConfirmDeleteId(event.id)}
                    title="Delete event"
                    className="p-1.5 rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-red-500 dark:hover:bg-zinc-800 dark:hover:text-red-400 transition-colors duration-150"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
                )}
              </div>
            )
          )
        ) : (
          <div className="text-center text-zinc-500 dark:text-zinc-400 text-sm py-4">
            No upcoming events
          </div>
        )}
      </div>

      <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-2 text-center">
        {upcomingEvents.length} events shown
      </div>
    </div>
  );
}
