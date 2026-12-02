import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

export async function enableNativeNotifications() {
  if (!isNativeApp()) {
    return false;
  }

  let permission = await LocalNotifications.checkPermissions();

  if (permission.display !== 'granted') {
    permission = await LocalNotifications.requestPermissions();
  }

  if (permission.display !== 'granted') {
    throw new Error('Notification permission was not granted.');
  }

  if (Capacitor.getPlatform() === 'android') {
    await LocalNotifications.createChannel({
      id: 'smartmed-reminders',
      name: 'Medicine Reminders',
      description: 'SmartMed scheduled medicine reminders',
      importance: 5,
      visibility: 0,
      vibration: true
    });
  }

  return true;
}

export async function sendTestNotification() {
  const enabled = await enableNativeNotifications();

  if (!enabled) {
    throw new Error('Open SmartMed on Android or iOS.');
  }

  await LocalNotifications.schedule({
    notifications: [
      {
        id: 999999,
        title: 'SmartMed - Medicine Reminder',
        body: 'This is your SmartMed test reminder.',
        schedule: {
          at: new Date(Date.now() + 15000),
          allowWhileIdle: true
        },
        channelId: 'smartmed-reminders'
      }
    ]
  });
}
const REMINDER_ID_START = 100000;
const REMINDER_ID_END = 199999;

export async function cancelMedicineNotifications() {
  if (!isNativeApp()) return;

  const pending = await LocalNotifications.getPending();

  const reminders = pending.notifications.filter(
    n => n.id >= REMINDER_ID_START &&
         n.id <= REMINDER_ID_END
  );

  if (reminders.length) {
    await LocalNotifications.cancel({
      notifications: reminders.map(n => ({ id: n.id }))
    });
  }
}

export async function syncMedicineNotifications(
  schedules,
  medications
) {
  if (!isNativeApp()) return 0;

  await enableNativeNotifications();

  const notifications = [];

  for (const schedule of schedules) {
    if (!schedule.enabled) continue;

    const medicine = medications.find(
      m => m._id === schedule.medicationId
    );

    if (!medicine) continue;

    const time = String(schedule.time || '');

    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      continue;
    }

    const [hour, minute] = time.split(':').map(Number);

    notifications.push({
      id: REMINDER_ID_START + notifications.length,
      title: 'SmartMed - Medicine Reminder',
      body: `Your ${schedule.slot || 'scheduled'} medicine reminder is due. Check SmartMed.`,
      schedule: {
        on: {
          hour,
          minute
        },
        allowWhileIdle: true
      },
      channelId: 'smartmed-reminders'
    });
  }

  await cancelMedicineNotifications();

  if (notifications.length) {
    await LocalNotifications.schedule({
      notifications
    });
  }

  return notifications.length;
}
