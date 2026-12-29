// The coding app's sidebar: New and Search, the active sessions, pins, projects, apps, then what else plugins add.
import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import type { KindName, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	AddThing,
	Menu,
	MoreHorizIcon,
	useLinks,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import type { CodingRailSection, RailModel } from "@earendil-works/pi-roam/v1/web/coding";
import { useCallback, useMemo, useState } from "react";
import { Active } from "./active.tsx";
import { messages } from "./messages.ts";
import { Browse } from "./projects.tsx";
import { Section } from "./section.tsx";
import styles from "./sidebar.module.css";
import { useAsking } from "./use-asking.ts";
import { useEdgeSwipe } from "./use-edge-swipe.ts";
import { useNow } from "./use-now.ts";

/** The coding app's own project tree, which this sidebar draws itself. */
const TREE = "pi.coding.places";

export function SidebarRail({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const { root, sections } = model;
	const asking = useAsking();
	const now = useNow();
	useEdgeSwipe();
	const tree = sections.find(({ part }) => part === TREE);
	const draw = (section: CodingRailSection) => <Other key={section.part} model={model} section={section} />;
	const others = sections.filter(({ slot, part }) => slot === "body" && part !== TREE);
	const place = tree?.order ?? 50;
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={root}>
			<Stack align="stretch" className={styles.actions} data-coding-rail-actions="">
				<New model={model} />
				{sections
					.filter(({ slot }) => slot === "header")
					.map(({ part, component: Header }) => (
						<Header key={part} model={model} root={root} />
					))}
			</Stack>
			<div className={styles.browse} data-coding-browse="">
				<Active asking={asking} model={model} now={now} />
				{others.filter(({ order }) => order < place).map(draw)}
				{/* With all things shown, the app's own tree: only it draws the configuration. */}
				{model.thingsShown === "all" && tree !== undefined ? (
					draw(tree)
				) : (
					<Browse asking={asking} model={model} now={now} />
				)}
				{others.filter(({ order }) => order >= place).map(draw)}
			</div>
		</nav>
	);
}

/** A section of the coding app's or another plugin's. */
function Other({ section, model }: { readonly section: CodingRailSection; readonly model: RailModel }) {
	const text = useMessageText();
	const { title, component: Body } = section;
	const body = <Body model={model} root={model.root} />;
	return title === undefined ? body : <Section title={text(title)}>{body}</Section>;
}

/** "+ New": a chat in no project; its ⋯ makes a project or anything else. */
function New({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const { root } = model;
	const links = useLinks();
	const answer = model.source.useFacts(root);
	const facts = answer.kind === "ready" ? answer.value : undefined;
	const [adding, setAdding] = useState<{ readonly kind?: KindName }>();
	// The start screen has no public link: `~new/<place>` is the coding app's own address for it.
	const start = useCallback(
		(place: WorkspaceId) =>
			links.open({ kind: "workspace", workspace: root }, { kind: "piece", piece: ["~new", place] }),
		[links, root],
	);
	const instead = useMemo(
		() => new Map<KindName, (place: WorkspaceId) => void>([[SessionWorkspace.name, start]]),
		[start],
	);
	if (facts === undefined || !model.offersAny(facts)) return null;
	const chats = facts.makes.includes(SessionWorkspace.name);
	return (
		<Stack align="center" className={styles.new} direction="row">
			<Button
				className={styles.newButton}
				data-coding-new=""
				hierarchy="tertiary"
				iconStart={<AddIcon />}
				onClick={() => (chats ? start(root) : setAdding({}))}
			>
				{t("new")}
			</Button>
			<Menu.Root>
				<Menu.Trigger
					render={
						<IconButton
							aria-label={t("newMore")}
							data-coding-new-more=""
							density="compact"
							hierarchy="tertiary"
						/>
					}
				>
					<MoreHorizIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end" sideOffset={4}>
						<Menu.Popup>
							{facts.makes.includes(Project.name) ? (
								<Menu.Item closeOnClick icon={<AddIcon />} onClick={() => setAdding({ kind: Project.name })}>
									{t("newProject")}
								</Menu.Item>
							) : null}
							<Menu.Item closeOnClick icon={<AddIcon />} onClick={() => setAdding({})}>
								{t("newAny")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			{adding === undefined ? null : (
				<AddThing
					instead={instead}
					onAdded={() => setAdding(undefined)}
					onClose={() => setAdding(undefined)}
					opens
					start={adding.kind === undefined ? undefined : { kind: adding.kind }}
					workspace={root}
				/>
			)}
		</Stack>
	);
}
