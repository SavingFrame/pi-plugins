// The pane's piece of the address: the task whose output shows, so Back returns to the list.
import { checkValue } from "@earendil-works/pi-roam/v1";
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";
import { TaskId } from "./contract.ts";

export const taskRoute: RouteShape<TaskId | undefined> = {
	parse: ([task, ...rest]) => {
		if (task === undefined) return { value: undefined, inner: [] };
		// A segment of the address, checked before it is taken as an id.
		if (rest.length > 0 || checkValue(TaskId, task) !== undefined) return undefined;
		return { value: task as TaskId, inner: [] };
	},
	format: (task) => (task === undefined ? [] : [task]),
};
