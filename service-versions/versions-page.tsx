// The service versions view: per machine its services, the ones with something newer first.
import { Button, Chip, Container, Heading, Link, Table, Text } from "@earendil-works/elanor-react";
import { ErrorLine, RefreshIcon, type ThingViewProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type Build, isBehind, type Machine, type Service, type VersionsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./versions.module.css";

/** What the view reads. */
export const VERSIONS_READ = ["names", "machines", "checking"] as const;

export function VersionsPage({ held }: ThingViewProps<typeof VersionsKind, typeof VERSIONS_READ>) {
	const { t } = useMessages(messages);
	const { names, machines, checking } = held.data;
	const mayCheck = held.can.check;
	const action = useAction(held);
	const services = machines.flatMap((machine) => machine.services);
	return (
		<Container>
			<div className={styles.page}>
				<header className={styles.head}>
					<div>
						<Heading level={1}>{t("title")}</Heading>
						{services.length > 0 && (
							<p className={styles.quiet}>{t("summary", services.filter(isBehind).length, services.length)}</p>
						)}
					</div>
					{mayCheck !== undefined && names.length > 0 && (
						<Button
							hierarchy="secondary"
							onClick={() => action.run((ctx) => mayCheck.checkNow(ctx))}
							pending={checking || action.pending}
						>
							<RefreshIcon />
							{t("check")}
						</Button>
					)}
				</header>
				<ErrorLine text={action.error} />
				{names.length === 0 ? <Text>{t("noMachines")}</Text> : machines.length === 0 && <Text>{t("loading")}</Text>}
				{machines.map((machine) => (
					<MachineServices key={machine.name} machine={machine} />
				))}
			</div>
		</Container>
	);
}

function MachineServices({ machine }: { readonly machine: Machine }) {
	const { t } = useMessages(messages);
	const { name, services, checkedAt, failed } = machine;
	const sorted = services.toSorted((a, b) => Number(isBehind(b)) - Number(isBehind(a)));
	return (
		<section className={styles.machine} data-machine={name}>
			<div className={styles.head}>
				<Heading level={2}>{name}</Heading>
				{checkedAt !== null && <span className={styles.quiet}>{t("checkedAt", checkedAt)}</span>}
			</div>
			{failed && (
				<output className={styles.problem}>
					{t("unreachable")} {services.length > 0 && t("stale")}
				</output>
			)}
			{services.length === 0 ? (
				!failed && <Text>{t("empty")}</Text>
			) : (
				<Table.Container>
					<Table.Root>
						<Table.Head>
							<Table.Row>
								<Table.HeaderCell>{t("service")}</Table.HeaderCell>
								<Table.HeaderCell>{t("running")}</Table.HeaderCell>
								<Table.HeaderCell>{t("available")}</Table.HeaderCell>
								<Table.HeaderCell measure="nowrap">{t("state")}</Table.HeaderCell>
							</Table.Row>
						</Table.Head>
						<Table.Body>
							{sorted.map((service) => (
								<ServiceRow key={service.name} service={service} />
							))}
						</Table.Body>
					</Table.Root>
				</Table.Container>
			)}
		</section>
	);
}

function ServiceRow({ service }: { readonly service: Service }) {
	const { t } = useMessages(messages);
	const { name, image, tag, running, status, available, release, notes } = service;
	return (
		<Table.Row data-service={name} data-status={status}>
			<Table.Cell>
				<div className={styles.stack}>
					<Table.CellPrimary>{name}</Table.CellPrimary>
					<Table.CellSecondary className={styles.image}>{image}</Table.CellSecondary>
				</div>
			</Table.Cell>
			<Table.Cell>
				<BuildText build={running} />
			</Table.Cell>
			<Table.Cell>
				<div className={styles.stack}>
					{available !== null && <BuildText build={available} />}
					{release !== null && (
						<>
							<Link href={release.url} rel="noreferrer" target="_blank">
								{release.version}
							</Link>
							<Table.CellSecondary>{t("beyond", tag)}</Table.CellSecondary>
						</>
					)}
					{status === "pinned" && <Table.CellSecondary>{t("pinnedWhy")}</Table.CellSecondary>}
					{status === "update" && notes !== "" && (
						<Link href={notes} rel="noreferrer" target="_blank" variant="inherit">
							{t("notes")}
						</Link>
					)}
				</div>
			</Table.Cell>
			<Table.Cell measure="nowrap">
				<div className={styles.stack}>
					{(status !== "current" || release === null) && (
						<Chip.Root semantic={SEMANTIC[status]} variant="soft">
							<Chip.Label>{t(status)}</Chip.Label>
						</Chip.Root>
					)}
					{release !== null && (
						<Chip.Root semantic="warning" variant="soft">
							<Chip.Label>{t("newRelease")}</Chip.Label>
						</Chip.Root>
					)}
				</div>
			</Table.Cell>
		</Table.Row>
	);
}

const SEMANTIC = { current: "positive", update: "warning", pinned: "neutral", unknown: "negative" } as const;

/** An image's version over its build date: a rebuilt image keeps its version, so the date tells them apart. */
function BuildText({ build }: { readonly build: Build }) {
	const { t } = useMessages(messages);
	const built = build.builtAt === null ? undefined : t("built", build.builtAt);
	return (
		<div className={styles.stack}>
			<span>{build.version || built || t("noVersion")}</span>
			{build.version !== "" && built !== undefined && <Table.CellSecondary>{built}</Table.CellSecondary>}
		</div>
	);
}
