// An answer to `get_usage` as Claude Code 2.1.355 gives it, cut to what the plugin reads.
export const NOW = Date.parse("2026-12-23T10:20:00Z");
export const SESSION_RESETS = Date.parse("2026-12-23T15:00:00Z");

export const answer = (more: object = {}) => ({
	subscription_type: "pro",
	rate_limits_available: true,
	rate_limits: {
		five_hour: { utilization: 2, utilization_precise: 1.3, resets_at: "2026-12-23T15:00:00+00:00" },
		seven_day: { utilization: 7, utilization_precise: 6.4, resets_at: "2026-12-26T14:00:00+00:00" },
		seven_day_opus: null,
		model_scoped: [],
		limits: [
			{ kind: "session", percent: 2 },
			{ kind: "weekly_all", percent: 7 },
		],
		extra_usage: { is_enabled: false },
		meter: { show_from: 70, warning: 75, critical: 90 },
		seven_day_breakdown: { rows: [{ key: "chat", display_name: "Chats", percent: 43 }] },
		...more,
	},
});
