// Naming the machines, one per line: the thing's Settings part and its make form.
import { Button, Text, TextArea } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { MACHINE_NAME, type VersionsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./versions.module.css";

/** The names in `text`, each once. */
function namesIn(text: string): string[] {
	return [...new Set(text.split(/[\s,]+/).filter((name) => name !== ""))];
}

/** The first of `names` that can't be a machine's. */
function badIn(names: readonly string[]): string | undefined {
	return names.find((name) => !new RegExp(MACHINE_NAME).test(name));
}

function Field({ text, onText }: { readonly text: string; readonly onText: (text: string) => void }) {
	const { t } = useMessages(messages);
	return (
		<>
			<TextArea aria-label={t("machines")} onValueChange={(value: string) => onText(value)} value={text} />
			<p className={styles.quiet}>{t("machinesHint")}</p>
		</>
	);
}

/** What the Settings part reads. */
export const SETTINGS_READ = ["names"] as const;

/** The machines: a field for Edit, a line for a reader. */
export function MachinesSettings({ held, readOnly }: ThingSettingsProps<typeof VersionsKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { names } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	/** What was typed and not saved yet; none: the field shows the machines as they are. */
	const [draft, setDraft] = useState<string>();
	if (edit === undefined) return <Text>{names.length === 0 ? t("noMachines") : names.join(", ")}</Text>;
	const typed = namesIn(draft ?? "");
	const bad = badIn(typed);
	const save = async () => {
		const result = await action.run((ctx) => edit.setNames({ names: typed }, ctx));
		if (result.kind === "done") setDraft((now) => (now === draft ? undefined : now));
	};
	return (
		<div className={styles.field}>
			<Field onText={setDraft} text={draft ?? names.join("\n")} />
			{draft !== undefined && (
				<Button disabled={bad !== undefined} hierarchy="secondary" onClick={save} pending={action.pending}>
					{t("save")}
				</Button>
			)}
			<ErrorLine text={bad === undefined ? action.error : t("badName", bad)} />
		</div>
	);
}

/** The make form: the machines to start with. */
export function MachinesMake({ onState, prefill }: MakeProps<{ names?: string[] }>) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(prefill?.names?.join("\n") ?? "");
	useMakeState(onState, () => {
		const names = namesIn(text);
		const bad = badIn(names);
		if (names.length === 0) return { kind: "missing", line: t("makeMissing") };
		return bad === undefined ? { kind: "ready", input: { names } } : { kind: "missing", line: t("badName", bad) };
	}, [text, t]);
	return (
		<div className={styles.field}>
			<Field onText={setText} text={text} />
		</div>
	);
}
