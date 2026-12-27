window.__ModuleLoader__.load({
	id: "dsh-plugin-prompt-speed",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;

		const React = require("react");
		const { createPortal } = require("react-dom");

		const NS = "prompt-speed";

		/* Styles copied from the shipped composer statistics pill so the
		   replacement keeps the exact dock font, spacing, and dialog chrome. */
		const PILL_CSS = ".TQ0rwa_anchor{min-width:0;font-size:calc(var(--dsh-content-font-size-secondary,13px) - 1px);line-height:calc(20px + var(--dsh-content-font-delta-secondary,0px));display:inline-flex}.TQ0rwa_pill{box-sizing:border-box;border-radius:var(--dsw-radius-sm);max-width:100%;color:var(--dsw-alias-label-tertiary);font:inherit;font-variant-numeric:tabular-nums;line-height:inherit;white-space:nowrap;background:0 0;border:none;align-items:center;gap:6px;padding:1px 8px;display:inline-flex}.TQ0rwa_pill svg{flex:none;width:14px;height:14px}button.TQ0rwa_pill{cursor:pointer}button.TQ0rwa_pill:hover,button.TQ0rwa_pill[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary)}.TQ0rwa_label{text-overflow:ellipsis;min-width:0;overflow:hidden}.TQ0rwa_sep{color:var(--dsw-alias-separator-primary);margin:0 6px}";
		const DIALOG_CSS = ".mR10tW_panel{z-index:1100;max-height:calc(100dvh - 24px);overflow-y:auto;box-sizing:border-box;border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);width:max-content;min-width:min(300px,100vw - 24px);max-width:min(440px,100vw - 24px);backdrop-filter:var(--dsw-menu-backdrop-filter);--dsw-elevation-stroke-color:var(--dsw-alias-border-l1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-secondary);cursor:default;border:0;padding:16px;font-size:12px;line-height:18px;position:fixed}.mR10tW_title{color:var(--dsw-alias-label-primary);justify-content:space-between;gap:16px;margin-bottom:8px;font-weight:500;display:flex}.mR10tW_titleRule{border-top:.5px solid var(--dsw-alias-border-l2);margin-bottom:10px}.mR10tW_titleValue{font-variant-numeric:tabular-nums}.mR10tW_titleLabel{align-items:center;gap:6px;min-width:0;display:inline-flex}.mR10tW_titleLabel svg{flex:none;width:14px;height:14px}.mR10tW_details{color:var(--dsw-alias-label-tertiary);grid-template-columns:minmax(76px,auto) minmax(0,1fr);gap:6px 16px;margin:0;display:grid}.mR10tW_details dt,.mR10tW_details dd{min-width:0;margin:0}.mR10tW_details dd{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;text-align:right}.mR10tW_details .mR10tW_route{overflow-wrap:anywhere}.mR10tW_reasoning{color:var(--dsw-alias-label-tertiary);white-space:nowrap}";

		function injectStyle(tagId, css) {
			if (typeof document === "undefined") return;
			if (document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") !== null) return;
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-plugin-prompt-speed";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		injectStyle("dsh-plugin-prompt-speed/StatsPills.css", PILL_CSS);
		injectStyle("dsh-plugin-prompt-speed/stat-dialog.css", DIALOG_CSS);

		const PILL = {
			anchor: "TQ0rwa_anchor",
			label: "TQ0rwa_label",
			pill: "TQ0rwa_pill",
			sep: "TQ0rwa_sep",
		};
		const DIALOG = {
			details: "mR10tW_details",
			panel: "mR10tW_panel",
			title: "mR10tW_title",
			titleLabel: "mR10tW_titleLabel",
			titleRule: "mR10tW_titleRule",
		};

		const en = {
			"stats.counts": "{turns} turns {steps} steps",
			"stats.promptSpeed": "Prompt {tps} tok/s",
			"stats.dialog.title": "Session statistics",
			"stats.dialog.llmTime": "LLM time",
			"stats.dialog.toolTime": "Tool time",
			"stats.dialog.ttft": "Avg time to first token (TTFT)",
			"stats.dialog.promptSpeed": "Prompt processing speed (new tokens)",
			"stats.dialog.lastPromptSpeed": "Latest step prompt speed",
			"stats.dialog.speed": "Tokens per second (TPS)",
			"message.tokensPerSecond": "{tps} tok/s",
			"duration.compactSeconds": "{seconds}s",
			"duration.compactMinutes": "{minutes}m{seconds}s",
		};

		/** Rounded integer above 10, one decimal below it — the shipped formatter. */
		function formatTokensPerSecond(tps) {
			const clamped = Math.max(0, tps);
			return clamped >= 10 ? String(Math.round(clamped)) : String(Math.round(clamped * 10) / 10);
		}

		/** Prompt speeds are routinely thousands of tok/s, so compact above 1k. */
		function formatPromptTokensPerSecond(tps) {
			const clamped = Math.max(0, tps);
			const scaled = (value, suffix) => {
				const rounded = value >= 100 ? Math.round(value) : Math.round(value * 10) / 10;
				return String(rounded) + suffix;
			};
			if (clamped >= 1e6) return scaled(clamped / 1e6, "M");
			if (clamped >= 1e3) return scaled(clamped / 1e3, "k");
			return formatTokensPerSecond(clamped);
		}

		function formatDuration(ms, t) {
			const s = ms / 1e3;
			if (s < 60) return t("duration.compactSeconds", { seconds: Math.round(s * 10) / 10 });
			const whole = Math.round(s);
			return t("duration.compactMinutes", {
				minutes: Math.floor(whole / 60),
				seconds: whole % 60,
			});
		}

		/**
		 * Prompt tokens the model actually processed: uncached input plus cache
		 * writes. Cache reads are served from the KV cache and are excluded, so
		 * the speed is new-token throughput rather than total context length.
		 */
		function newlyProcessedInputTokens(usage) {
			return (usage.uncachedInputTokens ?? 0) + (usage.cacheWriteTokens ?? 0);
		}

		/** Provider output tokens of one settled assistant node. */
		function usageOutputTokens(usage) {
			if (typeof usage !== "object" || usage === null) return null;
			const value = usage.outputTokens;
			return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
		}

		/**
		 * Newly processed prompt tokens of one settled assistant node, or null
		 * when unreported. Cache reads are excluded for the same reason as the
		 * projection path.
		 */
		function usagePromptTokens(usage) {
			if (typeof usage !== "object" || usage === null) return null;
			const input = usage.inputTokens;
			const written = usage.cacheWriteTokens;
			if (typeof input !== "number" && typeof written !== "number") return null;
			return (typeof input === "number" ? input : 0) + (typeof written === "number" ? written : 0);
		}

		/** One assistant node's TTFT, decode time, output tokens, prompt tokens. */
		function assistantStepReading(node) {
			const timing = node.timing;
			const timed = timing !== void 0 && timing !== null;
			return {
				ttftMs: timed && timing.stepStartTime !== null && timing.firstTokenTime !== null
					? Math.max(0, timing.firstTokenTime - timing.stepStartTime)
					: null,
				decodeMs: timed && timing.firstTokenTime !== null
					? Math.max(0, timing.completedTime - timing.firstTokenTime)
					: null,
				outputTokens: usageOutputTokens(node.usage),
				promptTokens: usagePromptTokens(node.usage),
			};
		}

		/**
		 * Window-scoped fold of the loaded transcript — the shipped pill's
		 * fallback while no `sessionStats` projection value is served (the
		 * projection store clears on a Host generation change). Field names
		 * mirror the projection so the two swap wholesale; prompt tokens are
		 * extra and ride the same assistant nodes.
		 */
		function deriveStats(nodes) {
			const turns = new Set();
			let steps = 0;
			let llmMs = 0;
			let toolMs = 0;
			let ttftMs = 0;
			let ttftSteps = 0;
			let decodeMs = 0;
			let decodeTokens = 0;
			let promptTokens = 0;
			for (const node of nodes) {
				if (node.kind === "tool-result") {
					if (node.callTime !== null) toolMs += Math.max(0, node.time - node.callTime);
					continue;
				}
				if (node.kind !== "assistant") continue;
				turns.add(node.turn);
				steps += 1;
				if (node.timing !== void 0 && node.timing.stepStartTime !== null) {
					llmMs += Math.max(0, node.timing.completedTime - node.timing.stepStartTime);
				}
				const reading = assistantStepReading(node);
				if (reading.ttftMs !== null) {
					ttftMs += reading.ttftMs;
					ttftSteps += 1;
					if (reading.promptTokens !== null) promptTokens += reading.promptTokens;
				}
				if (reading.decodeMs !== null && reading.outputTokens !== null) {
					decodeMs += reading.decodeMs;
					decodeTokens += reading.outputTokens;
				}
			}
			return {
				turns: turns.size,
				steps,
				llmMs,
				toolMs,
				ttftMs,
				ttftSteps,
				decodeMs,
				decodeTokens,
				promptTokens,
			};
		}

		/**
		 * Prompt-processing throughput: newly processed prompt tokens (cache
		 * reads subtracted) over the summed time to first token. The projection
		 * pairs whole-session `tokenUsage` with whole-session TTFT; the window
		 * fallback pairs its own folded tokens with its own TTFT so both sides
		 * stay on one scope.
		 */
		function promptTokensPerSecond(stats, usage, projected) {
			if (stats.ttftSteps <= 0 || stats.ttftMs <= 0) return null;
			let tokens;
			if (projected !== undefined && projected !== null) {
				if (usage === undefined || usage === null) return null;
				tokens = newlyProcessedInputTokens(usage);
			} else {
				tokens = stats.promptTokens;
			}
			if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return null;
			return tokens / (stats.ttftMs / 1e3);
		}

		function rateOf(tokens, ms) {
			if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return null;
			if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
			return tokens / (ms / 1e3);
		}

		/**
		 * Prefer the host `promptSpeed` projection, which pairs each step's
		 * newly processed prompt tokens (`inputTokens + cacheWriteTokens`,
		 * excluding `cacheReadTokens`) with that step's own TTFT while
		 * excluding cancelled/usage-less steps, retried attempts, and tiny
		 * cached turns when substantial prefill steps exist.
		 */
		function resolvePromptSpeed(promptSpeed, stats, usage, projected) {
			if (promptSpeed !== undefined && promptSpeed !== null && typeof promptSpeed === "object") {
				const sessionTps = (promptSpeed.substantialSteps > 0 ? rateOf(promptSpeed.substantialTokens, promptSpeed.substantialTtftMs) : null)
					?? (promptSpeed.matchedSteps > 0 ? rateOf(promptSpeed.matchedTokens, promptSpeed.matchedTtftMs) : null)
					?? (promptSpeed.retriedSteps > 0 ? rateOf(promptSpeed.retriedTokens, promptSpeed.retriedTtftMs) : null);
				const lastSubstantialTps = rateOf(promptSpeed.lastSubstantialTokens, promptSpeed.lastSubstantialTtftMs);
				const lastTps = lastSubstantialTps ?? rateOf(promptSpeed.lastTokens, promptSpeed.lastTtftMs);
				return {
					tps: sessionTps,
					lastTps,
				};
			}
			return {
				tps: promptTokensPerSecond(stats, usage, projected),
				lastTps: null,
			};
		}

		const MEASURE_STYLE = { visibility: "hidden", left: 0, top: 0 };
		const PANEL_GAP = 8;
		const PANEL_MARGIN = 12;

		/** The composer dock's gauge mark, drawn inline so the plugin needs no UI package. */
		function GaugeIcon() {
			return React.createElement("svg", {
				width: 14,
				height: 14,
				viewBox: "0 0 24 24",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.8,
				strokeLinecap: "round",
				strokeLinejoin: "round",
				"aria-hidden": true,
			},
			React.createElement("path", { d: "M4.5 19a8.5 8.5 0 1 1 15 0" }),
			React.createElement("path", { d: "M12 19l3.4-6.2" }),
			React.createElement("circle", { cx: 12, cy: 19, r: 1.1, fill: "currentColor", stroke: "none" }));
		}

		/**
		 * Close a portaled panel on a pointerdown outside both the trigger and
		 * the panel. DSH 0.2.3 no longer exports the shipped hook from the
		 * client package root, so the plugin owns this small effect.
		 */
		function useDismissOnOutsidePointer(rootRef, open, setOpen, panelRef) {
			React.useEffect(() => {
				if (!open) return;
				const onPointerDown = (event) => {
					if (event.target instanceof Node
						&& rootRef.current?.contains(event.target) !== true
						&& panelRef.current?.contains(event.target) !== true) setOpen(false);
				};
				document.addEventListener("pointerdown", onPointerDown, true);
				return () => { document.removeEventListener("pointerdown", onPointerDown, true); };
			}, [open, rootRef, panelRef, setOpen]);
		}

		/**
		 * Place the portaled panel above its trigger, clamped to the viewport.
		 * The shipped primitive that did this was removed in 0.2.2; measuring
		 * here keeps the dialog independent of CSS-anchor support and lets the
		 * panel follow its own height (the rows change with the reading).
		 */
		function useAnchoredPanelPosition({ open, anchorRef, panelRef, gap, margin }) {
			const [pos, setPos] = React.useState(null);
			React.useLayoutEffect(() => {
				if (!open) {
					setPos(null);
					return;
				}
				let frame = 0;
				const update = () => {
					const anchor = anchorRef.current;
					const panel = panelRef.current;
					if (anchor === null || panel === null) return;
					const a = anchor.getBoundingClientRect();
					const p = panel.getBoundingClientRect();
					const maxLeft = Math.max(margin, window.innerWidth - p.width - margin);
					const left = Math.max(margin, Math.min(a.left, maxLeft));
					let top = a.top - p.height - gap;
					if (top < margin) top = a.bottom + gap;
					const maxTop = Math.max(margin, window.innerHeight - p.height - margin);
					top = Math.max(margin, Math.min(top, maxTop));
					setPos({ top: Math.round(top), left: Math.round(left) });
				};
				const schedule = () => {
					cancelAnimationFrame(frame);
					frame = requestAnimationFrame(update);
				};
				update();
				window.addEventListener("resize", schedule);
				window.addEventListener("scroll", schedule, true);
				const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
				if (observer !== null && panelRef.current !== null) observer.observe(panelRef.current);
				return () => {
					cancelAnimationFrame(frame);
					window.removeEventListener("resize", schedule);
					window.removeEventListener("scroll", schedule, true);
					observer?.disconnect();
				};
			}, [open, anchorRef, panelRef, gap, margin]);
			return pos;
		}

		function useStatDialog() {
			const [open, setOpen] = React.useState(false);
			const rootRef = React.useRef(null);
			const panelRef = React.useRef(null);
			const pos = useAnchoredPanelPosition({
				open,
				anchorRef: rootRef,
				panelRef,
				gap: PANEL_GAP,
				margin: PANEL_MARGIN,
			});
			useDismissOnOutsidePointer(rootRef, open, setOpen, panelRef);
			React.useEffect(() => {
				if (!open) return;
				const onKeyDown = (e) => {
					if (e.key === "Escape") setOpen(false);
				};
				const onClick = (e) => {
					if (e.target instanceof Node
						&& rootRef.current?.contains(e.target) !== true
						&& panelRef.current?.contains(e.target) !== true) setOpen(false);
				};
				document.addEventListener("keydown", onKeyDown);
				document.addEventListener("click", onClick, true);
				return () => {
					document.removeEventListener("keydown", onKeyDown);
					document.removeEventListener("click", onClick, true);
				};
			}, [open]);
			return { open, setOpen, rootRef, panelRef, pos };
		}

		/** One or more readings joined by the shipped separator glyph. */
		function readings(parts) {
			const label = [];
			parts.forEach((part, index) => {
				if (index > 0) {
					label.push(React.createElement("span", {
						key: "sep-" + String(index),
						className: PILL.sep,
						"aria-hidden": true,
					}, "·"));
				}
				label.push(part);
			});
			return { label, text: parts.join(" · ") };
		}

		function row(label, value, key) {
			return React.createElement(React.Fragment, { key },
				React.createElement("dt", null, label),
				React.createElement("dd", null, value));
		}

		function PlainPill({ stat, icon, label }) {
			return React.createElement("span", { className: PILL.anchor, "data-composer-stat": stat },
				React.createElement("span", { className: PILL.pill },
					icon,
					React.createElement("span", { className: PILL.label }, label)));
		}

		function DialogPill({ stat, icon, label, text, title, children }) {
			const { open, setOpen, rootRef, panelRef, pos } = useStatDialog();
			return React.createElement("span", { ref: rootRef, className: PILL.anchor, "data-composer-stat": stat },
				React.createElement("button", {
					type: "button",
					className: PILL.pill,
					"aria-haspopup": "dialog",
					"aria-expanded": open,
					"aria-label": text,
					onClick: () => { setOpen(!open); },
				},
				icon,
				React.createElement("span", { className: PILL.label }, label)),
				open && createPortal(
					React.createElement("div", {
						ref: panelRef,
						className: DIALOG.panel,
						role: "dialog",
						"aria-label": title,
						style: pos ?? MEASURE_STYLE,
					},
					React.createElement("div", { className: DIALOG.title },
						React.createElement("span", { className: DIALOG.titleLabel }, icon, title)),
					React.createElement("div", { className: DIALOG.titleRule, "aria-hidden": true }),
					children),
					document.body));
		}

		const EMPTY_NODES = Object.freeze([]);

		/**
		 * Replaces the shipped `activity` dock pill in place: turn and step
		 * counts plus prompt-processing and token-generation speed, with the
		 * same dialog and compact-mode behavior as the pill it replaces.
		 */
		const PromptSpeedPill = React.memo(function PromptSpeedPill({ useChat, useProjection, usePerformanceUsage, t }) {
			const mode = usePerformanceUsage((value) => value);
			const settledNodes = typeof useChat === "function"
				? useChat((snapshot) => (Array.isArray(snapshot?.legacy?.nodes) ? snapshot.legacy.nodes : EMPTY_NODES))
				: EMPTY_NODES;
			const projected = useProjection("sessionStats");
			const promptSpeedProjection = useProjection("promptSpeed");
			const windowStats = React.useMemo(
				() => (projected === undefined || projected === null ? deriveStats(settledNodes) : null),
				[projected, settledNodes],
			);
			const stats = projected ?? windowStats;
			const usage = useProjection("tokenUsage");
			if (stats === null || stats === undefined) return null;
			const { tps: promptTps, lastTps: lastPromptTps } = resolvePromptSpeed(
				promptSpeedProjection,
				stats,
				usage,
				projected,
			);
			const promptSpeed = promptTps === null
				? null
				: t("stats.promptSpeed", { tps: formatPromptTokensPerSecond(promptTps) });
			const outputSpeed = stats.decodeMs > 0
				? t("message.tokensPerSecond", { tps: formatTokensPerSecond(stats.decodeTokens / (stats.decodeMs / 1e3)) })
				: null;
			const icon = React.createElement(GaugeIcon, null);

			if (mode === "compact") {
				const parts = [promptSpeed, outputSpeed].filter((part) => part !== null);
				if (parts.length === 0) return null;
				return React.createElement(PlainPill, { stat: "activity", icon, ...readings(parts) });
			}
			if (stats.steps === 0) return null;

			const counts = t("stats.counts", { turns: stats.turns, steps: stats.steps });
			const parts = [counts, promptSpeed, outputSpeed].filter((part) => part !== null);
			const content = { stat: "activity", icon, ...readings(parts) };

			const rows = [];
			if (stats.llmMs > 0) rows.push(row(t("stats.dialog.llmTime"), formatDuration(stats.llmMs, t), "llm"));
			if (stats.toolMs > 0) rows.push(row(t("stats.dialog.toolTime"), formatDuration(stats.toolMs, t), "tool"));
			if (stats.ttftSteps > 0) {
				rows.push(row(t("stats.dialog.ttft"), formatDuration(stats.ttftMs / stats.ttftSteps, t), "ttft"));
			}
			if (promptTps !== null) {
				rows.push(row(t("stats.dialog.promptSpeed"),
					t("message.tokensPerSecond", { tps: formatPromptTokensPerSecond(promptTps) }), "prompt"));
			}
			if (lastPromptTps !== null) {
				rows.push(row(t("stats.dialog.lastPromptSpeed"),
					t("message.tokensPerSecond", { tps: formatPromptTokensPerSecond(lastPromptTps) }), "last-prompt"));
			}
			if (outputSpeed !== null) rows.push(row(t("stats.dialog.speed"), outputSpeed, "speed"));
			if (rows.length === 0) return React.createElement(PlainPill, content);

			return React.createElement(DialogPill, {
				...content,
				title: t("stats.dialog.title"),
				children: React.createElement("dl", {
					className: DIALOG.details,
					"data-session-stats-details": true,
				}, rows),
			});
		});

		/** Live statistics detail preference, reconciled with accepted Host settings. */
		function createPerformanceUsage(configForms) {
			let mode = "detailed";
			const listeners = new Set();
			const store = {
				getSnapshot: () => mode,
				subscribe: (listener) => {
					listeners.add(listener);
					return () => { listeners.delete(listener); };
				},
			};
			const adopt = () => {
				if (configForms === undefined || typeof configForms.getSnapshot !== "function") return;
				let accepted;
				try {
					accepted = configForms.getSnapshot().value?.performanceUsage;
				} catch (_error) {
					return;
				}
				if ((accepted === "compact" || accepted === "detailed") && accepted !== mode) {
					mode = accepted;
					for (const listener of listeners) listener();
				}
			};
			adopt();
			return { store, adopt };
		}

		exports.inject = ["slots", "locale", "configForms"];
		exports.apply = function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { en }), "prompt-speed: dictionaries");
			let configForms;
			try {
				configForms = ctx.configForms.get("ui-chat");
			} catch (_error) {
				configForms = undefined;
			}
			const { store: performanceUsage, adopt } = createPerformanceUsage(configForms);
			if (configForms !== undefined && typeof configForms.subscribe === "function") {
				ctx.effect(() => configForms.subscribe(adopt), "prompt-speed: performance mode");
			}
			ctx.slots.inject("conversation.composer.dock", () => ctx.slots.register({
				name: "conversation.composer.dock",
				id: "activity",
				order: 0,
				priority: -1,
				locale: NS,
				inject: () => ({ hooks: { performanceUsage } }),
			}, PromptSpeedPill));
		};

		/**
		 * Test-only surface for the pure metric and fold functions. The client
		 * bundle is plain JavaScript, so the repository's Vitest suite loads
		 * this factory and asserts the shipped arithmetic rather than a copy.
		 */
		exports.__test = {
			newlyProcessedInputTokens,
			promptTokensPerSecond,
			resolvePromptSpeed,
			formatPromptTokensPerSecond,
			formatTokensPerSecond,
			deriveStats,
			createPerformanceUsage,
		};

		return module.exports;
	},
});
