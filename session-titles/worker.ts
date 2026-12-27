// The plugin on a session's worker: when the main conversation's first message starts its first run, the chosen model
// names the session in the background. The run never waits for it, and a failure leaves the plain name.
//
// The harness's own `Models` holds only the models conversations run on, so the request is made here from the providers
// plugin's parts: the model's definition with its revision (`WorkerDefinitions`, not public: see its file), one
// request's auth (`authorize`, as the agent) and the provider's request code (`ModelProviderCode`).
import {
	BACKGROUND_CONTEXT,
	type Context,
	contribute,
	defineFacet,
	PluginError,
	reportError,
	until,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, inputAuthor, type ModelChoice, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	type Api,
	type AssistantMessage,
	type EntryRecord,
	GenerationTask,
	type HookApi,
	hook,
	type Model,
	mergeHeaders,
	normalizeContext,
	recordUsage,
	WorkerBusy,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	type HeldThing,
	type InterfaceHeld,
	SessionHarness,
	type SessionObjects,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { SessionTitlesKind } from "./contract.ts";
import { titlesPlugin } from "./plugin.ts";
import { STALE, WorkerDefinitions } from "./provider-definitions.ts";
import { plainName, TITLE_PROMPT, titleFrom, titleRequest } from "./title.ts";

/** How long naming a session may take, from the first message on. */
const BUDGET_MS = 60_000;
/** The most a title's answer may cost. More than a title needs: some models think even when asked not to. */
const MAX_TOKENS = 1000;
/** How many entries of a conversation the look for its first message reads. */
const ENTRIES = 50;

export default defineFacet((host) => {
	contribute(host, titlesPlugin.id("titler"), (self) => {
		const runtime = self.registry(WorkerRuntime).value;
		const code = self.registry(ModelProviderCode);
		const settings = self.registry(SessionSettings);
		const harness = self.registry(SessionHarness);
		// Keeps the worker alive while a title is made.
		const busy = self.writable(0);
		self.contribute(WorkerBusy, busy);
		const life = new AbortController();
		self.open(
			async () => life,
			() => life.abort(),
		);

		let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
		let nearest: HeldThing<typeof SessionTitlesKind> | undefined;
		let objects: SessionObjects | undefined;
		/** One try per worker: a run asks the hook before each of its requests. */
		let tried = false;

		/** The model chosen for this session: the nearest setting's alone, never one further up in its place. */
		const chosen = (): ModelChoice | null =>
			nearest === undefined ? null : (withTicks(nearest.ref, "use")?.model.value ?? null);

		/** The answer of `choice` to `said`. */
		async function ask(choice: ModelChoice, said: string, context: Context): Promise<AssistantMessage> {
			const held = providers.find(({ thing }) => thing === choice.provider);
			const authorize = held?.ref.authorize;
			const requests = held === undefined ? undefined : code.value.get(held.kind)?.value;
			if (held === undefined || authorize === undefined || requests === undefined)
				throw new Error("the title model's provider is not available to this session");
			const workspace = objects!.here.info.value.workspace;
			const { provider: from, model: id } = choice;
			// The model as its provider defines it now, and auth for that very definition.
			const prepare = () =>
				runtime.host.root(async (ctx) => {
					const models = await ctx.get(SessionModels, { workspace, agents: "own" });
					await until(models.complete, (complete) => complete, ctx);
					const definitions = await ctx.get(WorkerDefinitions, { workspace });
					const found = await withTicks(definitions, "worker")!.definition({ provider: from, model: id }, ctx);
					const bound = found.kind === "bound" ? { model: id, revision: found.revision } : {};
					// The provider's own definition of a chat model (`unknown` in its schema).
					return { model: found.definition as Model<Api>, ...(await authorize(bound, ctx)) };
				}, context);
			const provider = await requests.load();
			const { model, auth, env } = await prepare().catch((error: unknown) => {
				// The provider's configuration changed between the two: once more, with the new definition.
				if (error instanceof PluginError && error.code === STALE) return prepare();
				throw error;
			});
			// The definition's headers go with the auth's, merged once, as Pi's own requests send them.
			const { headers: defined, ...rest } = model;
			const headers = mergeHeaders(defined, auth.headers);
			const request = { ...rest, provider: provider.id, baseUrl: auth.baseUrl ?? model.baseUrl };
			const { thinking } = choice;
			const messages = [{ role: "user" as const, content: titleRequest(said), timestamp: Date.now() }];
			const answer = await provider
				.streamSimple(request, normalizeContext({ systemPrompt: TITLE_PROMPT, messages }), {
					cacheRetention: "none",
					...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
					...(headers === undefined ? {} : { headers }),
					...(env === undefined ? {} : { env }),
					...(thinking === "off" ? { maxTokens: MAX_TOKENS } : { reasoning: thinking }),
					...(context.abortSignal === undefined ? {} : { signal: context.abortSignal }),
				})
				.result();
			return answer;
		}

		/** Names the session after `said`, the first message of conversation `conversation`. */
		async function name(conversation: HookApi["conversationId"], said: string, context: Context): Promise<void> {
			const plain = plainName(said);
			const here = objects?.here;
			if (plain === "" || here === undefined) return;
			// Pi names the session after the message itself, about now. A session with any other name keeps it, and
			// nothing is sent.
			const wait = withAbortSignal(AbortSignal.any([context.abortSignal!, AbortSignal.timeout(10_000)]), context);
			const named = await until(here.info, (info) => info.name === plain, wait).then(
				() => true,
				() => false,
			);
			const choice = chosen();
			if (!named || choice === null) return;
			const answer = await ask(choice, said, context);
			const durable = harness.value?.closing === false ? harness.value.durable : undefined;
			await durable?.commit(
				(tx) => recordUsage(tx, conversation, "models", `${choice.provider}/${choice.model}`, answer.usage),
				context,
			);
			if (answer.stopReason === "error" || answer.stopReason === "aborted")
				throw new Error(answer.errorMessage ?? "the title model gave no answer");
			const title = titleFrom(answer.content.map((part) => (part.type === "text" ? part.text : "")).join(""));
			// A name given meanwhile stays.
			if (title === "" || here.info.value.name !== plain) return;
			await withTicks(here, "rename")?.setName({ name: title }, context);
		}

		const hooks = [
			hook(GenerationTask, {
				beforeRequest: async (_request, api, context) => {
					if (tried || chosen() === null) return undefined;
					const now = settings.value;
					if (now?.known !== true || now.main !== conversationKey(api.conversationId)) return undefined;
					const first = firstMessage(
						(await api.entries({ order: "ascending" }, ENTRIES, undefined, context)).items,
					);
					// Read again: two requests may have looked at once.
					if (tried) return undefined;
					tried = true;
					if (first === undefined) return undefined;
					busy.set(busy.value + 1);
					const signal = AbortSignal.any([life.signal, AbortSignal.timeout(BUDGET_MS)]);
					void name(api.conversationId, first, withAbortSignal(signal, BACKGROUND_CONTEXT))
						.catch((error: unknown) => {
							if (!life.signal.aborted)
								reportError("session-titles: a session was not named", error, BACKGROUND_CONTEXT);
						})
						.finally(() => {
							if (!life.signal.aborted) busy.set(busy.value - 1);
						});
					return undefined;
				},
			}),
		];

		thingHarness(self, ModelProvider, (things) => {
			providers = things;
			return {};
		});
		thingHarness(self, SessionTitlesKind, (things, given) => {
			nearest = things.at(-1);
			objects = given;
			return nearest === undefined ? {} : { hooks };
		});
	});
});

/** What the first message among `entries` says; `undefined` when there is none, or the conversation is past it. */
function firstMessage(entries: readonly EntryRecord[]): string | undefined {
	const inputs = entries.filter((entry) => inputAuthor(entry) !== undefined);
	const [first] = inputs;
	if (first === undefined || inputs.length > 1) return undefined;
	const content = first.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return undefined;
	const parts = saidParts<{ readonly type: string; readonly text?: string }>(content, first);
	return parts[0]?.text;
}
