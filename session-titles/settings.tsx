// The setting's rows: the model that names sessions, in Settings and in the form of "Override here".
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { SessionTitlesKind, type TitleModel } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the Settings part reads. */
export const TITLES_READ = ["model"] as const;

type Make = MakeProps<{ readonly model: TitleModel }>;

/** The make form, starting from the setting it overrides. */
export function TitlesMake({ overrides, ...props }: Make) {
	return overrides === undefined ? <MakeForm {...props} start={null} /> : <FromAbove {...props} thing={overrides} />;
}

function FromAbove({ thing, ...props }: Make & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		SessionTitlesKind,
		props.workspace,
		thing,
		TITLES_READ,
		(data): TitleModel => data.model,
		null,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, prefill, start, workspace }: Make & { readonly start: TitleModel }) {
	const [model, setModel] = useState<TitleModel>(prefill?.model ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { model } }), [model]);
	return (
		<div inert={blocked}>
			<ModelRows onPick={setModel} value={model} workspace={workspace} />
		</div>
	);
}

/** The Settings part: a pick is saved at once. */
export function TitlesSettings({
	held,
	readOnly,
	workspace,
}: ThingSettingsProps<typeof SessionTitlesKind, typeof TITLES_READ>) {
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	return (
		<ModelRows
			error={action.error}
			onPick={
				edit === undefined ? undefined : (model) => void action.overlap((ctx) => edit.setModel({ model }, ctx))
			}
			value={held.data.model}
			workspace={workspace}
		/>
	);
}

function ModelRows({
	error,
	onPick,
	value,
	workspace,
}: {
	readonly error?: string | undefined;
	readonly onPick: ((model: TitleModel) => void) | undefined;
	readonly value: TitleModel;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const models = useSessionModels(workspace, "new");
	const problem = models.kind === "failed" ? models.error : models.kind === "unavailable" ? models.why : undefined;
	return (
		<>
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<ModelPicker
					models={models.kind === "ready" ? models.rows : undefined}
					{...(onPick === undefined ? {} : { onChange: onPick, onNone: () => onPick(null) })}
					value={value}
					variant="rows"
				/>
			</RowList>
			<ErrorLine text={problem ?? error} />
		</>
	);
}
