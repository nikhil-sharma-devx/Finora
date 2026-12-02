import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect } from 'react';

/** Notification data: `url` is the screen to open when it's tapped (e.g. "/monthly-review"). */
export interface NotificationLink {
  url?: string;
}

/** An action button that only dismisses the notification (e.g. "Nothing today"). */
export const DISMISS_ACTION = 'dismiss';

function open(response: Notifications.NotificationResponse | null | undefined) {
  if (!response || response.actionIdentifier === DISMISS_ACTION) return;
  const url = (response.notification.request.content.data as NotificationLink | undefined)?.url;
  // Only screens inside the app.
  if (typeof url === 'string' && url.startsWith('/')) router.push(url as Href);
}

/** Opens the screen a tapped notification points to: when the app is running, and when the tap started it. */
export function NotificationRouter() {
  const last = Notifications.useLastNotificationResponse();
  useEffect(() => {
    open(last);
  }, [last]);
  return null;
}
