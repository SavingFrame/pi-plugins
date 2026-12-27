// The plugin on the server: the versions, read over SSH and from the images' registries.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { readContainers } from "./docker.ts";
import { askLatest, askRelease } from "./registry.ts";
import { serveVersions } from "./versions.ts";

export default defineFacet((host) =>
	serveVersions(host, {
		containers: readContainers,
		latest: askLatest,
		release: askRelease,
	}),
);
