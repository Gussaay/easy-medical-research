// Reminders when a project stalls. On Android the app schedules a local
// notification for STALL_DAYS after the researcher last moved on a project,
// and moves it each time they come back. Nothing leaves the phone. On the web
// the reminder is the card on Home and the nudge on the project page.
import { STALL_DAYS, reminderId } from './nudge.js';

const DAY = 24 * 3600 * 1000;

async function plugin() {
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return null;
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    return LocalNotifications;
  } catch { return null; }
}

/** True on the Android app, where a reminder can reach the phone. */
export async function canRemind() {
  return Boolean(await plugin());
}

/** Asks for permission to show reminders. Returns true when granted. */
export async function allowReminders() {
  const ln = await plugin();
  if (!ln) return false;
  try {
    const now = await ln.checkPermissions();
    if (now.display === 'granted') return true;
    return (await ln.requestPermissions()).display === 'granted';
  } catch { return false; }
}

/**
 * Sets this project's reminder for STALL_DAYS from now, replacing any earlier
 * one. title and body are already in the researcher's language.
 */
export async function remindLater(projectId, { title, body, days = STALL_DAYS } = {}) {
  const ln = await plugin();
  if (!ln) return false;
  const id = reminderId(projectId);
  try {
    if ((await ln.checkPermissions()).display !== 'granted') return false;
    await ln.cancel({ notifications: [{ id }] });
    const at = new Date(Date.now() + days * DAY);
    at.setHours(18, 0, 0, 0); // early evening, after clinic
    await ln.schedule({ notifications: [{ id, title, body, schedule: { at, allowWhileIdle: true }, extra: { projectId } }] });
    return true;
  } catch { return false; }
}

/** Removes a project's reminder. */
export async function cancelReminder(projectId) {
  const ln = await plugin();
  if (!ln) return;
  try { await ln.cancel({ notifications: [{ id: reminderId(projectId) }] }); } catch { /* none set */ }
}

/** Opens the project when its reminder is tapped. Call once at start. */
export async function listenForReminderTaps() {
  const ln = await plugin();
  if (!ln) return;
  try {
    await ln.addListener('localNotificationActionPerformed', (e) => {
      const id = e?.notification?.extra?.projectId;
      if (id) window.location.hash = `#/project/${id}`;
    });
  } catch { /* not available */ }
}
