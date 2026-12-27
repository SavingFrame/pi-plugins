// The plugin on the page: the Personal project with its dashboard, calendar and mail, the Calendar app, and the looks of the
// plugin's other items.
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	appView,
	CalendarMonthIcon,
	ForumIcon,
	InboxIcon,
	KeyIcon,
	RowNote,
	thingPage,
	useMessages,
	workspacePage,
} from "@earendil-works/pi-roam/v1/web";
import { Runs, RunsView, RunToolsKind, WriterKind } from "./briefing-contract.ts";
import { BriefingsPage } from "./briefings-page.tsx";
import { CalendarPage } from "./calendar-page.tsx";
import { ChatPage } from "./chat-page.tsx";
import {
	CalendarApp,
	CalendarKind,
	CalendarPageKind,
	CalendarToolsKind,
	CalendarView,
	ChatPageKind,
	ChatView,
	DashboardView,
	Personal,
} from "./contract.ts";
import { CHILDREN, Dashboard } from "./dashboard.tsx";
import { MailPageKind, MailToolsKind, MailView } from "./mail-contract.ts";
import { MailPage } from "./mail-page.tsx";
import { messages } from "./messages.ts";

function WriterSettings() {
	const { t } = useMessages(messages);
	return <RowNote>{t("writerText")}</RowNote>;
}

function RunToolsSettings() {
	const { t } = useMessages(messages);
	return <RowNote>{t("briefingsText")}</RowNote>;
}

function MailToolsSettings() {
	const { t } = useMessages(messages);
	return <RowNote>{t("mailToolsText")}</RowNote>;
}

function ToolsSettings() {
	const { t } = useMessages(messages);
	return <RowNote>{t("toolsText")}</RowNote>;
}

export default defineFacet((_host, self) => {
	const title = messages.message("title");
	appView(self, { id: CalendarApp, title, icon: CalendarMonthIcon, component: CalendarPage });
	workspacePage(self, Personal, {
		title: messages.message("personal"),
		icon: CalendarMonthIcon,
		views: [{ id: DashboardView, title: messages.message("dashboard"), component: Dashboard, read: CHILDREN }],
	});
	thingPage(self, CalendarPageKind, {
		title,
		icon: CalendarMonthIcon,
		views: [{ id: CalendarView, title, area: "main", component: CalendarPage, read: [] }],
	});
	workspacePage(self, Runs, {
		title: messages.message("briefings"),
		icon: InboxIcon,
		views: [{ id: RunsView, title: messages.message("briefings"), component: BriefingsPage, read: CHILDREN }],
	});
	thingPage(self, WriterKind, {
		title: messages.message("writer"),
		icon: InboxIcon,
		configuration: true,
		settings: { component: WriterSettings },
		views: [],
	});
	const mail = messages.message("mail");
	thingPage(self, MailPageKind, {
		title: mail,
		icon: InboxIcon,
		views: [{ id: MailView, title: mail, area: "main", component: MailPage, read: [] }],
	});
	const chat = messages.message("chat");
	thingPage(self, ChatPageKind, {
		title: chat,
		icon: ForumIcon,
		views: [{ id: ChatView, title: chat, area: "main", component: ChatPage, read: [] }],
	});
	thingPage(self, CalendarToolsKind, {
		title: messages.message("toolsTitle"),
		icon: CalendarMonthIcon,
		configuration: true,
		settings: { component: ToolsSettings },
		views: [],
	});
	thingPage(self, MailToolsKind, {
		title: messages.message("mailToolsTitle"),
		icon: InboxIcon,
		configuration: true,
		settings: { component: MailToolsSettings },
		views: [],
	});
	thingPage(self, RunToolsKind, {
		title: messages.message("runToolsTitle"),
		icon: InboxIcon,
		configuration: true,
		settings: { component: RunToolsSettings },
		views: [],
	});
	thingPage(self, CalendarKind, {
		title: messages.message("signInsTitle"),
		icon: KeyIcon,
		configuration: true,
		views: [],
	});
	self.contribute(Translations, messages.translations);
});
