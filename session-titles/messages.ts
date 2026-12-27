// The texts people read.
import { titlesPlugin } from "./plugin.ts";

export const messages = titlesPlugin.messages({
	en: {
		title: "Session titles",
		hiddenLine: "Disabled here: sessions here and below keep the start of their first message as their name.",
		tickRead: "See which model names sessions",
		tickUse: "Name sessions with the model",
		tickEdit: "Choose the model",
		note: "This model names a new session from its first message, which is sent to the model's provider. With no model, sessions keep the start of that message as their name.",
	},
});
