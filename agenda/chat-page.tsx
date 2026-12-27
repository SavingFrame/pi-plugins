// The Personal project's Chat page: a message starts a session there, whose agent can read the briefing, the mail and the
// calendars that are on for it; and the last chats.
import { Heading } from "@earendil-works/elanor-react";
import { sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ErrorLine, type ThingViewProps, useLinks, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { firstOffered, ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
import { Composer, type ComposerHandle, type ComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { asked, nextQuestion } from "./asking.ts";
import type { ChatPageKind } from "./contract.ts";
import styles from "./dashboard.module.css";
import { messages } from "./messages.ts";
import { Recent } from "./recent.tsx";

const CHILDREN = ["children"] as const;
const SHOWN = 15;

export function ChatPage({ workspace }: ThingViewProps<typeof ChatPageKind, readonly []>) {
	const { t } = useMessages(messages);
	const place = useWorkspace(workspace, CHILDREN);
	return (
		<div className={styles.scroll}>
			<div className={styles.chat} data-agenda-chat>
				<header>
					<Heading level={1} size={2}>
						{t("chat")}
					</Heading>
					<p className={styles.quiet}>{t("chatText")}</p>
				</header>
				{place.kind === "failed" && <ErrorLine text={place.error} />}
				<Start workspace={workspace} />
				{place.kind === "ready" && <Recent count={SHOWN} rows={place.held.data.children.rows} />}
			</div>
		</div>
	);
}

const NO_READ = [] as const;

function Start({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const place = useWorkspace(workspace, NO_READ);
	const nearest = useNearestDefaults(workspace);
	const offered = useSessionModels(workspace, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const [picked, setPicked] = useState<ModelChoice>();
	const model = picked ?? (nearest.kind === "ready" ? nearest.defaults?.model : undefined) ?? firstOffered(models);
	const [about] = useState(nextQuestion);
	useEffect(asked, []);
	const filled = useRef(false);
	const composer = useCallback(
		(handle: ComposerHandle | null) => {
			if (handle === null || filled.current || about === undefined) return;
			filled.current = true;
			handle.fill(about.words);
		},
		[about],
	);
	const where = useMemo(() => ({ workspace }), [workspace]);
	const footer = useMemo(
		() => (
			<ModelPicker
				addProvidersAt={workspace}
				models={models}
				onChange={setPicked}
				value={model ?? null}
				variant="ghost"
			/>
		),
		[workspace, models, model],
	);
	const send: ComposerProps["send"] = async (_parts, _how, context, handOver) => {
		const make = place.kind === "ready" ? place.held.can.make : undefined;
		if (make === undefined || nearest.kind !== "ready") throw new Error(t("cantAsk"));
		if (model === null || model === undefined) throw new Error(t("noModel"));
		const input = {
			model,
			nameFromFirstMessage: true,
			// Never shared against the defaults the person reads, as the start composer has it.
			...(nearest.defaults?.shared === false ? { shared: false } : {}),
		};
		const made = await make.makeWorkspace({ kind: SessionWorkspace.name, name: t("askName"), input }, context);
		const session = sessionOf(made.workspace);
		handOver?.(session);
		links.open({ kind: "workspace", workspace: session });
	};
	return (
		<Composer
			draft={about === undefined ? `agenda-chat/${workspace}` : `agenda-ask/${about.key}`}
			footer={footer}
			location={null}
			ref={composer}
			send={send}
			where={where}
		/>
	);
}
