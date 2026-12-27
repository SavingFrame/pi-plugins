// The push service worker, as plain script: it shows each push and opens its page on a tap. It handles no fetch, so
// Pi's own service worker is as before.
export const WORKER_SCRIPT = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
	const { title, body, path } = event.data.json();
	event.waitUntil(self.registration.showNotification(title, {
		body, icon: "/icons/icon-192.png", data: { path },
	}));
});
self.addEventListener("notificationclick", (event) => {
	event.notification.close();
	event.waitUntil(self.clients.openWindow(new URL(event.notification.data.path, self.location.origin).href));
});
`;
