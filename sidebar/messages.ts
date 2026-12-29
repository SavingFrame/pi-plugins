// The texts people read.
import { sidebarPlugin } from "./plugin.ts";

export const messages = sidebarPlugin.messages({
	en: {
		rail: "Sidebar",
		new: "New",
		newMore: "More to make",
		newProject: "New project…",
		newAny: "New thing…",
		active: "Active",
		projects: "Projects",
		loose: "No project",
		apps: "Apps",
		newChat: (project: string) => `New chat in ${project}`,
		showAll: (count: number) => `Show all ${count}`,
		showLess: "Show less",
		more: "More",
		noChats: "No chats yet",
		notAvailable: "Not available",
		asks: "Needs your answer",
		failed: "Failed",
		unread: "New reply",
		working: "Working",
	},
});
