// The sessions with a request the reader can answer now, read again whenever their request inbox changes.
// After `use-waiting.ts` of dbachelder's pi-roam-threads (MIT).
import { type RequestId, RequestInbox, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";

export type Asking = ReadonlySet<WorkspaceId>;
const NONE: Asking = new Set();

export function useAsking(): Asking {
	const hold = useHeld(RequestInbox, {}, ["revision"]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asking, setAsking] = useState(NONE);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a new revision is what asks for a new read
	useEffect(() => {
		if (held === undefined) return;
		let current = true;
		void overlap(async (ctx) => {
			const sessions = new Set<WorkspaceId>();
			let after: RequestId | undefined;
			do {
				const page = await held.plain.actionablePage(
					{ limit: 100, ...(after === undefined ? {} : { after }) },
					ctx,
				);
				for (const { conversation, workspace } of page.rows)
					sessions.add((conversation?.session ?? workspace) as WorkspaceId);
				after = page.next;
			} while (after !== undefined && current);
			return sessions;
		}).then((read) => {
			if (current && read.kind === "done") setAsking(read.value);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return asking;
}
