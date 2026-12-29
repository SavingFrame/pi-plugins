// The time, moving on every half minute, so sessions leave Active without anything else changing.
import { useEffect, useState } from "react";

export function useNow(): number {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const tick = () => setNow(Date.now());
		const timer = setInterval(tick, 30_000);
		// Timers stop while a device sleeps.
		document.addEventListener("visibilitychange", tick);
		return () => {
			clearInterval(timer);
			document.removeEventListener("visibilitychange", tick);
		};
	}, []);
	return now;
}
