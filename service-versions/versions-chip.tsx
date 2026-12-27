// The count in the title bar, only where the reader is in a place that has service versions (their project and its
// sessions): how many services have something newer; a press opens them. Nothing while all is up to date; a machine or
// image that couldn't be checked shows, so silence means up to date.
import { Button } from "@earendil-works/elanor-react";
import { idOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { PublishedWithChangesIcon, useLinks, useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { isBehind, type VersionsId, VersionsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./versions.module.css";

/** The page hold: the count of the place the address names. */
export function VersionsChip() {
	const route = useRoute();
	const target = route.kind === "target" || route.kind === "at" ? route.target : undefined;
	return target !== undefined && "workspace" in target ? <PlaceChip workspace={target.workspace} /> : null;
}

/** A count for each service versions thing living in `workspace` or above it. */
function PlaceChip({ workspace }: { readonly workspace: WorkspaceId }) {
	const things = useThings(workspace, { kind: VersionsKind });
	if (things.kind !== "ready") return null;
	return things.rows.flatMap((row) => {
		const thing = idOf(VersionsKind, row);
		return thing === undefined ? [] : [<Chip key={thing} thing={thing} workspace={workspace} />];
	});
}

const READ = ["machines"] as const;

function Chip({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: VersionsId }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const versions = useThing(VersionsKind, workspace, thing, READ);
	const machines = versions.kind === "ready" ? versions.held.data.machines : [];
	const services = machines.flatMap((machine) => machine.services);
	const behind = services.filter(isBehind).length;
	const partly = machines.some((machine) => machine.failed) || services.some(({ status }) => status === "unknown");
	if (behind === 0 && !partly) return null;
	const text = behind === 0 ? t("chipProblem") : t("chip", behind);
	const label = `${t("title")}: ${partly && behind > 0 ? t("chipPartly", text) : text}`;
	return (
		<TitleBarItem id={`archie.service-versions:${thing}`}>
			<Button
				aria-label={label}
				className={styles.chip}
				data-service-versions-chip={behind}
				hierarchy="tertiary"
				onClick={() => links.open({ kind: "thing", workspace, thing })}
				title={label}
			>
				<PublishedWithChangesIcon />
				<span>{text}</span>
			</Button>
		</TitleBarItem>
	);
}
