// The Active section: sessions of every project that need the reader, work, or had a message lately.
import { Button, SideNavigation } from "@earendil-works/elanor-react";
import type { SelectionRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, useAction, useMessages, useSelection } from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { createContext, memo, useContext, useEffect, useMemo, useState } from "react";
import { Badge, splitEmoji } from "./badge.tsx";
import { ActiveSessions } from "./contract.ts";
import { messages } from "./messages.ts";
import { sidebarPlugin } from "./plugin.ts";
import { Section } from "./section.tsx";
import styles from "./sidebar.module.css";
import { byUrgency, type State, stateOf } from "./status.ts";
import type { Asking } from "./use-asking.ts";

type Row = SelectionRow<WorkspaceId>;

/** The list's own screen, so moving about in the app opens no new list. */
const SCREEN = sidebarPlugin.id("rail");

export function Active({
	model,
	asking,
	now,
}: {
	readonly model: RailModel;
	readonly asking: Asking;
	readonly now: number;
}) {
	const { t } = useMessages(messages);
	const list = useSelection(ActiveSessions, { workspace: model.root, screen: SCREEN });
	const more = useAction();
	const rows = list.kind === "ready" ? list.rows : undefined;
	const active = (rows ?? [])
		.flatMap((row) => {
			const state = stateOf(row, asking.has(row.row), now);
			return state === undefined ? [] : [{ row, state, touchedAt: row.touchedAt }];
		})
		.sort(byUrgency);
	const left = useLeft(rows, new Set(active.map(({ row }) => row.row)));
	if (list.kind === "failed")
		return (
			<Section title={t("active")}>
				<ErrorLine text={list.error} />
			</Section>
		);
	if (list.kind !== "ready" || active.length + left.rows.length === 0) return null;
	return (
		<Section title={t("active")}>
			<SideNavigation.Root>
				<SideNavigation.List>
					{active.map(({ row, state }) => (
						<ActiveRow key={row.row} model={model} row={row} state={state} />
					))}
					{left.rows.map((row) => (
						<LeftRow drop={left.drop} key={row.row} model={model} row={row} />
					))}
				</SideNavigation.List>
			</SideNavigation.Root>
			{list.moreAfter ? (
				<Button className={styles.more} hierarchy="tertiary" onClick={() => void more.run(list.more)}>
					{t("more")}
				</Button>
			) : null}
			<ErrorLine text={more.error} />
		</Section>
	);
}

/**
 * The rows that just stopped being active. Opening an unread session reads it, which would take its row from under the
 * pointer, so `LeftRow` keeps it for as long as the session is on screen.
 */
function useLeft(rows: readonly Row[] | undefined, active: ReadonlySet<WorkspaceId>) {
	const [before, setBefore] = useState<readonly Row[]>([]);
	const [left, setLeft] = useState<readonly Row[]>([]);
	const current = (rows ?? []).filter(({ row }) => active.has(row));
	const same = current.length === before.length && current.every((row, at) => row === before[at]);
	if (rows !== undefined && !same) {
		setBefore(current);
		setLeft(
			[...left, ...before].filter(
				({ row }, at, all) => !active.has(row) && all.findIndex((r) => r.row === row) === at,
			),
		);
	}
	const drop = useMemo(
		() => (session: WorkspaceId) => setLeft((kept) => kept.filter(({ row }) => row !== session)),
		[],
	);
	return { rows: left, drop };
}

function LeftRow({
	row,
	model,
	drop,
}: {
	readonly row: Row;
	readonly model: RailModel;
	readonly drop: (session: WorkspaceId) => void;
}) {
	const read = useMemo<Row>(() => ({ ...row, attention: "none", marks: {} }), [row]);
	const selected = model.state.useSelected(useMemo(() => railRowOf(read), [read]));
	useEffect(() => {
		if (!selected) drop(row.row);
	}, [selected, drop, row.row]);
	return selected ? <ActiveRow model={model} row={read} state="recent" /> : null;
}

/** The project an active row's badge is for, which the app's row doesn't pass on to its icon. */
const ProjectName = createContext<string | undefined>(undefined);

/** A session in two lines: the app's own row with its project's badge in front, then the project and what it is at. */
const ActiveRow = memo(function ActiveRow({
	row,
	state,
	model,
}: {
	readonly row: Row;
	readonly state: State;
	readonly model: RailModel;
}) {
	const { t } = useMessages(messages);
	const railRow = useMemo(() => railRowOf(row), [row]);
	const parent = model.source.useName(row.parent);
	const loose = row.parent === model.root;
	const project = !loose && parent.kind === "ready" ? parent.value : undefined;
	const drawn = useMemo<RailModel>(
		() => ({
			...model,
			look: (of) => {
				const look = model.look(of);
				// A session in no project keeps its kind's icon, so the names still line up.
				return { ...look, lead: "icon", icon: loose ? look.icon : { kind: "row", component: ProjectLead } };
			},
		}),
		[model, loose],
	);
	return (
		<SideNavigation.Item data-coding-item={row.row}>
			<div className={styles.activeRow} data-sidebar-active={state}>
				<ProjectName.Provider value={project}>
					<RailRowView model={drawn} row={railRow} />
				</ProjectName.Provider>
				<div className={styles.about}>
					<span className={styles.project}>
						{loose ? t("loose") : project === undefined ? "" : splitEmoji(project).rest}
					</span>
					{state === "recent" ? null : (
						<span className={styles.state} data-state={state}>
							{t(state)}
						</span>
					)}
				</div>
			</div>
		</SideNavigation.Item>
	);
});

function ProjectLead() {
	const project = useContext(ProjectName);
	return project === undefined ? null : <Badge name={project} />;
}

function railRowOf(row: Row): RailRow {
	const { touchedAt, attention, summary, marks } = row;
	return {
		kind: "workspace",
		workspace: row.row,
		workspaceKind: row.kind,
		name: row.name,
		path: [row.parent, row.row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		access: undefined,
	};
}
