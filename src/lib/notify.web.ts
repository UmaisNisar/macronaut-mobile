/**
 * The browser build books nothing: it is a test harness, and the website has
 * its own web-push reminders. The setting itself still saves.
 */

export const notificationsSupported = false;

export async function canNotify(): Promise<boolean> {
  return false;
}

export async function askToNotify(): Promise<boolean> {
  return false;
}

export async function bookReminders(_times: Date[], _message: { title: string; body: string }): Promise<void> {}

export async function confirm(_title: string, _body: string): Promise<void> {}
