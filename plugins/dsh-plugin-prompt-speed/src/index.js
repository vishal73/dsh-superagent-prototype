/**
 * Host half of the prompt-speed pill plugin.
 *
 * Registers the `promptSpeed` session projection on `ctx.sessionProjections` so
 * prompt-processing speed pairs each qualifying step's newly processed input
 * tokens (`inputTokens + cacheWriteTokens`, excluding `cacheReadTokens`) with
 * that exact step's TTFT:
 *   - cancelled / aborted / usage-less steps never add TTFT without tokens;
 *   - retried steps reset `attemptStartTime` on `llm/retry-started` and are
 *     tracked separately from clean non-retried steps;
 *   - tiny cached steps (< 128 new tokens, dominated by fixed request latency)
 *     are separated from substantial prefill steps while still tracked as a
 *     fallback for short sessions;
 *   - the latest qualifying step is recorded alongside the matched session fold.
 */

export const SUBSTANTIAL_NEW_TOKENS = 128;

const VIEW_FIELDS = [
	"substantialTokens",
	"substantialTtftMs",
	"substantialSteps",
	"matchedTokens",
	"matchedTtftMs",
	"matchedSteps",
	"retriedTokens",
	"retriedTtftMs",
	"retriedSteps",
	"lastTokens",
	"lastTtftMs",
	"lastSubstantialTokens",
	"lastSubstantialTtftMs",
];

function isNonNegativeNumber(value) {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isNonNegativeInt(value) {
	return Number.isSafeInteger(value) && value >= 0;
}

function makeSchema(validate) {
	return {
		parse(value) {
			return validate(value);
		},
		safeParse(value) {
			try {
				return { success: true, data: validate(value) };
			} catch (error) {
				return { success: false, error };
			}
		},
	};
}

function validateView(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		throw new Error("promptSpeed view must be an object");
	}
	const keys = Object.keys(value);
	if (keys.length !== VIEW_FIELDS.length) {
		throw new Error("promptSpeed view has unexpected keys");
	}
	const out = {};
	for (const key of VIEW_FIELDS) {
		if (!Object.hasOwn(value, key)) throw new Error(`promptSpeed view missing ${key}`);
		const n = value[key];
		const ok = key.endsWith("Steps") ? isNonNegativeInt(n) : isNonNegativeNumber(n);
		if (!ok) throw new Error(`promptSpeed view invalid ${key}`);
		out[key] = n;
	}
	return out;
}

function validateOpenStep(value) {
	if (value === null) return null;
	if (typeof value !== "object" || Array.isArray(value)) {
		throw new Error("promptSpeed openStep must be an object or null");
	}
	const keys = Object.keys(value);
	if (keys.length !== 4) throw new Error("promptSpeed openStep has unexpected keys");
	if (!isNonNegativeInt(value.turn) || !isNonNegativeInt(value.step)) {
		throw new Error("promptSpeed openStep invalid turn/step");
	}
	if (!isNonNegativeNumber(value.attemptStartTime)) {
		throw new Error("promptSpeed openStep invalid attemptStartTime");
	}
	if (typeof value.retried !== "boolean") {
		throw new Error("promptSpeed openStep invalid retried");
	}
	return {
		turn: value.turn,
		step: value.step,
		attemptStartTime: value.attemptStartTime,
		retried: value.retried,
	};
}

function validateState(value) {
	if (value === null || typeof value !== "object" || Array.isArray(value)) {
		throw new Error("promptSpeed state must be an object");
	}
	const keys = Object.keys(value);
	if (keys.length !== 2 || !Object.hasOwn(value, "openStep") || !Object.hasOwn(value, "view")) {
		throw new Error("promptSpeed state has unexpected keys");
	}
	return {
		openStep: validateOpenStep(value.openStep),
		view: validateView(value.view),
	};
}

export const promptSpeedViewSchema = makeSchema(validateView);
export const promptSpeedStateSchema = makeSchema(validateState);

/** Matches `@deepseek-ai/dsh-llm`'s `isTokenDelta`. */
function isTokenDelta(chunk) {
	if (chunk === null || typeof chunk !== "object") return false;
	if (chunk.type === "text-delta" || chunk.type === "reasoning-delta") {
		return typeof chunk.text === "string" && chunk.text !== "";
	}
	if (chunk.type === "tool-call-delta") {
		return (typeof chunk.argumentsDelta === "string" && chunk.argumentsDelta !== "")
			|| chunk.name !== undefined;
	}
	return false;
}

/** Matches `@deepseek-ai/dsh-llm`'s `runFirstTokenTime`. */
function runFirstTokenTime(run) {
	if (run === null || typeof run !== "object" || typeof run.time0 !== "number") return null;
	if (run.type === "tool-call-chunks" && run.name !== undefined) return run.time0;
	const fragments = run.type === "tool-call-chunks" ? run.args : run.texts;
	if (!Array.isArray(fragments)) return null;
	const dt = Array.isArray(run.dt) ? run.dt : [];
	let time = run.time0;
	for (let index = 0; index < fragments.length; index += 1) {
		if (index > 0 && typeof dt[index - 1] === "number") time += dt[index - 1];
		if (typeof fragments[index] === "string" && fragments[index] !== "") return time;
	}
	return null;
}

