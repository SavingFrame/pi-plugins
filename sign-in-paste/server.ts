// Contributes the paste box to the signed-out page, where no plugin's page code runs.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { PageHeadScripts } from "@earendil-works/pi-roam/v1/server";
import { PASTE_BOX_SCRIPT } from "./paste-box.ts";
import { signInPastePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	contribute(host, signInPastePlugin.id("box"), (self) => {
		self.contribute(PageHeadScripts, { source: PASTE_BOX_SCRIPT, when: "signedOut" });
	});
});
