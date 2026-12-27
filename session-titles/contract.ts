// The Session titles setting: the model that names new sessions. Pi has one; a place below gets its own with
// "Override here", and the nearest one counts.
import { admin, editor, type IdOf, method, nul, obj, type Static, union, viewer } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { titlesPlugin } from "./plugin.ts";

/** The model that names sessions; `null`: none, sessions keep their plain name and nothing is sent. */
export const TitleModel = union([ModelChoice, nul()]);
export type TitleModel = Static<typeof TitleModel>;

export const SessionTitlesKind = titlesPlugin.thing("settings", {
	version: 1,
	// Agents only at Admin: it decides which provider a first message goes to.
	make: { atLeast: { people: editor, agents: admin } },
	override: true,
	seed: { name: "Session titles", input: { model: null } },
	input: obj({ model: TitleModel }),
	state: { model: TitleModel },
	methods: { setModel: method(obj({ model: TitleModel })) },
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["model"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			gives: ["read", "setModel"],
			atLeast: { people: editor, agents: admin },
		},
	},
});

export type SessionTitlesId = IdOf<typeof SessionTitlesKind>;
