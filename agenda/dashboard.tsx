// The Personal project's dashboard, for reading only: the daily briefing as cards, today's events, and what is coming up.
import { Heading, IconButton, Text } from "@earendil-works/elanor-react";
import type { ChildRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	Menu,
	MoreHorizIcon,
	useAction,
	useLinks,
	useMessages,
	useSheet,
	useThings,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { Cards, eventOf, type Opened, Soon, Source } from "./briefing.tsx";
import { type Checked, Runs, type Shown } from "./briefing-contract.ts";
import { type CalendarEvent, CalendarPageKind, ChatPageKind } from "./contract.ts";
import styles from "./dashboard.module.css";
import { dayAt } from "./days.ts";
import { MailPageKind } from "./mail-contract.ts";
import { messages } from "./messages.ts";
import { Today } from "./today.tsx";
import { type HeldAgenda, useAgenda, useNow, useOwner } from "./use-agenda.ts";
import { type HeldBriefings, useBriefing, useBriefings } from "./use-briefing.ts";

/** What the dashboard reads of its project: what is below it. */
export const CHILDREN = ["children"] as const;

const SOURCE = "source";

export function Dashboard({ workspace, held }: WorkspaceViewProps<typeof CHILDREN>) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const agenda = useAgenda();
	const briefings = useBriefings();
	const now = useNow();
	const failed = agenda.kind === "failed" ? agenda.error : briefings.kind === "failed" ? briefings.error : undefined;
	const connected = agenda.kind === "ready" && agenda.held.data.accounts.length > 0;
	return (
		<div className={styles.scroll}>
			<div className={styles.page} data-agenda-dashboard>
				{owner && connected && briefings.kind === "ready" ? (
					<Day
						agenda={agenda.held}
						held={briefings.held}
						now={now}
						rows={held.data.children.rows}
						workspace={workspace}
					/>
				) : (
					<>
						<Heading level={1} size={2}>
							{t("day", now)}
						</Heading>
						{!owner ? (
							<Text>{t("ownersOnly")}</Text>
						) : failed !== undefined ? (
							<ErrorLine text={failed} />
						) : (
							<Text>{t(agenda.kind === "ready" && !connected ? "connectFirst" : "loading")}</Text>
						)}
					</>
				)}
			</div>
		</div>
	);
}

type DayProps = {
	readonly agenda: HeldAgenda;
	readonly held: HeldBriefings;
	readonly now: number;
	readonly rows: readonly ChildRow[];
	readonly workspace: WorkspaceId;
};

function Day({ agenda, held, now, rows, workspace }: DayProps) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const sheet = useSheet();
	const [opened, setOpened] = useState<Opened>();
	const open = (next: Opened) => {
		const show = (event?: CalendarEvent) => {
			setOpened(event === undefined ? next : { ...next, event });
			sheet.open(SOURCE);
		};
		const ref = next.line?.thread === null ? next.line.event : null;
		if (ref === null) return show();
		action.run(async (ctx) => {
			const event = await eventOf(agenda, ref, ctx);
			if (event === undefined) throw new Error(t("eventGone"));
			show(event);
		});
	};
	const { value, error } = useBriefing(held);
	const state = stateOf(held.data.checked, value);
	return (
		<>
			<header className={styles.head}>
				<Heading level={1} size={2}>
					{t("day", now)}
				</Heading>
				<Links
					onWrite={() => action.run((ctx) => held.plain.write({}, ctx))}
					rows={rows}
					workspace={workspace}
					writable={state !== "writing" && !action.pending}
				/>
			</header>
			{value === undefined && error === undefined && <p className={styles.quiet}>{t("loading")}</p>}
			{value && <p className={styles.headline}>{value.headline}</p>}
			{value === null && state !== "writing" && <p className={styles.headline}>{t("noBriefing")}</p>}
			{state !== undefined && (
				<output className={`${styles.quiet} ${styles.state}`}>
					{state === "writing" && <WorkingMark working />}
					{t(state === "writing" ? "writing" : state === "left" ? "briefingLate" : "briefingOff")}
				</output>
			)}
			<ErrorLine text={action.error ?? error} />
			<div className={styles.grid}>
				<div className={styles.column}>
					{value && (
						<Cards agenda={agenda} now={now} onOpen={open} shown={value} workspace={workspace} held={held} />
					)}
				</div>
				<div className={styles.column}>
					<Today agenda={agenda} now={now} onOpen={(event) => open({ event })} />
					{value && <Soon agenda={agenda} now={now} onOpen={open} shown={value} />}
				</div>
			</div>
			{value && (
				<p className={styles.quiet}>
					{t(
						"writtenAt",
						value.at >= dayAt(now) ? t("clock", value.at) : `${t("day", value.at)}, ${t("clock", value.at)}`,
					)}
				</p>
			)}
			{sheet.isOpen(SOURCE) && opened !== undefined && (
				<Source agenda={agenda} held={held} onClose={() => sheet.close()} opened={opened} workspace={workspace} />
			)}
		</>
	);
}

/** What is to say of the last run, `undefined` once its briefing is there. */
function stateOf(checked: Checked | null, value: Shown | null | undefined): "writing" | "left" | "off" | undefined {
	if (checked === null || value === undefined || (value !== null && value.at >= checked.at)) return undefined;
	if (checked.result === "started" || checked.result === "working") return "writing";
	return checked.result === "written" ? undefined : checked.result;
}

/** The ways to the project's own pages, and the rarer things behind ⋯. */
function Links({
	workspace,
	rows,
	writable,
	onWrite,
}: Pick<DayProps, "workspace" | "rows"> & { readonly writable: boolean; readonly onWrite: () => void }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const pages = [
		{ hold: useThings(workspace, { kind: MailPageKind }), name: t("mail") },
		{ hold: useThings(workspace, { kind: CalendarPageKind }), name: t("title") },
		{ hold: useThings(workspace, { kind: ChatPageKind }), name: t("chat") },
	];
	const project = rows.find((row) => row.kind === Runs.name);
	return (
		<nav className={styles.links}>
			{pages.map(({ hold, name }) => {
				const page = hold.kind === "ready" ? hold.rows[0] : undefined;
				if (page === undefined) return null;
				return (
					<a className={styles.link} href={links.href({ kind: "thing", workspace, thing: page.thing })} key={name}>
						{name}
					</a>
				);
			})}
			<Menu.Root>
				<Menu.Trigger render={<IconButton aria-label={t("moreMenu")} density="default" />}>
					<MoreHorizIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							<Menu.Item disabled={!writable} onClick={onWrite}>
								{t("writeAgain")}
							</Menu.Item>
							{project !== undefined && (
								<Menu.Item onClick={() => links.open({ kind: "workspace", workspace: project.workspace })}>
									{t("openBriefings")}
								</Menu.Item>
							)}
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</nav>
	);
}
