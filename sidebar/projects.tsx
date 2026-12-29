// The projects with their latest sessions, the sessions in no project, and the root's apps.
import { Button, IconButton, SideNavigation, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { AddIcon, ErrorLine, useLinks, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type HeldLevel,
	type LevelAnswer,
	type RailModel,
	type RailRow,
	RailRowView,
} from "@earendil-works/pi-roam/v1/web/coding";
import { type CSSProperties, type MouseEvent, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { fullNames, splitEmoji } from "./badge.tsx";
import { messages } from "./messages.ts";
import { Section } from "./section.tsx";
import styles from "./sidebar.module.css";
import { LATEST, shownOf, stateOf } from "./status.ts";
import type { Asking } from "./use-asking.ts";

type Place = Extract<RailRow, { readonly kind: "workspace" }>;
type Shared = { readonly model: RailModel; readonly asking: Asking; readonly now: number };
/** Tells the list when a project was last active, which only the project's own level knows. */
type Tell = (project: WorkspaceId, touchedAt: number) => void;

/** A project without activity for this long is drawn quieter. */
const QUIET = 14 * 24 * 60 * 60_000;

/** The root's projects, sessions and apps, in that order. */
export function Browse(shared: Shared) {
	const { t } = useMessages(messages);
	const { model } = shared;
	const answer = model.source.useLevel(model.root, model.rootPath);
	return (
		<div className={styles.browse} data-coding-places={model.root}>
			<Answered answer={answer}>
				{(held) => {
					const { places, sessions } = model.level(held);
					return (
						<>
							{places.length === 0 ? null : (
								<Section title={t("projects")}>
									<Places {...shared} rows={places} />
								</Section>
							)}
							{sessions.length === 0 ? null : (
								<Section title={t("loose")}>
									<SideNavigation.Root>
										<SideNavigation.List>
											<Sessions {...shared} open rows={sessions} />
										</SideNavigation.List>
									</SideNavigation.Root>
								</Section>
							)}
							{held.present && model.thingsShown !== "none" ? (
								<Content model={model} path={model.rootPath} title={t("apps")} />
							) : null}
						</>
					);
				}}
			</Answered>
		</div>
	);
}

/** A level once it is there; until then nothing, or why not. */
function Answered({
	answer,
	children,
}: {
	readonly answer: LevelAnswer<HeldLevel>;
	readonly children: (held: HeldLevel) => ReactNode;
}) {
	const { t } = useMessages(messages);
	if (answer.kind === "loading") return null;
	if (answer.kind === "unavailable") return <Text className={styles.note}>{answer.why ?? t("notAvailable")}</Text>;
	if (answer.kind === "failed") return <ErrorLine text={answer.error} />;
	return children(answer.value);
}

/** Projects, the last active first; `tell` passes the newest of them on to the project around them. */
function Places({ rows, tell, ...shared }: Shared & { readonly rows: readonly RailRow[]; readonly tell?: Tell }) {
	const [touched, setTouched] = useState<ReadonlyMap<WorkspaceId, number>>(new Map());
	const told = useCallback<Tell>((project, at) => {
		setTouched((before) => (before.get(project) === at ? before : new Map(before).set(project, at)));
	}, []);
	const at = ({ workspace }: RailRow) => touched.get(workspace) ?? 0;
	// The model gives them by name, which stays the order among those never active.
	const sorted = [...rows].sort((a, b) => at(b) - at(a));
	const newest = Math.max(0, ...rows.map(at));
	const around = rows[0]?.path.at(-2);
	useEffect(() => {
		if (around !== undefined) tell?.(around, newest);
	}, [tell, around, newest]);
	return (
		<SideNavigation.Root>
			<SideNavigation.List>
				{sorted.map((row) =>
					row.kind !== "workspace" ? null : row.presence.kind === "present" ? (
						<PresentPlace {...shared} key={row.workspace} row={row} tell={told} />
					) : (
						<InertPlace {...shared} key={row.workspace} row={row} tell={told} />
					),
				)}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
}

type PlaceProps = Shared & { readonly row: Place; readonly tell: Tell };

function PresentPlace(props: PlaceProps) {
	const { model, row } = props;
	// Read while folded too: for its active sessions and its place in the order.
	const answer = model.source.useRowLevel(row.workspace, row.path);
	const open = model.state.useOpening(row.workspace) !== "folded";
	return <PlaceItem {...props} answer={answer} open={open} />;
}

/** A place the reader only passes through: always open, as the app draws it. */
function InertPlace(props: PlaceProps) {
	const { model, row } = props;
	return <PlaceItem {...props} answer={model.source.useLevel(row.workspace, row.path)} open />;
}

function PlaceItem({
	row,
	tell,
	answer,
	open,
	...shared
}: PlaceProps & { readonly answer: LevelAnswer<HeldLevel>; readonly open: boolean }) {
	const { t } = useMessages(messages);
	const { model, now } = shared;
	const level = answer.kind === "ready" ? model.level(answer.value) : undefined;
	const latest = level?.sessions[0];
	const [own, setOwn] = useState(0);
	const [below, setBelow] = useState(0);
	// A project's own time is its making, so a new one starts at the top.
	const newest = Math.max(own, below, touchedAt(row));
	const latestAt = latest === undefined ? 0 : touchedAt(latest);
	useEffect(() => setOwn(latestAt), [latestAt]);
	useEffect(() => tell(row.workspace, newest), [tell, row.workspace, newest]);
	const tellBelow = useCallback<Tell>((_, at) => setBelow(at), []);
	const drawn = useDrawn(row, model);
	const quiet = level !== undefined && now - newest > QUIET;
	const empty = level !== undefined && level.sessions.length + level.places.length === 0;
	// A press on a project's name folds instead of following the row's link; with a modifier key it stays a link. A place
	// with a page of its own, such as Personal's dashboard, opens it and its list; its icon folds.
	const fold = (event: MouseEvent) => {
		const plain = event.button === 0 && !(event.metaKey || event.ctrlKey || event.shiftKey || event.altKey);
		if (!plain || (event.target as Element).closest("a[data-coding-row]") === null) return;
		if (!foldsOnPress(row)) {
			if (!open) model.toggle(row.workspace, true);
			return;
		}
		event.preventDefault();
		event.stopPropagation();
		model.toggle(row.workspace, !open);
	};
	return (
		<SideNavigation.Item data-coding-item={row.workspace}>
			<div className={styles.placeRow} data-quiet={quiet ? "" : undefined} onClickCapture={fold}>
				<div className={styles.placeMain}>
					<RailRowView model={drawn.model} row={drawn.row} />
				</div>
				{row.presence.kind === "present" ? <NewChat model={model} row={row} /> : null}
			</div>
			<div
				className={styles.nested}
				style={{ "--rail-depth": row.path.length - model.rootPath.length } as CSSProperties}
			>
				{level === undefined ? (
					open ? (
						<Answered answer={answer}>{() => null}</Answered>
					) : null
				) : (
					<>
						<SideNavigation.Root>
							<SideNavigation.List>
								<Sessions {...shared} open={open} rows={level.sessions} />
							</SideNavigation.List>
						</SideNavigation.Root>
						{level.places.length > 0 ? (
							// Mounted while folded too, so a project inside counts for this one's place in the order.
							<div hidden={!open}>
								<Places {...shared} rows={level.places} tell={tellBelow} />
							</div>
						) : null}
						{open && empty ? <Text className={styles.note}>{t("noChats")}</Text> : null}
						{open && row.presence.kind === "present" && model.thingsShown !== "none" ? (
							<Content model={model} path={row.path} />
						) : null}
					</>
				)}
			</div>
		</SideNavigation.Item>
	);
}

/** A project's own page is only the start screen, which "+" opens; any other kind of place has a page to see. */
const foldsOnPress = (row: Place) => row.workspaceKind === Project.name;

const touchedAt = (row: RailRow) =>
	row.kind === "workspace" && row.presence.kind === "present" ? row.presence.touchedAt : 0;

/**
 * The project's row as the app's `RailRowView` gets it: its name is without the emoji its badge shows. Everything else, its menu above all, still reads the row itself.
 */
function useDrawn(row: Place, model: RailModel) {
	const shown = useMemo(() => {
		const { emoji, rest } = splitEmoji(row.name);
		if (emoji === undefined) return row;
		const without = { ...row, name: rest };
		fullNames.set(without, row.name);
		return without;
	}, [row]);
	const { menus } = model;
	const ownMenus = useMemo<RailModel["menus"]>(
		() => ({ ...menus, levelsOf: () => menus.levelsOf(row), menu: (_, levels) => menus.menu(row, levels) }),
		[menus, row],
	);
	const drawnModel = useMemo<RailModel>(
		() => ({
			...model,
			menus: ownMenus,
			linkOf: () => model.linkOf(row),
			// A press that folds has no screen to read ahead for.
			press: (_, preHold) => {
				if (!foldsOnPress(row)) model.press(row, preHold);
			},
			mentionOf: () => model.mentionOf(row),
		}),
		[model, ownMenus, row],
	);
	return { row: shown, model: drawnModel };
}

/** Starts a chat in the place, on the coding app's start screen (`~new/<place>`): its own page may be another. */
function NewChat({ row, model }: { readonly row: Place; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const facts = model.source.useFacts(row.workspace);
	if (facts.kind !== "ready" || !facts.value.makes.includes(SessionWorkspace.name)) return null;
	const label = t("newChat", row.name);
	return (
		<IconButton
			aria-label={label}
			className={styles.newChat}
			data-sidebar-new-chat={row.workspace}
			density="compact"
			hierarchy="tertiary"
			onClick={() =>
				links.open({ kind: "workspace", workspace: model.root }, { kind: "piece", piece: ["~new", row.workspace] })
			}
			title={label}
		>
			<AddIcon />
		</IconButton>
	);
}

/** Sessions, newest first: the active ones, and in an open list the latest few or all of them. */
function Sessions({
	rows,
	open,
	model,
	asking,
	now,
}: Shared & { readonly rows: readonly RailRow[]; readonly open: boolean }) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(false);
	const isActive = (row: RailRow) =>
		row.kind === "workspace" &&
		row.presence.kind === "present" &&
		stateOf(row.presence, asking.has(row.workspace), now) !== undefined;
	const latest = shownOf(rows, isActive, open ? "latest" : "folded");
	const shown = open && all ? rows : latest;
	return (
		<>
			{shown.map((row) => (
				<SideNavigation.Item data-coding-item={row.workspace} key={row.workspace}>
					<RailRowView model={model} row={row} />
				</SideNavigation.Item>
			))}
			{open && rows.length > LATEST && rows.length > latest.length ? (
				<SideNavigation.Item>
					<Button className={styles.more} hierarchy="tertiary" onClick={() => setAll(!all)}>
						{all ? t("showLess") : t("showAll", rows.length)}
					</Button>
				</SideNavigation.Item>
			) : null}
		</>
	);
}

/** A place's things with a page of their own: at the root the apps, in a project its documents and boards. */
function Content({
	path,
	model,
	title,
}: {
	readonly path: readonly WorkspaceId[];
	readonly model: RailModel;
	readonly title?: string;
}) {
	const workspace = path.at(-1) ?? model.root;
	const things = model.things(workspace, path, model.source.useThings(workspace), model.source.useGrouping());
	if (things.kind === "failed") return <ErrorLine text={things.error} />;
	if (things.kind === "loading" || things.content.length === 0) return null;
	const rows = (
		<SideNavigation.Root>
			<SideNavigation.List>
				{things.content.map((row) => (
					<SideNavigation.Item data-coding-item={row.thing} key={row.thing}>
						<RailRowView model={model} row={row} />
					</SideNavigation.Item>
				))}
			</SideNavigation.List>
		</SideNavigation.Root>
	);
	return title === undefined ? rows : <Section title={title}>{rows}</Section>;
}