/** Matches `@deepseek-ai/dsh-llm`'s `assistantStreamFirstTokenTime`. */
export function firstTokenTimeOf(stream) {
	if (!Array.isArray(stream)) return null;
	for (const record of stream) {
		if (record === null || typeof record !== "object") continue;
		const time = record.type === "chunk"
			? (isTokenDelta(record.chunk) && typeof record.time === "number" ? record.time : null)
			: runFirstTokenTime(record);
		if (time !== null) return time;
	}
	return null;
}

function usageOf(event) {
	const data = event?.data;
	if (data === null || typeof data !== "object") return undefined;
	if (data.usage !== undefined && data.usage !== null && typeof data.usage === "object") {
		return data.usage;
	}
	const stream = data.stream;
	if (!Array.isArray(stream)) return undefined;
	for (let index = stream.length - 1; index >= 0; index -= 1) {
		const record = stream[index];
		if (record?.type === "chunk" && record.chunk?.type === "usage" && record.chunk.usage !== undefined) {
			return record.chunk.usage;
		}
	}
	return undefined;
}

function newPromptTokensOf(usage) {
	if (usage === undefined || usage === null || typeof usage !== "object") return 0;
	const input = typeof usage.inputTokens === "number" && Number.isFinite(usage.inputTokens) && usage.inputTokens > 0
		? usage.inputTokens
		: 0;
	const written = typeof usage.cacheWriteTokens === "number" && Number.isFinite(usage.cacheWriteTokens) && usage.cacheWriteTokens > 0
		? usage.cacheWriteTokens
		: 0;
	return input + written;
}

function emptyView() {
	return {
		substantialTokens: 0,
		substantialTtftMs: 0,
		substantialSteps: 0,
		matchedTokens: 0,
		matchedTtftMs: 0,
		matchedSteps: 0,
		retriedTokens: 0,
		retriedTtftMs: 0,
		retriedSteps: 0,
		lastTokens: 0,
		lastTtftMs: 0,
		lastSubstantialTokens: 0,
		lastSubstantialTtftMs: 0,
	};
}

export const promptSpeedProjectionDefinition = {
	key: "promptSpeed",
	stateVersion: 1,
	stateSchema: promptSpeedStateSchema,
	init: () => ({
		openStep: null,
		view: emptyView(),
	}),
	apply: (state, event) => {
		switch (event.type) {
			case "step/start": {
				const turn = event.data?.turn;
				const step = event.data?.step;
				if (!isNonNegativeInt(turn) || !isNonNegativeInt(step) || !isNonNegativeNumber(event.time)) {
					return state;
				}
				return {
					openStep: {
						turn,
						step,
						attemptStartTime: event.time,
						retried: false,
					},
					view: state.view,
				};
			}
			case "llm/retry-started": {
				const open = state.openStep;
				if (open === null || open.turn !== event.data?.turn || open.step !== event.data?.step) {
					return state;
				}
				if (!isNonNegativeNumber(event.time)) return state;
				return {
					openStep: {
						...open,
						attemptStartTime: event.time,
						retried: true,
					},
					view: state.view,
				};
			}
			case "assistant/message": {
				const open = state.openStep;
				if (open === null || open.turn !== event.data?.turn || open.step !== event.data?.step) {
					return state;
				}
				const firstToken = firstTokenTimeOf(event.data?.stream);
				const usage = usageOf(event);
				const newTokens = newPromptTokensOf(usage);
				const ttftMs = firstToken !== null ? Math.max(0, firstToken - open.attemptStartTime) : 0;
				if (usage === undefined || newTokens <= 0 || ttftMs <= 0) {
					return { openStep: null, view: state.view };
				}
				const prev = state.view;
				const substantial = newTokens >= SUBSTANTIAL_NEW_TOKENS;
				const nextView = {
					substantialTokens: !open.retried && substantial ? prev.substantialTokens + newTokens : prev.substantialTokens,
					substantialTtftMs: !open.retried && substantial ? prev.substantialTtftMs + ttftMs : prev.substantialTtftMs,
					substantialSteps: !open.retried && substantial ? prev.substantialSteps + 1 : prev.substantialSteps,
					matchedTokens: !open.retried ? prev.matchedTokens + newTokens : prev.matchedTokens,
					matchedTtftMs: !open.retried ? prev.matchedTtftMs + ttftMs : prev.matchedTtftMs,
					matchedSteps: !open.retried ? prev.matchedSteps + 1 : prev.matchedSteps,
					retriedTokens: open.retried ? prev.retriedTokens + newTokens : prev.retriedTokens,
					retriedTtftMs: open.retried ? prev.retriedTtftMs + ttftMs : prev.retriedTtftMs,
					retriedSteps: open.retried ? prev.retriedSteps + 1 : prev.retriedSteps,
					lastTokens: newTokens,
					lastTtftMs: ttftMs,
					lastSubstantialTokens: substantial ? newTokens : prev.lastSubstantialTokens,
					lastSubstantialTtftMs: substantial ? ttftMs : prev.lastSubstantialTtftMs,
				};
				return { openStep: null, view: nextView };
			}
			case "step/end":
				return state.openStep === null ? state : { openStep: null, view: state.view };
			default:
				return state;
		}
	},
	wire: {
		viewSchema: promptSpeedViewSchema,
		view: (state) => state.view,
		summary: false,
	},
};

export function apply(ctx) {
	if (ctx === undefined || ctx === null || typeof ctx.inject !== "function") return;
	ctx.inject(["sessionProjections"], async (scope) => {
		if (typeof scope?.sessionProjections?.register !== "function") return;
		await scope.sessionProjections.register(promptSpeedProjectionDefinition);
	});
}
