// Notifications under Your settings: turns them on for this device, and sends a test.
import { Button, Container, Heading, Stack, Text } from "@earendil-works/elanor-react";
import {
	ConfirmPopover,
	ErrorLine,
	type Held,
	PickRow,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { DELAYS, type MyDevice, type MyPush } from "./own.ts";
import { usePush } from "./use-push.ts";

/** The same as a page: the Notifications item's view. */
export function PushPage() {
	const { t } = useMessages(messages);
	return (
		<Container>
			<Stack gap="medium">
				<Heading level={1} size={2}>
					{t("title")}
				</Heading>
				<PushSection />
			</Stack>
		</Container>
	);
}

export function PushSection() {
	const { t } = useMessages(messages);
	const push = usePush();
	const action = useAction(push.held);
	const [sent, setSent] = useState(false);
	const { kind } = push.state;
	return (
		<Stack gap="medium">
			<Text>{t("what")}</Text>
			<Text data-push-state={kind}>{t(kind)}</Text>
			{kind === "off" && (
				<Button disabled={push.held === undefined} onClick={() => action.run(push.enable)} pending={action.pending}>
					{t("enable")}
				</Button>
			)}
			{kind === "on" && (
				<>
					<Button
						disabled={push.held === undefined}
						onClick={() => {
							setSent(false);
							action.run(async (ctx) => {
								await push.test(ctx);
								setSent(true);
							});
						}}
						pending={action.pending}
					>
						{t("test")}
					</Button>
					<Button hierarchy="tertiary" onClick={() => action.run(push.disable)}>
						{t("disable")}
					</Button>
				</>
			)}
			{sent && <output>{t("sent")}</output>}
			<ErrorLine text={action.error ?? push.error} />
			{push.held !== undefined && (
				<Devices held={push.held} here={push.state.kind === "on" ? push.state.endpoint : undefined} />
			)}
		</Stack>
	);
}

type HeldPush = Held<typeof MyPush, readonly ["devices"]>;

/** Every device of the person with notifications on, this one (`here`) first. */
function Devices({ held, here }: { readonly held: HeldPush; readonly here: string | undefined }) {
	const { t } = useMessages(messages);
	const { rows } = held.data.devices;
	const sorted = [...rows].sort((a, b) => Number(b.endpoint === here) - Number(a.endpoint === here));
	return (
		<section style={{ alignSelf: "stretch" }}>
			<RowHeading>{t("devices")}</RowHeading>
			{rows.length === 0 && <RowNote>{t("noDevices")}</RowNote>}
			<div style={{ display: "grid", gap: "1rem" }}>
				{sorted.map((device) => (
					<DeviceRows device={device} held={held} here={device.endpoint === here} key={device.endpoint} />
				))}
			</div>
		</section>
	);
}

function DeviceRows(props: { readonly held: HeldPush; readonly device: MyDevice; readonly here: boolean }) {
	const { held, device, here } = props;
	const { endpoint, delay, lastUsedAt } = device;
	const { t } = useMessages(messages);
	const action = useAction(held);
	const label = device.label === "" ? t("aBrowser") : device.label;
	return (
		<div data-push-device="">
			<RowList>
				<ValueRow
					control={
						here ? null : (
							<ConfirmPopover
								act={t("remove")}
								onConfirm={async (ctx) => {
									await held.plain.unsubscribe({ endpoint }, ctx);
								}}
								text={t("removeWhat")}
								title={t("removeAsk", label)}
								trigger={<Button hierarchy="tertiary">{t("remove")}</Button>}
							/>
						)
					}
					description={lastUsedAt === undefined ? undefined : t("lastUsed", lastUsedAt)}
					label={here ? t("thisDevice", label) : label}
				/>
				<PickRow
					data={{ "data-push-delay": "" }}
					label={t("delay")}
					onPick={(value) => action.run((ctx) => held.plain.setDelay({ endpoint, delay: Number(value) }, ctx))}
					options={DELAYS.map((each) => ({ value: String(each), label: t("delayOf", each) }))}
					pending={action.pending}
					presentation="dropdown"
					value={String(delay)}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</div>
	);
}
