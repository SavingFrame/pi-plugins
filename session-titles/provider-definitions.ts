// Pi's own definitions of the models a session may use, with the revision a configured provider's requests must name.
//
// NOT PUBLIC: this redeclares `WorkerDefinitions` of the providers plugin (its `own.ts`), so a Pi update may change or
// remove it; titles then fail and the plain name stays. The public `SessionModels.definition` leaves the revision out,
// and a provider with any configuration (one model's override is enough) refuses a request without it, for every model.
// Once the public API gives the revision, use that and delete this file.
import { lit, method, obj, plugin, Server, str, union, unknown, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";

const providers = plugin("pi.providers");

export const WorkerDefinitions = providers.remote("worker-definitions", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});

/** The code of a refused request whose model's definition changed since it was read. */
export const STALE = providers.id("stale");
